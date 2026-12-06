// content-check: data (sample plans, add-ons, invoices and the labels ongem-core would send; illustrative prices)
import { DemoApiError, planRefused } from '../api/errors';
import type {
  AllowancePeriod,
  Catalogue,
  CatalogueAddOn,
  CataloguePlan,
  ChangePreview,
  ChangeRequest,
  ChangeResult,
  AcceptedSchedule,
  PendingPayment,
  Proposal,
  ChargeLine,
  FitRefusal,
  Grant,
  HeldAddOn,
  InvoiceDetail,
  InvoiceView,
  PlansBackend,
  Subscription,
  TermPrice,
} from './api';
import { PLANS_NOT_OFFERED } from './api';

export interface DemoPlansDeps {
  log<T>(name: string, v: T): Promise<T>;
  now(): string;
  role(): string;
  currency(): string;
  /** What the company uses now, by allowance key, counted from the demo's own cards, accounts, people and payments. */
  used(): Record<string, number>;
  /** The last four digits of the account a charge is taken from. */
  accountLast4(): string | null;
  /**
   * `plan_limits`: Pro with every allowance used up; `plan_grace`: the renewal could not be collected; `plan_fees`: an
   * upgrade waiting for the bank's debit, unpaid fees and a staff proposal.
   */
  scenario(): 'plan_limits' | 'plan_grace' | 'plan_fees' | null;
}

/** The plan document as an operator would enter it (contract section 1); every price shown is computed from it. */
interface PlanDoc {
  key: string;
  name: string;
  description: string;
  rank: number;
  monthlyPriceMinor: number;
  termPrices: Record<string, { priceMinor: number } | { discountPercent: number }>;
  features: string[];
  allowances: Record<string, number | null>;
  overage: Record<string, number>;
}

interface AddOnDoc {
  key: string;
  name: string;
  description: string;
  kind: 'ALLOWANCE' | 'FEATURE';
  allowance?: string;
  quantity?: number;
  feature?: string;
  monthlyPriceMinor: number;
  plans: string[];
}

const FEATURES: [string, string, string][] = [
  ['cards', 'Cards', 'Company cards for the team.'],
  ['add_money', 'Add money', 'Bring money in from an account at another bank.'],
  ['scheduled_payments', 'Scheduled payments', 'Payments that repeat on a schedule.'],
  ['international_payments', 'International payments', 'Send money abroad.'],
  ['currency_accounts', 'Currency accounts', 'Hold and convert other currencies.'],
  ['exports', 'Accounting exports', 'Export account activity for your books.'],
  ['get_paid', 'Get paid', 'Take card payments from customers.'],
  ['pay_links', 'Payment links', 'Send a link a customer pays from.'],
  ['spend', 'Spend management', 'Employee cards, expenses and receipts.'],
  ['spend_exports', 'Spend exports', 'Export expenses for your books.'],
  ['assistant', 'Assistant', 'Ask questions and prepare payments in words.'],
  ['team_invitations', 'Team invitations', 'Invite people to the company.'],
];

const ALLOWANCES: [string, string, string, string, AllowancePeriod][] = [
  ['team_members', 'Team members', 'People in the company and open invitations.', 'people', 'STANDING'],
  ['cards', 'Cards', 'Cards that are not cancelled.', 'cards', 'STANDING'],
  ['accounts', 'Accounts', 'Accounts that are not closed.', 'accounts', 'STANDING'],
  ['payments_per_month', 'Payments', 'Payments created in a month.', 'payments', 'MONTHLY'],
];

const BASE = ['cards', 'add_money', 'team_invitations'];
const PRO = [
  ...BASE,
  'scheduled_payments',
  'international_payments',
  'currency_accounts',
  'exports',
  'assistant',
];

/** Free, Pro and Ultra; a year is priced as ten months (illustrative assumptions, never shown as typed figures). */
const PLANS: PlanDoc[] = [
  {
    key: 'free',
    name: 'Free',
    description: 'For a company that is starting out.',
    rank: 0,
    monthlyPriceMinor: 0,
    termPrices: {},
    features: BASE,
    allowances: { team_members: 2, cards: 2, accounts: 3, payments_per_month: 10 },
    overage: {},
  },
  {
    key: 'pro',
    name: 'Pro',
    description: 'For a growing team.',
    rank: 1,
    monthlyPriceMinor: 2900,
    termPrices: { '12': { priceMinor: 29000 } },
    features: PRO,
    allowances: { team_members: 10, cards: 10, accounts: 5, payments_per_month: 100 },
    overage: { payments_per_month: 50 },
  },
  {
    key: 'ultra',
    name: 'Ultra',
    description: 'For a company that runs everything here.',
    rank: 2,
    monthlyPriceMinor: 9900,
    termPrices: { '12': { priceMinor: 99000 } },
    features: FEATURES.map((f) => f[0]),
    allowances: { team_members: 50, cards: 50, accounts: 10, payments_per_month: null },
    overage: {},
  },
];

const ADD_ONS: AddOnDoc[] = [
  {
    key: 'cards_pack_5',
    name: '5 more cards',
    description: 'Five more cards on top of what the plan includes.',
    kind: 'ALLOWANCE',
    allowance: 'cards',
    quantity: 5,
    monthlyPriceMinor: 500,
    plans: [],
  },
  {
    key: 'team_pack_5',
    name: '5 more team members',
    description: 'Five more people on top of what the plan includes.',
    kind: 'ALLOWANCE',
    allowance: 'team_members',
    quantity: 5,
    monthlyPriceMinor: 1000,
    plans: [],
  },
  {
    key: 'spend',
    name: 'Spend management',
    description: 'Employee cards, expenses and receipts.',
    kind: 'FEATURE',
    feature: 'spend',
    monthlyPriceMinor: 1900,
    plans: ['pro'],
  },
];

const TERMS = [1, 12];
const SETTINGS = { fallbackPlan: 'free', graceDays: 7 };
const DAY = 86_400_000;

const halfUp = (n: number) => Math.floor(n + 0.5);

/** The contract's computed price of a plan for a term, and its saving against paying monthly. */
export function termPrice(plan: PlanDoc, months: number): TermPrice {
  const full = plan.monthlyPriceMinor * months;
  const entry = months === 1 ? undefined : plan.termPrices[String(months)];
  const priceMinor = !entry
    ? full
    : 'priceMinor' in entry
      ? entry.priceMinor
      : halfUp(full * (1 - entry.discountPercent / 100));
  const savingMinor = Math.max(0, full - priceMinor);
  return {
    termMonths: months,
    priceMinor,
    perMonthMinor: halfUp(priceMinor / months),
    savingMinor,
    savingPercent: full ? halfUp((savingMinor * 100) / full) : 0,
  };
}

const termWords = (months: number) => (months === 1 ? '1 month' : `${months} months`);

function addMonths(iso: string, months: number): string {
  const d = new Date(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}

const days = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / DAY));

interface Held {
  id: string;
  doc: AddOnDoc;
  state: 'ACTIVE' | 'REMOVING';
}

/**
 * OG-106 in the demo: the sample company holds Ultra, paid monthly, with one add-on and a few invoices. It answers
 * and refuses as the contract says ongem-core does; nothing leaves the browser.
 */
export class DemoPlans implements PlansBackend {
  /** False answers as a brand that sells no plans (404 `plans_not_offered`). */
  offered = true;
  /** The next charge cannot be taken (409 `collection_failed`), as when the account is short. */
  failCollection = false;
  /** The catalogue's refund on cancel: a cancel is at once and the unused part is paid back. */
  refundOnCancel = false;
  private planKey = 'ultra';
  private grant: Grant = 'PAID';
  private termMonths = 1;
  private termStart: string;
  private held: Held[] = [];
  private pending: Subscription['pendingChange'] = null;
  private grace: Subscription['grace'] = null;
  private invoicesState: InvoiceDetail[] = [];
  private atLimits = false;
  private seq = 0;
  /** G-630: the fee schedule version in force; tests raise it to stand for a new schedule taking force. */
  catalogueVersion = 3;
  private catalogueEffectiveAt: string;
  private accepted: AcceptedSchedule | null = null;
  private arrears: { amountMinor: number; currency: string }[] = [];
  private pendingPaymentsState: PendingPayment[] = [];
  private proposalsState: Proposal[] = [];

  constructor(private readonly d: DemoPlansDeps) {
    const now = Date.parse(d.now());
    this.termStart = new Date(now - 12 * DAY).toISOString();
    const scenario = d.scenario();
    if (scenario === 'plan_limits') {
      this.hold('pro', { atLimits: true, addOns: ['spend'] });
    } else {
      this.held = [{ id: 'sao_demo_cards', doc: ADD_ONS[0]!, state: 'ACTIVE' }];
      this.seedInvoices();
    }
    if (scenario === 'plan_grace') this.startGrace();
    this.catalogueEffectiveAt = new Date(now - 40 * DAY).toISOString();
    this.accepted = {
      version: this.catalogueVersion,
      planKey: this.planKey,
      termMonths: this.termMonths,
      acceptedAt: this.termStart,
      channel: 'WEB',
      effectiveAt: this.catalogueEffectiveAt,
    };
    if (scenario === 'plan_fees') this.seedFees(now);
  }

  /** `plan_fees`: an add-on waiting for the bank's debit, a renewal fee still unpaid and a proposal from staff. */
  private seedFees(now: number) {
    const currency = this.d.currency();
    const pack = ADD_ONS[1]!;
    const inv = this.issue(
      'ADD_ON',
      [{ kind: 'ADD_ON', label: pack.name, amountMinor: pack.monthlyPriceMinor }],
      new Date(now - DAY).toISOString(),
      [this.termStart, this.termEnd],
      'AWAITING_BANK_DEBIT',
    );
    this.pendingPaymentsState = [
      {
        invoiceId: inv.id,
        number: inv.number,
        type: 'ADD_ON',
        addOnKey: pack.key,
        amountMinor: inv.totalMinor,
        currency,
        invoiceState: 'AWAITING_BANK_DEBIT',
      },
    ];
    this.arrears = [{ amountMinor: 4_900, currency }];
    this.proposalsState = [
      {
        id: 'prp_demo_1',
        planKey: 'pro',
        planName: PLANS.find((p) => p.key === 'pro')!.name,
        termMonths: 12,
        grant: 'PAID',
        reason: 'You asked support for a yearly plan with fewer cards.',
        state: 'PROPOSED',
        proposedAt: new Date(now - 2 * DAY).toISOString(),
        expiresAt: new Date(now + 12 * DAY).toISOString(),
        decidedAt: null,
      },
    ];
  }

  /** G-630: a choice must cite the schedule shown, and it must still be the one in force. */
  private checkVersion(version: number | undefined) {
    if (version === undefined || version === null) throw new DemoApiError(422, 'catalogue_version_required');
    if (version !== this.catalogueVersion) throw new DemoApiError(409, 'catalogue_version_stale');
  }

  private acceptSchedule(planKey: string, termMonths: number, channel: string) {
    this.accepted = {
      version: this.catalogueVersion,
      planKey,
      termMonths,
      acceptedAt: this.d.now(),
      channel,
      effectiveAt: this.catalogueEffectiveAt,
    };
  }

  /**
   * Puts the company on [planKey] (reviews and tests): `atLimits` counts every allowance as used up to its limit, so
   * the next card, invitation, account or payment is refused as ongem-core refuses it.
   */
  hold(
    planKey: string,
    opts: { atLimits?: boolean; grant?: Grant; addOns?: string[]; termMonths?: number } = {},
  ) {
    this.planKey = planKey;
    this.grant = opts.grant ?? 'PAID';
    this.termMonths = opts.termMonths ?? 1;
    this.atLimits = opts.atLimits ?? false;
    this.pending = null;
    this.grace = null;
    this.held = (opts.addOns ?? []).map((key, i) => ({
      id: `sao_demo_${i + 1}`,
      doc: ADD_ONS.find((a) => a.key === key)!,
      state: 'ACTIVE' as const,
    }));
    this.invoicesState = [];
  }

  private get plan(): PlanDoc {
    return PLANS.find((p) => p.key === this.planKey)!;
  }

  private get termEnd(): string {
    return addMonths(this.termStart, this.termMonths);
  }

  private get charged(): boolean {
    return this.grant === 'PAID' && this.plan.monthlyPriceMinor > 0;
  }

  private canManage() {
    return this.d.role().toUpperCase() === 'OWNER';
  }

  private requireOffered() {
    if (!this.offered) throw new DemoApiError(404, PLANS_NOT_OFFERED);
  }

  private requireManage() {
    this.requireOffered();
    if (!this.canManage()) throw new DemoApiError(403, 'forbidden');
  }

  private extra(allowance: string, held: Held[] = this.held): number {
    return held
      .filter((h) => h.doc.kind === 'ALLOWANCE' && h.doc.allowance === allowance)
      .reduce((n, h) => n + (h.doc.quantity ?? 0), 0);
  }

  private limitOf(plan: PlanDoc, allowance: string, held: Held[] = this.held): number | null {
    const included = plan.allowances[allowance];
    return included === null || included === undefined ? null : included + this.extra(allowance, held);
  }

  private usedOf(allowance: string): number {
    const actual = this.d.used()[allowance] ?? 0;
    const limit = this.limitOf(this.plan, allowance);
    return this.atLimits && limit !== null ? Math.max(actual, limit) : actual;
  }

  private includes(feature: string): 'PLAN' | 'ADD_ON' | null {
    if (this.plan.features.includes(feature)) return 'PLAN';
    return this.held.some((h) => h.doc.kind === 'FEATURE' && h.doc.feature === feature) ? 'ADD_ON' : null;
  }

  private remaining(): { left: number; total: number } {
    const total = Math.max(1, days(this.termStart, this.termEnd));
    return { left: Math.min(total, days(this.d.now(), this.termEnd)), total };
  }

  private view(): Subscription {
    const plan = this.plan;
    const price = termPrice(plan, this.termMonths);
    const lines: ChargeLine[] = [];
    const next = this.pending ? PLANS.find((p) => p.key === this.pending!.planKey)! : plan;
    const nextMonths = this.pending?.termMonths ?? this.termMonths;
    const nextPrice = termPrice(next, nextMonths).priceMinor;
    if (this.grant === 'PAID' && nextPrice > 0)
      lines.push({ kind: 'PLAN', label: `${next.name}, ${termWords(nextMonths)}`, amountMinor: nextPrice });
    if (this.grant === 'PAID')
      for (const h of this.held.filter((x) => x.state === 'ACTIVE'))
        lines.push({ kind: 'ADD_ON', label: h.doc.name, amountMinor: h.doc.monthlyPriceMinor * nextMonths });
    const amountMinor = lines.reduce((n, l) => n + l.amountMinor, 0);
    return {
      brand: 'demo',
      plan: { key: plan.key, name: plan.name, rank: plan.rank },
      grant: this.grant,
      state: this.grace ? 'GRACE' : 'ACTIVE',
      currency: this.d.currency(),
      termMonths: this.termMonths,
      termStart: this.termStart,
      termEnd: this.termEnd,
      termPriceMinor: this.grant === 'PAID' ? price.priceMinor : 0,
      nextCharge: amountMinor > 0 && !this.grace ? { at: this.termEnd, amountMinor, lines } : null,
      pendingChange: this.pending,
      grace: this.grace,
      usage: ALLOWANCES.map(([allowance, title, , unit, period]) => {
        const included = plan.allowances[allowance] ?? null;
        const extra = this.extra(allowance);
        return {
          allowance,
          title,
          unit,
          period,
          used: this.usedOf(allowance),
          included,
          extra,
          limit: included === null ? null : included + extra,
          overageUnitMinor: plan.overage[allowance] ?? null,
        };
      }),
      features: FEATURES.map(([key, title]) => {
        const source = this.includes(key);
        return { key, title, included: source !== null, source };
      }),
      addOns: this.held.map((h): HeldAddOn => ({
        id: h.id,
        key: h.doc.key,
        name: h.doc.name,
        kind: h.doc.kind,
        quantity: 1,
        monthlyPriceMinor: h.doc.monthlyPriceMinor,
        state: h.state,
        endsAt: h.state === 'REMOVING' ? this.termEnd : null,
      })),
      canManage: this.canManage(),
      catalogueVersion: this.catalogueVersion,
      catalogueEffectiveAt: this.catalogueEffectiveAt,
      acceptedSchedule: this.accepted,
      arrears: this.arrears,
      pendingPayments: this.pendingPaymentsState,
    };
  }

  private cataloguePlan(p: PlanDoc): CataloguePlan {
    return {
      key: p.key,
      name: p.name,
      description: p.description,
      rank: p.rank,
      current: p.key === this.planKey,
      monthlyPriceMinor: p.monthlyPriceMinor,
      prices: TERMS.map((m) => termPrice(p, m)),
      features: [...p.features],
      allowances: ALLOWANCES.map(([allowance, title, , unit, period]) => ({
        allowance,
        title,
        unit,
        period,
        limit: p.allowances[allowance] ?? null,
        overageUnitMinor: p.overage[allowance] ?? null,
      })),
    };
  }

  private addOnAvailable(a: AddOnDoc): boolean {
    if (a.plans.length && !a.plans.includes(this.planKey)) return false;
    if (a.kind === 'FEATURE') return this.includes(a.feature!) === null;
    return this.plan.allowances[a.allowance!] !== null;
  }

  /** `GET /v1/public/brand/plans` as the demo answers it: no plan is the visitor's, every add-on is on sale. */
  publicCatalogue(): Catalogue {
    return {
      ...this.catalogueNow(),
      plans: PLANS.map((p) => ({ ...this.cataloguePlan(p), current: false })),
      addOns: ADD_ONS.map((a) => this.addOnView(a, true)),
    };
  }

  private addOnView(a: AddOnDoc, available: boolean): CatalogueAddOn {
    return {
      key: a.key,
      name: a.name,
      description: a.description,
      kind: a.kind,
      allowance: a.allowance ?? null,
      quantity: a.quantity ?? null,
      feature: a.feature ?? null,
      monthlyPriceMinor: a.monthlyPriceMinor,
      available,
    };
  }

  private catalogueNow(): Catalogue {
    return {
      brand: 'demo',
      currency: this.d.currency(),
      terms: TERMS.map((months) => ({ months })),
      plans: PLANS.map((p) => this.cataloguePlan(p)),
      addOns: ADD_ONS.map((a) => this.addOnView(a, this.addOnAvailable(a))),
      fallbackPlan: SETTINGS.fallbackPlan,
      catalogueVersion: this.catalogueVersion,
      catalogueEffectiveAt: this.catalogueEffectiveAt,
      featureCatalogue: FEATURES.map(([key, title, description]) => ({ key, title, description })),
      allowanceCatalogue: ALLOWANCES.map(([key, title, description, unit, period]) => ({
        key,
        title,
        description,
        unit,
        period,
      })),
    };
  }

  private issue(
    kind: InvoiceDetail['kind'],
    lines: ChargeLine[],
    issuedAt: string,
    period: [string, string],
    state: InvoiceDetail['state'] = 'PAID',
  ): InvoiceDetail {
    this.seq += 1;
    const inv: InvoiceDetail = {
      id: `sin_demo_${this.seq}`,
      number: `INV-${String(28 + this.seq).padStart(6, '0')}`,
      kind,
      state,
      issuedAt,
      periodStart: period[0],
      periodEnd: period[1],
      currency: this.d.currency(),
      totalMinor: lines.reduce((n, l) => n + l.amountMinor, 0),
      paidAt: state === 'PAID' ? issuedAt : null,
      dueReason: state === 'DUE' ? 'insufficient_funds' : null,
      lines: lines.map((l) => ({ ...l, quantity: 1, unitMinor: l.amountMinor })),
      accountLast4: this.d.accountLast4(),
      attempts: 1,
      lastAttemptAt: issuedAt,
    };
    this.invoicesState = [inv, ...this.invoicesState];
    return inv;
  }

  private seedInvoices() {
    const ultra = PLANS[2]!;
    const pro = PLANS[1]!;
    const pack = ADD_ONS[0]!;
    const lastStart = addMonths(this.termStart, -1);
    const upgradeAt = new Date(Date.parse(lastStart) + 10 * DAY).toISOString();
    const packAt = new Date(Date.parse(lastStart) + 18 * DAY).toISOString();
    const total = Math.max(1, days(lastStart, this.termStart));
    const part = (minor: number, left: number) => halfUp((minor * left) / total);
    this.issue(
      'CHANGE',
      [
        {
          kind: 'PLAN',
          label: `${ultra.name}, rest of the term (${total - 10} of ${total} days)`,
          amountMinor: part(ultra.monthlyPriceMinor, total - 10),
        },
        {
          kind: 'CREDIT',
          label: `Unused part of ${pro.name}`,
          amountMinor: -part(pro.monthlyPriceMinor, total - 10),
        },
      ],
      upgradeAt,
      [upgradeAt, this.termStart],
    );
    this.issue(
      'ADD_ON',
      [
        {
          kind: 'ADD_ON',
          label: `${pack.name}, rest of the term (${total - 18} of ${total} days)`,
          amountMinor: part(pack.monthlyPriceMinor, total - 18),
        },
      ],
      packAt,
      [packAt, this.termStart],
    );
    this.issue(
      'RENEWAL',
      [
        { kind: 'PLAN', label: `${ultra.name}, ${termWords(1)}`, amountMinor: ultra.monthlyPriceMinor },
        { kind: 'ADD_ON', label: pack.name, amountMinor: pack.monthlyPriceMinor },
      ],
      this.termStart,
      [this.termStart, this.termEnd],
    );
  }

  /** The renewal of two days ago could not be collected: the plan is kept for the days of grace. */
  private startGrace() {
    const now = Date.parse(this.d.now());
    const since = new Date(now - 2 * DAY).toISOString();
    this.termStart = since;
    const sub = this.view();
    const lines = sub.nextCharge?.lines ?? [];
    const due = this.issue('RENEWAL', lines, since, [since, this.termEnd], 'DUE');
    this.grace = {
      since,
      until: new Date(Date.parse(since) + SETTINGS.graceDays * DAY).toISOString(),
      invoiceId: due.id,
      amountMinor: due.totalMinor,
    };
  }

  private refusalsFor(plan: PlanDoc, held: Held[]): FitRefusal[] {
    // A monthly count starts again before a change at the end of the term, so only standing counts can refuse.
    return ALLOWANCES.filter((a) => a[4] === 'STANDING').flatMap(([allowance, title]) => {
      const limit = this.limitOf(plan, allowance, held);
      const used = this.usedOf(allowance);
      return limit !== null && used > limit ? [{ allowance, title, used, limit }] : [];
    });
  }

  private keptOn(plan: PlanDoc): Held[] {
    return this.held.filter(
      (h) =>
        (!h.doc.plans.length || h.doc.plans.includes(plan.key)) &&
        !(h.doc.kind === 'FEATURE' && plan.features.includes(h.doc.feature!)),
    );
  }

  /** What a cancel does: the fallback plan at the term end, or at once with the unused part paid back. */
  private cancelPreview(): ChangePreview {
    const fallback = PLANS.find((p) => p.key === SETTINGS.fallbackPlan)!;
    const refusals = this.refusalsFor(fallback, this.keptOn(fallback));
    if (this.refundOnCancel && this.charged) {
      const { left, total } = this.remaining();
      const back = halfUp((termPrice(this.plan, this.termMonths).priceMinor * left) / total);
      return {
        kind: 'CANCEL',
        effect: 'NOW',
        effectiveAt: this.d.now(),
        chargeNowMinor: 0,
        creditMinor: back,
        lines: [
          { kind: 'CREDIT', label: `Refund of the unused part of ${this.plan.name}`, amountMinor: -back },
        ],
        nextTermPriceMinor: 0,
        nextChargeAt: null,
        refusals,
      };
    }
    return {
      kind: 'CANCEL',
      effect: 'AT_TERM_END',
      effectiveAt: this.termEnd,
      chargeNowMinor: 0,
      creditMinor: 0,
      lines: [],
      nextTermPriceMinor: 0,
      nextChargeAt: null,
      refusals,
    };
  }

  private previewOf(r: ChangeRequest): ChangePreview {
    if (r.cancel) return this.cancelPreview();
    const target = PLANS.find((p) => p.key === r.planKey);
    if (!target) throw new DemoApiError(404, 'plan_not_found');
    if (!TERMS.includes(r.termMonths)) throw new DemoApiError(422, 'term_not_offered');
    const none: ChangePreview = {
      kind: 'NONE',
      effect: 'NONE',
      effectiveAt: null,
      chargeNowMinor: 0,
      creditMinor: 0,
      lines: [],
      nextTermPriceMinor: null,
      nextChargeAt: null,
      refusals: [],
    };
    const samePlan = target.key === this.planKey;
    if (samePlan && r.termMonths === this.termMonths) return none;
    const now = this.d.now();
    const price = termPrice(target, r.termMonths).priceMinor;
    const currentPrice = this.charged ? termPrice(this.plan, this.termMonths).priceMinor : 0;
    const refusals = this.refusalsFor(target, this.keptOn(target));
    const kind: ChangePreview['kind'] = samePlan
      ? 'TERM_CHANGE'
      : target.rank > this.plan.rank
        ? 'UPGRADE'
        : target.key === SETTINGS.fallbackPlan
          ? 'CANCEL'
          : 'DOWNGRADE';
    const immediate = (lines: ChargeLine[], nextChargeAt: string): ChangePreview => {
      const sum = lines.reduce((n, l) => n + l.amountMinor, 0);
      return {
        kind,
        effect: 'NOW',
        effectiveAt: now,
        chargeNowMinor: Math.max(0, sum),
        creditMinor: Math.max(0, -sum),
        lines,
        nextTermPriceMinor: price,
        nextChargeAt: price > 0 ? nextChargeAt : null,
        refusals,
      };
    };
    // From a plan that costs nothing every change takes effect at once, charged in full.
    if (!this.charged)
      return immediate(
        price > 0
          ? [{ kind: 'PLAN', label: `${target.name}, ${termWords(r.termMonths)}`, amountMinor: price }]
          : [],
        addMonths(now, r.termMonths),
      );
    const { left, total } = this.remaining();
    const unused = halfUp((currentPrice * left) / total);
    if (r.termMonths > this.termMonths && target.rank >= this.plan.rank)
      return immediate(
        [
          { kind: 'PLAN', label: `${target.name}, ${termWords(r.termMonths)}`, amountMinor: price },
          { kind: 'CREDIT', label: `Unused part of ${this.plan.name}`, amountMinor: -unused },
        ],
        addMonths(now, r.termMonths),
      );
    if (r.termMonths === this.termMonths && target.rank > this.plan.rank)
      return immediate(
        [
          {
            kind: 'PLAN',
            label: `${target.name}, rest of the term (${left} of ${total} days)`,
            amountMinor: halfUp((price * left) / total),
          },
          { kind: 'CREDIT', label: `Unused part of ${this.plan.name}`, amountMinor: -unused },
        ],
        this.termEnd,
      );
    return {
      kind: kind === 'UPGRADE' ? 'TERM_CHANGE' : kind,
      effect: 'AT_TERM_END',
      effectiveAt: this.termEnd,
      chargeNowMinor: 0,
      creditMinor: 0,
      lines: [],
      nextTermPriceMinor: price,
      nextChargeAt: price > 0 ? this.termEnd : null,
      refusals,
    };
  }

  private collect() {
    if (this.failCollection)
      throw new DemoApiError(409, 'collection_failed', undefined, undefined, undefined, undefined, {
        reason: 'insufficient_funds',
      });
  }

  /**
   * What ongem-core checks before an action that counts against an allowance: at the limit with no overage fee it
   * answers 403 `plan_upgrade_required`. Called by the demo's own invite, card, account and payment calls.
   */
  enforce(allowance: string) {
    if (!this.offered) return;
    const limit = this.limitOf(this.plan, allowance);
    if (limit === null || this.plan.overage[allowance] !== undefined) return;
    const used = this.usedOf(allowance);
    if (used < limit) return;
    const title = ALLOWANCES.find((a) => a[0] === allowance)?.[1] ?? allowance;
    throw planRefused(
      {
        status: 403,
        detail: `Your plan includes ${limit} ${title.toLowerCase()}.`,
        reason: 'allowance',
        allowance,
        limit,
        used,
        plan: this.planKey,
      },
      true,
    );
  }

  subscription = async () => {
    this.requireOffered();
    return this.d.log('subscription', this.view());
  };

  catalogue = async () => {
    this.requireOffered();
    return this.d.log('planCatalogue', this.catalogueNow());
  };

  preview = async (r: ChangeRequest) => {
    this.requireManage();
    return this.d.log('planPreview', this.previewOf(r));
  };

  change = async (r: ChangeRequest): Promise<ChangeResult> => {
    this.requireManage();
    this.checkVersion(r.catalogueVersion);
    const p = this.previewOf(r);
    if (p.refusals.length)
      throw new DemoApiError(409, 'plan_does_not_fit', undefined, undefined, undefined, undefined, {
        refusals: p.refusals,
      });
    const target = PLANS.find((x) => x.key === r.planKey)!;
    let invoiceId: string | null = null;
    if (p.effect === 'NOW') {
      if (p.chargeNowMinor > 0) this.collect();
      const now = this.d.now();
      const sameTerm = r.termMonths === this.termMonths && this.charged;
      const end = sameTerm ? this.termEnd : addMonths(now, r.termMonths);
      if (p.lines.length) invoiceId = this.issue('CHANGE', p.lines, now, [now, end]).id;
      this.held = this.keptOn(target);
      this.planKey = target.key;
      this.grant = 'PAID';
      if (!sameTerm) this.termStart = now;
      this.termMonths = r.termMonths;
      this.pending = null;
      this.atLimits = false;
    } else if (p.effect === 'AT_TERM_END') {
      this.pending = {
        kind: p.kind === 'CANCEL' ? 'CANCEL' : p.kind === 'TERM_CHANGE' ? 'TERM_CHANGE' : 'DOWNGRADE',
        planKey: target.key,
        planName: target.name,
        termMonths: r.termMonths,
        effectiveAt: this.termEnd,
      };
    }
    if (p.effect !== 'NONE') this.acceptSchedule(target.key, r.termMonths, 'WEB');
    return this.d.log('planChange', { subscription: this.view(), invoiceId });
  };

  keepPlan = async () => {
    this.requireManage();
    if (!this.pending) throw new DemoApiError(404, 'no_pending_change');
    this.pending = null;
    return this.d.log('planKeep', this.view());
  };

  cancel = async (): Promise<ChangeResult> => {
    this.requireManage();
    const fallback = PLANS.find((p) => p.key === SETTINGS.fallbackPlan)!;
    const p = this.cancelPreview();
    if (p.refusals.length)
      throw new DemoApiError(409, 'plan_does_not_fit', undefined, undefined, undefined, undefined, {
        refusals: p.refusals,
      });
    if (p.effect === 'NOW') {
      const now = this.d.now();
      const invoiceId = this.issue('REFUND', p.lines, now, [now, this.termEnd]).id;
      this.held = this.keptOn(fallback);
      this.planKey = fallback.key;
      this.grant = 'PAID';
      this.termStart = now;
      this.termMonths = 1;
      this.pending = null;
      return this.d.log('planCancel', { subscription: this.view(), invoiceId });
    }
    this.pending = {
      kind: 'CANCEL',
      planKey: fallback.key,
      planName: fallback.name,
      termMonths: 1,
      effectiveAt: this.termEnd,
    };
    return this.d.log('planCancel', { subscription: this.view(), invoiceId: null });
  };

  addAddOn = async (key: string): Promise<ChangeResult> => {
    this.requireManage();
    const doc = ADD_ONS.find((a) => a.key === key);
    if (!doc || (doc.plans.length && !doc.plans.includes(this.planKey)))
      throw new DemoApiError(409, 'add_on_not_available');
    if (doc.kind === 'FEATURE' && this.includes(doc.feature!) !== null)
      throw new DemoApiError(409, 'add_on_already_active');
    const { left, total } = this.remaining();
    const amountMinor = this.charged ? halfUp((doc.monthlyPriceMinor * this.termMonths * left) / total) : 0;
    let invoiceId: string | null = null;
    if (amountMinor > 0) {
      this.collect();
      invoiceId = this.issue(
        'ADD_ON',
        [{ kind: 'ADD_ON', label: `${doc.name}, rest of the term (${left} of ${total} days)`, amountMinor }],
        this.d.now(),
        [this.d.now(), this.termEnd],
      ).id;
    }
    this.seq += 1;
    this.held = [...this.held, { id: `sao_demo_new_${this.seq}`, doc, state: 'ACTIVE' }];
    return this.d.log('planAddOn', { subscription: this.view(), invoiceId });
  };

  removeAddOn = async (id: string): Promise<ChangeResult> => {
    this.requireManage();
    const h = this.held.find((x) => x.id === id);
    if (!h) throw new DemoApiError(404, 'add_on_not_found');
    const refusals = this.refusalsFor(
      this.plan,
      this.held.filter((x) => x !== h),
    );
    if (refusals.length)
      throw new DemoApiError(409, 'plan_does_not_fit', undefined, undefined, undefined, undefined, {
        refusals,
      });
    h.state = 'REMOVING';
    return this.d.log('planRemoveAddOn', { subscription: this.view(), invoiceId: null });
  };

  invoices = async () => {
    this.requireOffered();
    return this.d.log(
      'planInvoices',
      this.invoicesState.map((i): InvoiceView => ({
        id: i.id,
        number: i.number,
        kind: i.kind,
        state: i.state,
        issuedAt: i.issuedAt,
        periodStart: i.periodStart,
        periodEnd: i.periodEnd,
        currency: i.currency,
        totalMinor: i.totalMinor,
        paidAt: i.paidAt,
        dueReason: i.dueReason,
      })),
    );
  };

  invoice = async (id: string) => {
    this.requireOffered();
    const found = this.invoicesState.find((i) => i.id === id);
    if (!found) throw new DemoApiError(404, 'invoice_not_found');
    return this.d.log('planInvoice', found);
  };

  proposals = async () => {
    this.requireOffered();
    return this.d.log('planProposals', this.proposalsState);
  };

  private answer(id: string, state: 'ACCEPTED' | 'DECLINED'): Proposal {
    const p = this.proposalsState.find((x) => x.id === id && x.state === 'PROPOSED');
    if (!p) throw new DemoApiError(404, 'proposal_not_found');
    const next = { ...p, state, decidedAt: this.d.now() };
    this.proposalsState = this.proposalsState.map((x) => (x.id === id ? next : x));
    return next;
  }

  acceptProposal = async (id: string, catalogueVersion: number) => {
    this.requireManage();
    this.checkVersion(catalogueVersion);
    return this.d.log('planAcceptProposal', this.answer(id, 'ACCEPTED'));
  };

  declineProposal = async (id: string) => {
    this.requireManage();
    return this.d.log('planDeclineProposal', this.answer(id, 'DECLINED'));
  };

  withdrawPendingPayment = async (invoiceId: string) => {
    this.requireManage();
    const p = this.pendingPaymentsState.find((x) => x.invoiceId === invoiceId);
    if (!p) throw new DemoApiError(404, 'invoice_not_found');
    if (p.invoiceState !== 'DUE') throw new DemoApiError(409, 'invalid_transition');
    this.pendingPaymentsState = this.pendingPaymentsState.filter((x) => x !== p);
    this.invoicesState = this.invoicesState.map((i) => (i.id === invoiceId ? { ...i, state: 'VOID' } : i));
    return this.d.log('planWithdrawPending', this.view());
  };
}
