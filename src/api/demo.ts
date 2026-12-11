import { ACCEPTANCE_ENABLED } from '../acceptance/api';
import { DemoAcceptance } from '../acceptance/demo';
import { invitableRoles, permissionsOf, Permission, type OnGemApi } from './client';
import {
  demoForeignAccounts,
  demoIndicativeTotal,
  OPS,
  demoAccounts,
  demoApplication,
  demoCards,
  demoDisclosures,
  demoFundingSources,
  demoMe,
  demoPayments,
  demoRecipients,
  demoStatement,
  demoStatements,
  demoTickets,
  demoTransactions,
  disclosureBody,
  money,
  demoNotices,
  demoDevices,
  demoSecurity,
  demoPreferences,
  demoInviteCompany,
  NOTICE_KINDS,
  DEMO_OWNER_THRESHOLD,
  DEMO_ONBOARDING_RULES,
  demoHandover,
} from './demoData';
import { DemoAssistant } from '../assistant/demoAssistant';
import { DemoFx } from './demoFx';
import { DemoSpend } from '../spend/demo';
import { DemoPlans } from '../plans/demo';
import { DemoUae } from '../uae/demoData';
import { DemoApiError } from './errors';
import { DEFAULT_SUPPORT_OPTIONS } from './supportOptions';
import { t } from '../i18n/store';
import { normaliseIban, uaeIbanValid } from '../lib/iban';
import { nthRun } from '../lib/schedule';
import { formatMinor } from '../lib/format';
import { brand as activeBrand, bundledBrand, type Brand } from '../lib/brand';
import { samplePdf } from './samplePdf';
import { IS_AE, REGION, REGION_CONFIG } from '../region';
import { REVERIFICATION_CANCELLED } from './reverify';
import type {
  Account,
  AssistantStreamEvent,
  RecordedEvent,
  Application,
  Card,
  CardCandidate,
  IssueCard,
  CardWidgetKind,
  CardWidgetSession,
  CreatePayment,
  CreateRecipient,
  CreateTopUp,
  CreateSchedule,
  FundingSource,
  PaymentSchedule,
  IdCapture,
  LinkFundingSource,
  IdDocument,
  InviteView,
  Me,
  OpenTicket,
  OnboardingRules,
  OwnerIdentity,
  Payment,
  TicketDetail,
  DeviceView,
  NoticeView,
  NotificationPreferences,
  SmsConsentAcceptance,
  PreferenceChange,
  ExportRequest,
  ExportRun,
  CreateInternationalRecipient,
  CreateQuote,
  CreateMovement,
  MyInvite,
  InviteStatus,
  SignUpConsent,
  HandoverState,
  ApplicationDocument,
  ApplicationDocuments,
} from './types';

/**
 * What a step-up confirms (FA-032): the action and, where it has them, the amount, the payee and a card or account's
 * last four, so the dialog names what the code approves.
 */
export interface StepUpDetail {
  action:
    | 'payment_send'
    | 'payment_approve'
    | 'topup'
    | 'schedule'
    | 'schedule_resume'
    | 'recipient'
    | 'funding_link'
    | 'funding_remove'
    | 'card_issue'
    | 'card_freeze'
    | 'card_unfreeze'
    | 'card_details'
    | 'account_open'
    | 'fx_accept'
    | 'movement_submit'
    | 'movement_approve'
    | 'movement_cancel'
    | 'spend_card_issue'
    | 'spend_policy_approve'
    | 'spend_policy_reject'
    | 'deposit_book'
    | 'deposit_close'
    | 'deposit_maturity'
    | 'bill_pay'
    | 'card_activate'
    | 'card_limit'
    | 'card_cancel';
  amount?: { amountMinor: number; currency: string };
  payee?: string;
  last4?: string;
}

export interface DemoOptions {
  me?: Me;
  /** Step-up in demo mode: the same dialog as live, any six digits; false when cancelled. */
  stepUp?: (purpose: string, detail?: StepUpDetail) => Promise<boolean>;
  now?: () => string;
  /** The company picked in the switcher (G-69); null is the person's default. */
  companyId?: string | null;
  /** The application to start from (tests); the sample one otherwise. */
  application?: Application;
  /** Who approves a new top-up (Q-091): ONGEM shows a one-person company (`/sign-in?demo=solo`). */
  approvalBy?: 'COMPANY' | 'ONGEM';
  /**
   * FA-056: review switches for states demo data never reaches (`/demo?state=` in the address): `readonly` opens the
   * company FROZEN, `slow` answers every read after 1.5 s, `error` fails every read but the person's own; OG-049:
   * `currencies` adds balances in other currencies, `currencies_total` also the indicative total across them.
   */
  scenario?: DemoScenario | null;
  /** OG-074: card details, PIN and a new card wait until this time, as after a credential change (tests). */
  credentialWaitUntil?: string;
  /** OG-023 R12: the region this demo client stands for (the build's region by default). */
  region?: string;
  /** The person as another region's API answers them, or 'down' when that region does not answer (tests). */
  regions?: Partial<Record<string, Me | 'down'>>;
}

/** A demo account of a company other than the person's default carries the company in its id, so ids never clash. */
export type DemoScenario =
  | 'readonly'
  | 'slow'
  | 'error'
  | 'currencies'
  | 'currencies_total'
  | 'invites'
  | 'spend_review'
  | 'plan_limits'
  | 'plan_grace'
  | 'plan_fees'
  | 'closing'
  | 'pilot'
  | 'second_bank_wait';

const COMPANY_SUFFIX = /_(cmp_[A-Za-z0-9_]+)$/;
/** Web A-23: ongem-core's `ongem.identity.devices.hide-signed-out-after` default, 30 days. */
const DEVICE_SIGNED_OUT_SHOWN_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Submitted and not yet decided: the bank may still ask for an ID document (ongem-core FounderDocv.OPEN). */
const CAPTURE_OPEN = ['SUBMITTED', 'VERIFYING', 'MORE_INFO', 'IN_REVIEW', 'EDD', 'PENDING_BANK'];

/**
 * Demo mode (OG-030): ongem-app's DemoOnGemApi in TypeScript. Sample data that follows ongem-core's shapes, roles and
 * step-up; nothing leaves the browser and nothing is stored.
 */
export class DemoOnGemApi implements OnGemApi {
  readonly kind = 'demo' as const;
  /**
   * OG-082 `GET /v1/public/brand` as the demo answers it: the bundled brand [id] names (harbor, the neutral demo brand),
   * else the environment's, so a brand works in the demo without ongem-core.
   */
  brand = async (id?: string | null): Promise<Brand> => structuredClone(bundledBrand(id ?? undefined));
  private accountsState: Account[] = demoAccounts();
  private recipientsState = demoRecipients();
  private paymentsState: Payment[] = demoPayments();
  private cardsState: Card[] = demoCards();
  private applicationState: Application;
  private captures: IdCapture[] = [];
  private documentsState: ApplicationDocuments = { requests: [], documents: [] };
  private fundingState: FundingSource[] = demoFundingSources();
  private schedulesState: PaymentSchedule[] = [];
  /** A schedule's next occurrence (from 0), as ongem-core keeps it. */
  private occurrence = new Map<string, number>();
  private disclosuresState = demoDisclosures();
  /** Who approves a new top-up (Q-091): COMPANY in the demo, ONGEM to show a one-person company. */
  approvalBy: 'COMPANY' | 'ONGEM' = 'COMPANY';
  private ticketsState: TicketDetail[] = demoTickets();
  private noticesState: NoticeView[] = demoNotices().map((n) => ({
    ...n,
    category: n.category ?? NOTICE_KINDS.find((k) => k[0] === n.kind)?.[1],
  }));
  /** OG-014: this company's overrides, by kind. */
  private companyPrefs = new Map<string, PreferenceChange>();
  private preferencesState: NotificationPreferences = {
    kinds: demoPreferences(),
    smsNumberLast4: null,
    smsVerified: false,
  };
  /** The demo SMS code: any 6 digits but 000000, which the demo answers as wrong. */
  private smsPending = false;
  /** OG-024: export runs; each read of a run moves it on one step (QUEUED, RUNNING, DONE), as the background job would. */
  private exportsState: ExportRun[] = [];
  /** A period the demo refuses as if the bank's statement disagreed (`statement_mismatch`), for the Refused screen. */
  refuseExportOf: string | null = null;
  private seq = 0;
  readonly stepUps: string[] = [];
  /** Demo recording stays in memory: events are masked but never leave the browser. */
  readonly recorded: RecordedEvent[] = [];
  readonly assistant = new DemoAssistant(this);
  /** Every call the screens made, for the tests. */
  readonly calls: string[] = [];
  private me_: Me;
  private readonly home: string | null;
  private invitesState: InviteView[] = [];
  private readonly now: () => string;

  constructor(private readonly opts: DemoOptions = {}) {
    const me = opts.me ?? demoMe;
    this.home = me.companyId ?? null;
    this.me_ = opts.companyId ? { ...me, companyId: opts.companyId } : me;
    if (opts.scenario === 'readonly')
      this.me_ = {
        ...this.me_,
        memberships: this.me_.memberships.map((m) =>
          m.companyId === (this.me_.companyId ?? m.companyId) ? { ...m, companyState: 'FROZEN' } : m,
        ),
      };
    this.now = opts.now ?? (() => '2026-10-29T15:00:00Z');
    this.applicationState = opts.application ?? demoApplication();
    if (opts.approvalBy) this.approvalBy = opts.approvalBy;
    this.myInvitesState = this.waitingInvites();
    const company = opts.companyId;
    if (opts.scenario === 'currencies' || opts.scenario === 'currencies_total')
      this.accountsState = [...this.accountsState, ...demoForeignAccounts()];
    if (company && company !== this.home)
      this.accountsState = this.accountsState.map((a) => ({ ...a, id: `${a.id}_${company}` }));
    // G-634: `?state=closing` holds the second account's balance for the closure payout, with no own account verified.
    if (opts.scenario === 'closing') {
      const second = this.accountsState[1];
      if (second)
        this.accountsState = this.accountsState.map((a) =>
          a.id === second.id ? { ...a, status: 'RESTRICTED' } : a,
        );
      this.fundingState = this.fundingState.filter((f) => f.state !== 'VERIFIED');
    }
    // G-637, G-638: `?state=pilot`: a payment staff approved, and one waiting for the company to add an approver.
    if (opts.scenario === 'pilot') {
      const waiting = this.paymentsState.find((p) => p.state === 'PENDING_APPROVAL');
      const sent = this.paymentsState.find((p) => p.state === 'SENT');
      this.paymentsState = this.paymentsState.map((p) =>
        p === waiting
          ? { ...p, approvalBy: 'ADD_APPROVER' }
          : p === sent
            ? {
                ...p,
                decisions: [
                  {
                    actorKind: 'BRAND_STAFF',
                    decision: 'APPROVED',
                    at: p.timeline[1]?.at ?? p.createdAt ?? this.now(),
                    by: activeBrand().names.product,
                    criteriaMet: true,
                  },
                ],
              }
            : p,
      );
    }
  }

  /** G-633: as ongem-core's default setting, a verified own account is required while a closure balance is held. */
  fundingRequirement = async () => {
    this.require(Permission.PAYMENT_VIEW);
    const held = this.accountsState.some((a) => a.status === 'RESTRICTED');
    return this.log('fundingRequirement', {
      requiredWhen: 'WHILE_BALANCE_HELD',
      required: held,
      met: this.fundingState.some((f) => f.state === 'VERIFIED'),
    });
  };

  /** G-634, G-635: a RESTRICTED account holds its balance for the payout; a verified own account proposes the payout. */
  accountClosure = async (id: string) => {
    const a = await this.account(id);
    if (a.status !== 'RESTRICTED')
      return this.log('accountClosure', {
        accountId: id,
        status: a.status,
        closing: false,
        hold: null,
        notice: null,
      });
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(Date.parse(this.now()) + days * day).toISOString();
    const own = this.fundingState.find((f) => f.state === 'VERIFIED');
    const currency = a.balance?.posted.currency ?? REGION_CONFIG.currency;
    const heldMinor = a.balance?.posted.amountMinor ?? 0;
    return this.log('accountClosure', {
      accountId: id,
      status: a.status,
      closing: true,
      hold: {
        state: own ? 'PAYOUT_PROPOSED' : 'HELD',
        amountMinor: heldMinor,
        currency,
        deadline: at(60),
        linkRequired: !own,
      },
      notice: {
        closureDate: at(30).slice(0, 10),
        startedBy: 'COMPANY',
        payout: 'HOLD_FOR_PAYOUT',
        destinationLast4: own?.last4 ?? null,
        destinationBank: own?.nickname ?? null,
        pendingPayments: 1,
        pendingMinor: 12_500,
        currency,
        arrearsMinor: 4_900,
        arrearsCurrency: currency,
        negativeMinor: 0,
        heldMinor,
        linkRequired: !own,
        deadline: at(60),
      },
      noticeSentAt: this.now(),
    });
  };

  /** G-638: the staff decisions on this company's payments, newest first. */
  staffDecisions = async () => {
    this.require(Permission.PAYMENT_VIEW);
    const items = this.paymentsState
      .flatMap((p) =>
        (p.decisions ?? [])
          .filter((d) => d.actorKind === 'BRAND_STAFF')
          .map((d) => ({
            paymentId: p.id,
            decision: d.decision,
            at: d.at,
            by: d.by ?? activeBrand().names.product,
            criteriaMet: d.criteriaMet ?? null,
            reason: d.decision === 'REJECTED' ? (p.declineReason ?? null) : null,
          })),
      )
      .sort((x, y) => y.at.localeCompare(x.at));
    return this.log('staffDecisions', items);
  };

  /** OG-055: a sample Get paid in a build with acceptance on (the shell shows it only then). */
  readonly acceptance = ACCEPTANCE_ENABLED
    ? new DemoAcceptance(
        (purpose) => this.stepUp(purpose),
        () => this.now(),
      )
    : undefined;

  /** OG-054: currencies, corridors, currency accounts, international recipients, quotes and movements. */
  readonly fx = new DemoFx({
    accounts: () => this.accountsState,
    setAccounts: (a) => {
      this.accountsState = a;
    },
    companyName: () =>
      this.me_.memberships.find((m) => m.companyId === this.me_.companyId)?.companyName ?? '',
    stepUp: (purpose, detail) => this.stepUp(purpose, detail as StepUpDetail),
    require: (p) => this.require(p),
    now: () => this.now(),
    next: (p) => this.next(p),
    enforcePlan: (allowance) => this.plans.enforce(allowance),
  });

  /**
   * OG-087: spend management as ongem-core's demo seed leaves Northwind Labs LLC (US only); another company of the
   * person reads spend as off. `?state=spend_review` adds items waiting for a decision.
   */
  readonly spend = new DemoSpend({
    log: (name, v) => this.log(name, v),
    stepUp: (purpose, detail) => this.stepUp(purpose, detail as StepUpDetail),
    role: () => this.role,
    personId: () => this.me_.personId,
    personName: () => [this.me_.legalFirstName, this.me_.legalLastName].filter(Boolean).join(' ') || null,
    now: () => this.now(),
    active: () => !IS_AE && (this.me_.companyId ?? null) === 'cmp_demo_northwind',
    review: () => this.opts.scenario === 'spend_review',
    enforcePlan: (allowance) => this.plans.enforce(allowance),
  });

  /**
   * OG-022 T33: the UAE bank's capabilities for the AE company (record, second bank, term deposits, bill payments, card
   * activation, limits and cancellation). `?state=second_bank_wait`: the link has not reached the other region yet.
   */
  readonly uae = new DemoUae({
    log: (name, v) => this.log(name, v),
    stepUp: (purpose, detail) => this.stepUp(purpose, detail),
    now: () => this.now(),
    accounts: () => this.accountsState,
    cards: () => this.cardsState,
    setCards: (c) => {
      this.cardsState = c;
    },
    companyId: () => this.me_.companyId ?? '',
    applicationState: () => this.applicationState.state,
    active: () => IS_AE,
    linkWaits: () => this.opts.scenario === 'second_bank_wait',
  });

  /**
   * OG-106: the company's plan, add-ons and invoices (Ultra with one add-on). `?state=plan_limits` holds Pro with every
   * allowance used up, `?state=plan_grace` a renewal that could not be collected.
   */
  get plans(): DemoPlans {
    return (this.plansState ??= this.newPlans());
  }
  private plansState?: DemoPlans;
  private newPlans = () =>
    new DemoPlans({
      log: (name, v) => this.log(name, v),
      now: () => this.now(),
      role: () => this.role,
      currency: () => REGION_CONFIG.currency,
      used: () => ({
        team_members:
          this.me_.memberships.length + this.invitesState.filter((i) => i.state === 'PENDING').length,
        cards: this.cardsState.filter((c) => !['CANCELLED', 'REJECTED'].includes(c.state.toUpperCase()))
          .length,
        accounts: this.accountsState.filter((a) => a.status.toUpperCase() !== 'CLOSED').length,
        payments_per_month: this.paymentsState.filter(
          (p) =>
            (p.createdAt ?? '').slice(0, 7) === this.now().slice(0, 7) &&
            !['REFUSED', 'REJECTED', 'CANCELLED'].includes(p.state),
        ).length,
      }),
      accountLast4: () => this.accountsState[0]?.last4 ?? null,
      scenario: () =>
        this.opts.scenario === 'plan_limits' ||
        this.opts.scenario === 'plan_grace' ||
        this.opts.scenario === 'plan_fees'
          ? this.opts.scenario
          : null,
    });

  /** The table of currencies is answered quietly: it is read by the shell, not by a screen the tests count calls of. */
  currencies = async () => structuredClone(this.fx.currencies());
  corridors = async () => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log('corridors', this.fx.corridors());
  };
  corridor = async (id: string) => this.log('corridor', this.fx.corridor(id));
  currencyAccountOptions = async () => this.log('currencyAccountOptions', this.fx.currencyAccountOptions());
  openCurrencyAccount = async (r: { currency: string; nickname?: string | null }) =>
    this.log('openCurrencyAccount', await this.fx.openCurrencyAccount(r));
  receivingDetails = async (id: string) => this.log('receivingDetails', this.fx.receivingDetails(id));
  internationalRecipients = async () => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log('internationalRecipients', this.fx.internationalRecipients());
  };
  internationalRecipient = async (id: string) =>
    this.log('internationalRecipient', this.fx.internationalRecipient(id));
  createInternationalRecipient = async (r: CreateInternationalRecipient) =>
    this.log('createInternationalRecipient', await this.fx.createInternationalRecipient(r));
  archiveInternationalRecipient = async (id: string) =>
    this.log('archiveInternationalRecipient', this.fx.archiveInternationalRecipient(id));
  createQuote = async (r: CreateQuote) => {
    this.require(Permission.PAYMENT_CREATE);
    return this.log('createQuote', this.fx.createQuote(r));
  };
  acceptQuote = async (id: string) => this.log('acceptQuote', await this.fx.acceptQuote(id));
  movements = async () => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log('movements', this.fx.movements());
  };
  movement = async (id: string) => this.log('movement', this.fx.movement(id));
  createMovement = async (r: CreateMovement) => this.log('createMovement', this.fx.createMovement(r));
  submitMovement = async (id: string) => this.log('submitMovement', await this.fx.submitMovement(id));
  approveMovement = async (id: string) => this.log('approveMovement', await this.fx.approveMovement(id));
  rejectMovement = async (id: string) => this.log('rejectMovement', this.fx.rejectMovement(id));
  cancelMovement = async (id: string) => this.log('cancelMovement', await this.fx.cancelMovement(id));
  requoteMovement = async (id: string, quoteId: string) =>
    this.log('requoteMovement', await this.fx.requoteMovement(id, quoteId));
  movementReceipt = async (id: string) => this.log('movementReceipt', this.fx.receipt(id));

  private next(prefix: string) {
    this.seq += 1;
    return `${prefix}_demo_new_${this.seq}`;
  }

  private get role() {
    const m = this.me_.memberships;
    return (m.find((x) => x.companyId === this.me_.companyId) ?? m[0])?.role ?? 'VIEWER';
  }

  private require(permission: string) {
    if (!permissionsOf(this.role).has(permission))
      throw new DemoApiError(403, 'forbidden', t('app.demo.error.forbidden'));
  }

  private async stepUp(purpose: string, detail?: StepUpDetail) {
    this.stepUps.push(purpose);
    if (!this.opts.stepUp) return;
    if (!(await this.opts.stepUp(purpose, detail))) {
      throw new DemoApiError(403, REVERIFICATION_CANCELLED, t('app.demo.error.reverification_cancelled'));
    }
  }

  /** Who a payment goes to, by name, for the step-up dialog (FA-032). */
  private payeeOf(p: Payment): string | undefined {
    if (p.recipientId) return this.recipientsState.find((r) => r.id === p.recipientId)?.name;
    if (p.toAccountId) return this.accountsState.find((a) => a.id === p.toAccountId)?.name;
    return undefined;
  }

  private notFound(what: string): never {
    throw new DemoApiError(404, `${what}_not_found`);
  }

  private log<T>(name: string, v: T): Promise<T> {
    this.calls.push(name);
    const scenario = this.opts.scenario;
    if (scenario === 'error' && name !== 'me')
      return Promise.reject(new DemoApiError(503, 'provider_unavailable', t('app.demo.error.scenario')));
    if (scenario === 'slow')
      return new Promise((resolve) => setTimeout(() => resolve(structuredClone(v)), 1500));
    return Promise.resolve(structuredClone(v));
  }

  get companyId(): string | null {
    return this.opts.companyId ?? null;
  }

  /** A fresh demo client for another company of the person: the sample data starts again, nothing is carried over. */
  forCompany(companyId: string | null): DemoOnGemApi {
    return new DemoOnGemApi({ ...this.opts, me: { ...this.me_, companyId: this.home }, companyId });
  }

  get region(): string {
    return this.opts.region ?? REGION;
  }

  /** OG-023 R12: the person in another region's demo, when the test gave one; a region marked down never answers. */
  forRegion(region: string): DemoOnGemApi | null {
    if (region === this.region) return this.forCompany(null);
    const other = this.opts.regions?.[region];
    if (!other) return null;
    if (other === 'down') {
      const down = new DemoOnGemApi({ ...this.opts, region, regions: {} });
      down.me = () => Promise.reject(new DemoApiError(0, 'network'));
      down.whereami = () => Promise.reject(new DemoApiError(0, 'network'));
      return down;
    }
    return new DemoOnGemApi({ ...this.opts, me: other, region, companyId: null, regions: {} });
  }

  /** A region that never saw the person (no membership there) answers no company and no region (ADR-0052). */
  whereami = async () => {
    const companyId = this.me_.memberships.length ? (this.me_.companyId ?? null) : null;
    return this.log('whereami', { companyId, region: companyId ? this.region : null, apiBaseUrl: null });
  };

  invites = async () => {
    this.require(Permission.MEMBER_INVITE);
    return this.log('invites', this.invitesState);
  };

  createInvite = async (_company: string, r: { email: string; role: string }) => {
    this.require(Permission.MEMBER_INVITE);
    const email = r.email.trim();
    if (!EMAIL.test(email)) throw new DemoApiError(422, 'validation_failed', t('app.team.email_error'));
    if (!invitableRoles(this.role).includes(r.role.toUpperCase())) throw new DemoApiError(403, 'forbidden');
    if (this.invitesState.some((i) => i.state === 'PENDING' && i.email.toLowerCase() === email.toLowerCase()))
      throw new DemoApiError(409, 'invite_exists');
    this.plans.enforce('team_members');
    const invite: InviteView = {
      id: this.next('inv'),
      email,
      role: r.role.toUpperCase(),
      state: 'PENDING',
      expiresAt: new Date(Date.parse(this.now()) + 7 * 86_400_000).toISOString(),
      createdAt: this.now(),
      invitedBy: this.me_.personId,
    };
    this.invitesState = [invite, ...this.invitesState];
    const token = `demo_invite_${this.seq}`;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return this.log('createInvite', { invite, token, acceptUrl: `${origin}/invite/${token}` });
  };

  revokeInvite = async (_company: string, id: string) => {
    this.require(Permission.MEMBER_INVITE);
    const i = this.invitesState.find((x) => x.id === id) ?? this.notFound('invite');
    if (i.state !== 'PENDING') throw new DemoApiError(409, 'invalid_transition');
    const revoked: InviteView = { ...i, state: 'REVOKED' };
    this.invitesState = this.invitesState.map((x) => (x.id === id ? revoked : x));
    return this.log('revokeInvite', revoked);
  };

  /** OG-108: the sample handover names the person's own company and masks their email as the API does. */
  private handover(ref: string) {
    if (!ref.startsWith(demoHandover.ref)) throw new DemoApiError(404, 'not_found');
    const companyId = this.home ?? this.me_.memberships[0]?.companyId ?? '';
    const companyName = this.me_.memberships.find((m) => m.companyId === companyId)?.companyName ?? '';
    const [mailbox = '', domain = ''] = (this.me_.email ?? '').split('@');
    const state: HandoverState = ref.includes('ended')
      ? 'ended'
      : ref.includes('claimed')
        ? 'claimed'
        : 'open';
    return { companyId, companyName, emailHint: `${mailbox.slice(0, 1)}\u2022\u2022\u2022@${domain}`, state };
  }

  publicHandover = async (ref: string) => {
    const { companyName, emailHint, state } = this.handover(ref);
    return this.log('publicHandover', {
      companyName,
      emailHint,
      state,
      partnerName: demoHandover.partnerName,
    });
  };

  openHandover = async (ref: string) => {
    const { companyId, state } = this.handover(ref);
    if (state === 'ended') throw new DemoApiError(409, 'handover_ended');
    if (ref.includes('mismatch')) throw new DemoApiError(409, 'handover_email_mismatch');
    return this.log('openHandover', {
      companyId,
      applicationId: this.applicationState.id,
      state: 'claimed',
    });
  };

  /** Any `demo_invite_` token joins the sample company once; anything else is an invitation no longer valid. */
  /** UX-A-19: `demo_invite...` is valid until accepted; `demo_invite_expired` has expired; anything else is unknown. */
  inviteStatus: OnGemApi['inviteStatus'] = async (token) => {
    const { companyId, companyName } = demoInviteCompany;
    if (!token.startsWith('demo_invite'))
      return this.log<InviteStatus>('inviteStatus', { state: 'not_found', companyName: null });
    const state =
      token === 'demo_invite_expired'
        ? 'expired'
        : this.me_.memberships.some((m) => m.companyId === companyId)
          ? 'used'
          : 'valid';
    return this.log<InviteStatus>('inviteStatus', { state, companyName });
  };

  acceptInvite = async (token: string) => {
    const { companyId, companyName } = demoInviteCompany;
    if (
      !token.startsWith('demo_invite') ||
      token === 'demo_invite_expired' ||
      this.me_.memberships.some((m) => m.companyId === companyId)
    )
      throw new DemoApiError(410, 'invite_not_valid');
    const membership = {
      id: this.next('mbr'),
      companyId,
      companyName,
      role: 'MEMBER',
      state: 'ACTIVE',
      companyState: 'ACTIVE' as const,
      unreadNotices: 0,
    };
    this.me_ = { ...this.me_, memberships: [...this.me_.memberships, membership] };
    return this.log('acceptInvite', { membershipId: membership.id, companyId, companyName, role: 'MEMBER' });
  };

  /** OG-023 4.5: the review state `invites` has one invitation waiting for the person in the sample company. */
  private myInvitesState: MyInvite[] = [];
  private waitingInvites(): MyInvite[] {
    return this.opts.scenario === 'invites'
      ? [
          {
            id: 'inv_demo_waiting',
            companyId: demoInviteCompany.companyId,
            companyName: demoInviteCompany.companyName,
            role: 'VIEWER',
            expiresAt: '2026-11-05T10:00:00Z',
            invitedByName: demoInviteCompany.invitedByName,
          },
        ]
      : [];
  }

  myInvites = async () =>
    this.log(
      'myInvites',
      this.myInvitesState.filter((i) => !this.me_.memberships.some((m) => m.companyId === i.companyId)),
    );

  acceptMyInvite = async (inviteId: string) => {
    const i = this.myInvitesState.find((x) => x.id === inviteId);
    if (!i || this.me_.memberships.some((m) => m.companyId === i.companyId))
      throw new DemoApiError(410, 'invite_not_valid');
    const membership = {
      id: this.next('mbr'),
      companyId: i.companyId,
      companyName: i.companyName,
      role: i.role,
      state: 'ACTIVE',
      companyState: 'ACTIVE' as const,
      unreadNotices: 0,
    };
    this.me_ = { ...this.me_, memberships: [...this.me_.memberships, membership] };
    this.myInvitesState = this.myInvitesState.filter((x) => x.id !== inviteId);
    return this.log('acceptMyInvite', {
      membershipId: membership.id,
      companyId: i.companyId,
      companyName: i.companyName,
      role: i.role,
    });
  };

  me = async () => this.log('me', this.me_);

  /** FA-029: this browser and one phone; revoking marks the device, as ongem-core does (revoking twice is accepted). */
  private devicesState: DeviceView[] = demoDevices();
  /** Web A-23: as ongem-core filters and pages them; DEFAULT keeps devices signed out within the last 30 days. */
  devices: OnGemApi['devices'] = async ({ state = 'DEFAULT', offset = 0, limit = 50 } = {}) => {
    const cutoff = Date.parse(this.now()) - DEVICE_SIGNED_OUT_SHOWN_MS;
    const matched = this.devicesState
      .filter((d) =>
        state === 'ALL'
          ? true
          : state === 'ACTIVE'
            ? !d.revokedAt
            : state === 'SIGNED_OUT'
              ? !!d.revokedAt
              : !d.revokedAt || Date.parse(d.revokedAt) >= cutoff,
      )
      .sort((a, b) => (b.lastSeenAt ?? b.createdAt).localeCompare(a.lastSeenAt ?? a.createdAt));
    return this.log('devices', { items: matched.slice(offset, offset + limit), total: matched.length });
  };
  private consent: SignUpConsent | null = null;
  signUpConsent: OnGemApi['signUpConsent'] = async () =>
    this.log<SignUpConsent | null>('signUpConsent', this.consent);
  recordSignUpConsent: OnGemApi['recordSignUpConsent'] = async (c) => {
    this.consent = { ...c, acceptedAt: this.now() };
    return this.log('recordSignUpConsent', this.consent);
  };
  revokeDevice = async (id: string) => {
    const d = this.devicesState.find((x) => x.id === id) ?? this.notFound('device');
    if (d.current)
      throw new DemoApiError(409, 'device_current', t('app.settings.security.cannot_revoke_current'));
    this.devicesState = this.devicesState.map((x) =>
      x.id === id ? { ...x, revokedAt: x.revokedAt ?? this.now() } : x,
    );
    this.calls.push('revokeDevice');
  };
  securitySummary = async () => this.log('securitySummary', demoSecurity());
  accounts = async () => this.log('accounts', this.accountsState);
  accountsTotal = async () => {
    const amount = this.opts.scenario === 'currencies_total' ? demoIndicativeTotal(this.accountsState) : null;
    return this.log('accountsTotal', { indicative: amount ? { amount, asOf: this.now() } : null });
  };

  account = async (id: string) =>
    this.log('account', this.accountsState.find((a) => a.id === id) ?? this.notFound('account'));

  transactions = async (accountId: string, limit: number) => {
    await this.account(accountId);
    const today = this.paymentsState
      .filter((p) => p.createdAt === this.now() && p.state !== 'DRAFT')
      .flatMap((p) => [
        ...(p.fromAccountId === accountId
          ? [
              {
                id: `txn_${p.id}`,
                stage: 'PENDING',
                direction: 'DEBIT',
                amount: p.amount,
                rail: p.rail,
                origin: 'ONGEM',
                effectiveDate: '2026-10-29',
              },
            ]
          : []),
        ...(p.toAccountId === accountId
          ? [
              {
                id: `txn_${p.id}_in`,
                stage: 'POSTED',
                direction: 'CREDIT',
                amount: p.amount,
                rail: p.rail,
                origin: 'ONGEM',
                effectiveDate: '2026-10-29',
              },
            ]
          : []),
      ]);
    return this.log(
      'transactions',
      [...today, ...this.fx.transactions(accountId), ...(demoTransactions[accountId] ?? [])].slice(
        0,
        Math.min(100, Math.max(1, limit)),
      ),
    );
  };

  statements = async (accountId: string) => {
    await this.account(accountId);
    return this.log('statements', demoStatements);
  };

  statement = async (accountId: string, period: string) => {
    await this.account(accountId);
    if (!demoStatements.some((s) => s.period === period)) this.notFound('statement');
    return this.log('statement', demoStatement(accountId, period));
  };

  requestExport = async (accountId: string, r: ExportRequest) => {
    this.require(Permission.EXPORT_CREATE);
    await this.account(accountId);
    // The real date, not the demo's clock: the default period is last month as the founder's calendar has it.
    const today = new Date().toISOString().slice(0, 10);
    const from = r.month ? `${r.month}-01` : (r.from ?? '');
    const to = r.month ? demoMonthEnd(r.month) : (r.to ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from || to > today)
      throw new DemoApiError(422, 'period_invalid', t('app.exports.error.period_invalid'));
    if (!['CSV', 'QUICKBOOKS', 'XERO'].includes(r.format))
      throw new DemoApiError(422, 'format_unavailable', t('app.exports.error.format_unavailable'));
    if (
      this.exportsState.some(
        (e) => e.accountId === accountId && (e.state === 'QUEUED' || e.state === 'RUNNING'),
      )
    )
      throw new DemoApiError(429, 'rate_limited', t('app.errors.rate_limited'));
    const run: ExportRun = {
      id: this.next('exp'),
      accountId,
      state: 'QUEUED',
      from,
      to,
      format: r.format,
      reason: null,
      cutoffAt: null,
      lineCount: null,
      sha256: null,
      fileName: null,
      reexportOf: null,
      requestedAt: this.now(),
      finishedAt: null,
      link: null,
    };
    this.exportsState.unshift(run);
    return this.log('requestExport', run);
  };

  exports = async (accountId: string) => {
    this.require(Permission.EXPORT_CREATE);
    await this.account(accountId);
    return this.log(
      'exports',
      this.exportsState.filter((e) => e.accountId === accountId).map((e) => ({ ...e, link: null })),
    );
  };

  exportRun = async (accountId: string, runId: string) => {
    this.require(Permission.EXPORT_CREATE);
    const run =
      this.exportsState.find((e) => e.id === runId && e.accountId === accountId) ?? this.notFound('export');
    if (run.state === 'QUEUED') {
      run.state = 'RUNNING';
      run.cutoffAt = this.now();
    } else if (run.state === 'RUNNING') {
      run.finishedAt = this.now();
      if (this.refuseExportOf === run.from.slice(0, 7)) {
        run.state = 'REFUSED';
        run.reason = 'statement_mismatch';
      } else {
        run.state = 'DONE';
        run.lineCount = (demoTransactions[accountId] ?? []).length;
        run.sha256 = '0'.repeat(64);
        run.fileName = `${activeBrand().id}-activity-${run.from}-${run.to}${run.format === 'CSV' ? '' : `-${run.format.toLowerCase()}`}.csv`;
      }
    }
    return this.log('exportRun', run.state === 'DONE' ? { ...run, link: this.demoLink(run) } : run);
  };

  exportLink = async (accountId: string, runId: string) => {
    const run = await this.exportRun(accountId, runId);
    if (run.state !== 'DONE') throw new DemoApiError(409, 'export_not_ready');
    return this.log('exportLink', this.demoLink(run));
  };

  /** Demo files never leave the browser: the link is the sample file itself. */
  private demoLink(run: ExportRun) {
    // OG-054: the lines block ends with the FX columns, empty on lines without a conversion.
    const fxColumns = ['fx_pair', 'fx_rate', 'fx_provider_fee_minor', 'fx_margin_minor', 'fx_quote_id'];
    const lines = this.fx
      .transactions(run.accountId)
      .map((x) =>
        [
          x.effectiveDate ?? '',
          x.direction,
          x.amount.amountMinor,
          x.amount.currency,
          x.fx?.pair ?? '',
          x.fx?.rate ?? '',
          x.fx?.providerFee?.amountMinor ?? '',
          x.fx?.margin?.amountMinor ?? '',
          x.fx?.quoteId ?? '',
        ].join(','),
      );
    const csv = [
      [run.from, run.to].join(','),
      ['date', 'direction', 'amount_minor', 'currency', ...fxColumns].join(','),
      ...lines,
    ].join('\n');
    return { url: `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`, expiresAt: this.now() };
  }

  recipients = async () =>
    this.log(
      'recipients',
      this.recipientsState.filter((r) => r.status === 'ACTIVE'),
    );

  createRecipient = async (r: CreateRecipient) => {
    this.require(Permission.RECIPIENT_MANAGE);
    if (IS_AE && !uaeIbanValid(r.iban ?? ''))
      throw new DemoApiError(422, 'iban_invalid', t('app.demo.error.iban_format'));
    if (IS_AE && !r.address?.line1?.trim())
      throw new DemoApiError(422, 'validation_failed', t('app.recipients.error_address_required'));
    await this.stepUp('recipient', { action: 'recipient', payee: r.name.trim() });
    const created = {
      id: this.next('rcp'),
      kind: r.kind,
      name: r.name.trim(),
      accountLast4: (IS_AE ? normaliseIban(r.iban ?? '') : (r.accountNumber ?? '')).slice(-4),
      routingNumber: r.routingNumber ?? null,
      accountType: r.accountType,
      screening: 'PENDING',
      status: 'ACTIVE',
      createdAt: this.now(),
      ...(IS_AE ? { address: r.address ?? null } : {}),
    };
    this.recipientsState = [...this.recipientsState, created];
    return this.log('createRecipient', created);
  };

  /** As ongem-core: a reason is required, a blank IBAN keeps the current account, AE needs an address line. */
  updateRecipient = async (id: string, r: CreateRecipient) => {
    this.require(Permission.RECIPIENT_MANAGE);
    const now = this.recipientsState.find((x) => x.id === id) ?? this.notFound('recipient');
    if (!r.reason?.trim()) throw new DemoApiError(422, 'validation_failed', t('app.recipients.error_reason'));
    if (IS_AE && !r.address?.line1?.trim())
      throw new DemoApiError(422, 'validation_failed', t('app.recipients.error_address_required'));
    await this.stepUp('recipient', { action: 'recipient', payee: r.name.trim() });
    const iban = IS_AE && r.iban ? normaliseIban(r.iban) : '';
    const changed = {
      ...now,
      name: r.name.trim(),
      accountLast4: iban ? iban.slice(-4) : now.accountLast4,
      ...(IS_AE ? { address: r.address ?? null } : {}),
    };
    this.recipientsState = this.recipientsState.map((x) => (x.id === id ? changed : x));
    return this.log('updateRecipient', changed);
  };

  archiveRecipient = async (id: string) => {
    this.require(Permission.RECIPIENT_MANAGE);
    const r = this.recipientsState.find((x) => x.id === id) ?? this.notFound('recipient');
    const archived = { ...r, status: 'ARCHIVED' };
    this.recipientsState = this.recipientsState.map((x) => (x.id === id ? archived : x));
    return this.log('archiveRecipient', archived);
  };

  payments = async (cursor?: string | null, limit = 20) => {
    const all = [...this.paymentsState].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    const start = cursor ? Number(cursor) : 0;
    const next = start + limit < all.length ? String(start + limit) : null;
    return this.log('payments', { items: all.slice(start, start + limit), next });
  };

  payment = async (id: string) =>
    this.log('payment', this.paymentsState.find((p) => p.id === id) ?? this.notFound('payment'));

  createPayment = async (r: CreatePayment) => {
    this.require(Permission.PAYMENT_CREATE);
    await this.account(r.fromAccountId);
    if (r.amountMinor <= 0) throw new DemoApiError(422, 'validation_failed', t('app.demo.error.amount_zero'));
    if (r.recipientId && !this.recipientsState.some((x) => x.id === r.recipientId))
      this.notFound('recipient');
    const toCompanyId = this.destination(r);
    this.plans.enforce('payments_per_month');
    const p: Payment = {
      id: this.next('pay'),
      state: 'DRAFT',
      rail: r.rail,
      achTiming: r.achTiming,
      amount: money(r.amountMinor),
      fromAccountId: r.fromAccountId,
      recipientId: r.recipientId,
      toAccountId: r.toAccountId,
      toCompanyId,
      reference: r.reference,
      createdAt: this.now(),
      timeline: [{ from: null, to: 'DRAFT', at: this.now() }],
    };
    this.paymentsState = [p, ...this.paymentsState];
    return this.log('createPayment', p);
  };

  /**
   * OG-023 R11: an INTERNAL transfer to an account of another of the person's companies (its id carries the company, or
   * none for their default company); null for one of this company's own accounts. 409 destination_not_allowed for a
   * company the person is not an active member of.
   */
  private destination(r: CreatePayment): string | null {
    if (!r.toAccountId || this.accountsState.some((a) => a.id === r.toAccountId)) return null;
    if (r.rail !== 'INTERNAL') this.notFound('account');
    const company = COMPANY_SUFFIX.exec(r.toAccountId)?.[1] ?? this.home;
    const here = this.me_.companyId;
    const member = this.me_.memberships.some(
      (m) => m.companyId === company && m.companyId !== here && m.state === 'ACTIVE',
    );
    if (!member) throw new DemoApiError(409, 'destination_not_allowed');
    return company;
  }

  sendPayment = async (id: string) => {
    this.require(Permission.PAYMENT_CREATE);
    const p = this.paymentsState.find((x) => x.id === id) ?? this.notFound('payment');
    await this.stepUp('payment', { action: 'payment_send', amount: p.amount, payee: this.payeeOf(p) });
    const from = this.accountsState.find((a) => a.id === p.fromAccountId);
    if ((from?.balance?.available.amountMinor ?? 0) < p.amount.amountMinor) {
      throw new DemoApiError(409, 'insufficient_funds', t('app.demo.error.insufficient_funds'));
    }
    const internal = Boolean(p.toAccountId);
    const state = internal ? 'SETTLED' : 'SUBMITTED';
    const sent: Payment = {
      ...p,
      state,
      providerReference: internal ? null : `ach_${p.id.slice(-6)}`,
      timeline: [
        ...p.timeline,
        { from: 'DRAFT', to: 'PRECHECKED', at: this.now() },
        { from: 'PRECHECKED', to: state, at: this.now() },
      ],
    };
    this.paymentsState = this.paymentsState.map((x) => (x.id === id ? sent : x));
    this.accountsState = this.accountsState.map((a) => {
      const delta =
        a.id === p.fromAccountId ? -p.amount.amountMinor : a.id === p.toAccountId ? p.amount.amountMinor : 0;
      if (!delta || !a.balance) return a;
      const posted = internal ? a.balance.posted.amountMinor + delta : a.balance.posted.amountMinor;
      return {
        ...a,
        balance: {
          ...a.balance,
          posted: money(posted),
          available: money(a.balance.available.amountMinor + delta),
        },
      };
    });
    return this.log('sendPayment', sent);
  };

  /** A second person approves; demo mode is one person, so the maker check is the API's own (self_approval_forbidden). */
  approvePayment = async (id: string) => {
    this.require(Permission.PAYMENT_APPROVE);
    const p = this.paymentsState.find((x) => x.id === id) ?? this.notFound('payment');
    if (p.state !== 'PENDING_APPROVAL')
      throw new DemoApiError(409, 'payment_not_pending_approval', t('app.demo.error.not_pending_approval'));
    await this.stepUp('payment', { action: 'payment_approve', amount: p.amount, payee: this.payeeOf(p) });
    const sent: Payment = {
      ...p,
      state: 'SUBMITTED',
      approvalBy: null,
      providerReference: `ach_${p.id.slice(-6)}`,
      timeline: [
        ...p.timeline,
        { from: 'PENDING_APPROVAL', to: 'PRECHECKED', at: this.now() },
        { from: 'PRECHECKED', to: 'SUBMITTED', at: this.now() },
      ],
    };
    this.paymentsState = this.paymentsState.map((x) => (x.id === id ? sent : x));
    return this.log('approvePayment', sent);
  };

  /** FA-037: the reason is checked as ongem-core checks it (one line, 280 characters at most) and kept for the requester. */
  rejectPayment = async (id: string, reason?: string) => {
    this.require(Permission.PAYMENT_APPROVE);
    const why = reason?.trim() || null;
    if (why && (why.length > 280 || [...why].some((c) => c < ' ' || c === '\u007f')))
      throw new DemoApiError(422, 'validation_failed', t('app.payments.decline_reason.too_long'));
    const p = this.paymentsState.find((x) => x.id === id) ?? this.notFound('payment');
    if (p.state !== 'PENDING_APPROVAL')
      throw new DemoApiError(409, 'payment_not_pending_approval', t('app.demo.error.not_pending_approval'));
    const rejected: Payment = {
      ...p,
      state: 'REJECTED',
      approvalBy: null,
      declinedBy: [this.me_.legalFirstName, this.me_.legalLastName].filter(Boolean).join(' ') || null,
      declineReason: why,
      timeline: [...p.timeline, { from: 'PENDING_APPROVAL', to: 'REJECTED', at: this.now() }],
    };
    this.paymentsState = this.paymentsState.map((x) => (x.id === id ? rejected : x));
    return this.log('rejectPayment', rejected);
  };

  /** FA-034: a one-page sample PDF for a payment that has left; before that, receipt_unavailable as ongem-core answers. */
  paymentReceipt = async (id: string) => {
    this.require(Permission.PAYMENT_VIEW);
    const p = this.paymentsState.find((x) => x.id === id) ?? this.notFound('payment');
    if (!['PRECHECKED', 'SUBMITTED', 'SENT', 'BANK_REVIEW', 'SETTLED', 'RETURNED'].includes(p.state))
      throw new DemoApiError(409, 'receipt_unavailable', t('app.payments.receipt.error'));
    this.calls.push('paymentReceipt');
    return new Blob([samplePdf(`${formatMinor(p.amount)} ${p.id}`)], { type: 'application/pdf' });
  };

  fundingSources = async () => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log(
      'fundingSources',
      this.fundingState.filter((f) => f.state !== 'REMOVED'),
    );
  };

  /** Demo: the bank verifies a typed-in account the next time it is read. */
  fundingSource = async (id: string) => {
    this.require(Permission.PAYMENT_VIEW);
    const f = this.fundingState.find((x) => x.id === id) ?? this.notFound('funding_source');
    const read = f.state === 'UNVERIFIED' ? { ...f, state: 'VERIFIED', verifiedAt: this.now() } : f;
    this.fundingState = this.fundingState.map((x) => (x.id === id ? read : x));
    return this.log('fundingSource', read);
  };

  linkFundingSource = async (r: LinkFundingSource) => {
    this.require(Permission.RECIPIENT_MANAGE);
    await this.account(r.accountId);
    const number = IS_AE ? normaliseIban(r.iban ?? '') : (r.accountNumber ?? '').replace(/\D/g, '');
    if (IS_AE && (!uaeIbanValid(number) || !r.ownerName.trim()))
      throw new DemoApiError(422, 'iban_invalid', t('app.demo.error.iban_and_name'));
    if (
      !IS_AE &&
      (!/^\d{9}$/.test(r.routingNumber ?? '') ||
        number.length < 4 ||
        number.length > 17 ||
        !r.ownerName.trim())
    )
      throw new DemoApiError(422, 'validation_failed', t('app.demo.error.routing_account_name'));
    await this.stepUp('funding_source', { action: 'funding_link', last4: number.slice(-4) });
    const f: FundingSource = {
      id: this.next('fsrc'),
      accountId: r.accountId,
      method: 'MANUAL',
      aggregator: null,
      nickname: r.nickname?.trim() || null,
      last4: number.slice(-4),
      routingNumber: r.routingNumber ?? null,
      accountType: r.accountType,
      state: 'UNVERIFIED',
      createdAt: this.now(),
      verifiedAt: null,
    };
    this.fundingState = [f, ...this.fundingState];
    return this.log('linkFundingSource', f);
  };

  removeFundingSource = async (id: string) => {
    this.require(Permission.RECIPIENT_MANAGE);
    const f = this.fundingState.find((x) => x.id === id) ?? this.notFound('funding_source');
    const verified = this.fundingState.filter((x) => x.state === 'VERIFIED');
    if ((await this.fundingRequirement()).required && f.state === 'VERIFIED' && verified.length === 1)
      throw new DemoApiError(409, 'last_verified_account_required');
    await this.stepUp('funding_source', { action: 'funding_remove', last4: f.last4 ?? undefined });
    const removed = { ...f, state: 'REMOVED' };
    this.fundingState = this.fundingState.map((x) => (x.id === id ? removed : x));
    return this.log('removeFundingSource', removed);
  };

  /** Like ongem-core: approval is required by default, so a top-up waits in PENDING_APPROVAL. */
  createTopUp = async (r: CreateTopUp) => {
    this.require(Permission.PAYMENT_CREATE);
    const f = this.fundingState.find((x) => x.id === r.fundingSourceId && x.state !== 'REMOVED');
    if (!f) this.notFound('funding_source');
    await this.account(r.toAccountId);
    if (r.amountMinor <= 0)
      throw new DemoApiError(422, 'validation_failed', t('app.demo.error.amount_positive'));
    if (f.state !== 'VERIFIED') throw new DemoApiError(409, 'funding_source_not_verified');
    if (r.amountMinor > REGION_CONFIG.topUpLimit) throw new DemoApiError(409, 'limit_exceeded');
    await this.stepUp('payment', {
      action: 'topup',
      amount: money(r.amountMinor),
      last4: f.last4 ?? undefined,
    });
    const p: Payment = {
      id: this.next('pay'),
      state: 'PENDING_APPROVAL',
      rail: REGION_CONFIG.scheduleRail,
      achTiming: IS_AE ? null : 'STANDARD',
      amount: money(r.amountMinor),
      fromAccountId: r.toAccountId,
      recipientId: null,
      toAccountId: null,
      fundingSourceId: f.id,
      approvalBy: this.approvalBy,
      reference: r.reference ?? null,
      createdAt: this.now(),
      timeline: [
        { from: null, to: 'DRAFT', at: this.now() },
        { from: 'DRAFT', to: 'PENDING_APPROVAL', at: this.now() },
      ],
    };
    this.paymentsState = [p, ...this.paymentsState];
    return this.log('createTopUp', p);
  };

  /** The date of occurrence [k], or null once the schedule has ended (count reached, or on or after endDate). */
  private runDate(s: PaymentSchedule, k: number): string | null {
    if (s.count != null && k >= s.count) return null;
    const d = nthRun(s.startDate, s.frequency, s.interval, k);
    return s.endDate && d >= s.endDate ? null : d;
  }

  private moveSchedule(id: string, to: string, change: (s: PaymentSchedule) => PaymentSchedule = (s) => s) {
    const s = this.schedulesState.find((x) => x.id === id) ?? this.notFound('schedule');
    const moves: Record<string, string[]> = {
      ACTIVE: ['PAUSED', 'CANCELLED'],
      PAUSED: ['ACTIVE', 'CANCELLED'],
    };
    if (!(moves[s.state] ?? []).includes(to))
      throw new DemoApiError(
        409,
        'invalid_transition',
        t('app.demo.error.schedule_state', { state: s.state.toLowerCase() }),
      );
    const moved = change({ ...s, state: to });
    this.schedulesState = this.schedulesState.map((x) => (x.id === id ? moved : x));
    return moved;
  }

  schedules = async () => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log(
      'schedules',
      this.schedulesState.map((s) => ({ ...s, runs: [] })),
    );
  };

  schedule = async (id: string) => {
    this.require(Permission.PAYMENT_VIEW);
    return this.log('schedule', this.schedulesState.find((s) => s.id === id) ?? this.notFound('schedule'));
  };

  createSchedule = async (r: CreateSchedule) => {
    this.require(Permission.PAYMENT_CREATE);
    await this.account(r.fromAccountId);
    if (r.rail !== REGION_CONFIG.scheduleRail) throw new DemoApiError(422, 'capability_unavailable');
    const recipient = this.recipientsState.find((x) => x.id === r.recipientId) ?? this.notFound('recipient');
    if (recipient.screening === 'BLOCKED') throw new DemoApiError(409, 'recipient_blocked');
    const today = this.now().slice(0, 10);
    if (
      r.amountMinor <= 0 ||
      r.interval < 1 ||
      r.startDate < today ||
      (r.endDate && r.endDate <= r.startDate)
    )
      throw new DemoApiError(422, 'validation_failed', t('app.demo.error.schedule_fields'));
    await this.stepUp('payment', { action: 'schedule', amount: money(r.amountMinor), payee: recipient.name });
    const s: PaymentSchedule = {
      id: this.next('psch'),
      fromAccountId: r.fromAccountId,
      recipientId: r.recipientId,
      rail: REGION_CONFIG.scheduleRail,
      amount: money(r.amountMinor),
      reference: r.reference ?? null,
      frequency: r.frequency,
      interval: r.interval,
      startDate: r.startDate,
      endDate: r.endDate ?? null,
      count: r.count ?? null,
      state: 'ACTIVE',
      nextRunOn: r.startDate,
      runsMade: 0,
      createdAt: this.now(),
      runs: [],
    };
    this.occurrence.set(s.id, 0);
    this.schedulesState = [s, ...this.schedulesState];
    return this.log('createSchedule', s);
  };

  pauseSchedule = async (id: string) => {
    this.require(Permission.PAYMENT_CREATE);
    return this.log('pauseSchedule', this.moveSchedule(id, 'PAUSED'));
  };

  /** Active again from today: dates that passed while paused are not made. */
  resumeSchedule = async (id: string) => {
    this.require(Permission.PAYMENT_CREATE);
    const sch = this.schedulesState.find((x) => x.id === id);
    await this.stepUp('payment', {
      action: 'schedule_resume',
      amount: sch?.amount,
      payee: this.recipientsState.find((x) => x.id === sch?.recipientId)?.name,
    });
    const today = this.now().slice(0, 10);
    return this.log(
      'resumeSchedule',
      this.moveSchedule(id, 'ACTIVE', (s) => {
        let k = this.occurrence.get(id) ?? 0;
        let d = this.runDate(s, k);
        while (d && d < today) d = this.runDate(s, ++k);
        this.occurrence.set(id, k);
        return d ? { ...s, nextRunOn: d } : { ...s, state: 'COMPLETED', nextRunOn: null };
      }),
    );
  };

  cancelSchedule = async (id: string) => {
    this.require(Permission.PAYMENT_CREATE);
    return this.log(
      'cancelSchedule',
      this.moveSchedule(id, 'CANCELLED', (s) => ({ ...s, nextRunOn: null })),
    );
  };

  cards = async () => {
    this.require(Permission.CARD_MANAGE);
    return this.log('cards', { items: this.cardsState, next: null });
  };

  card = async (id: string) => {
    this.require(Permission.CARD_MANAGE);
    return this.log('card', this.cardsState.find((c) => c.id === id) ?? this.notFound('card'));
  };

  cardCandidates = async (): Promise<CardCandidate[]> => {
    this.require(Permission.CARD_ISSUE);
    const me = await this.me();
    return this.log('cardCandidates', [
      { ownerId: 'own_demo_me', name: `${me.legalFirstName ?? ''} ${me.legalLastName ?? ''}`.trim() },
    ]);
  };

  issueCard = async (r: IssueCard) => {
    this.require(Permission.CARD_ISSUE);
    const owner =
      (await this.cardCandidates()).find((o) => o.ownerId === r.ownerId) ?? this.notFound('owner');
    await this.account(r.fundingAccountId);
    await this.stepUp('card', { action: 'card_issue' });
    const card: Card = {
      id: this.next('crd'),
      holderName: owner.name,
      fundingAccountId: r.fundingAccountId,
      form: 'VIRTUAL',
      last4: String(1000 + this.cardsState.length * 37).slice(-4),
      state: 'ACTIVE',
      createdAt: this.now(),
    };
    this.cardsState = [...this.cardsState, card];
    return this.log('issueCard', card);
  };

  setCardFrozen = async (id: string, frozen: boolean) => {
    this.require(Permission.CARD_MANAGE);
    const c = this.cardsState.find((x) => x.id === id) ?? this.notFound('card');
    if (frozen && c.state !== 'ACTIVE')
      throw new DemoApiError(409, 'card_not_active', t('app.demo.error.card_not_active'));
    if (!frozen && c.state !== 'FROZEN')
      throw new DemoApiError(409, 'card_not_frozen', t('app.demo.error.card_not_frozen'));
    await this.stepUp('card', {
      action: frozen ? 'card_freeze' : 'card_unfreeze',
      last4: c.last4 ?? undefined,
    });
    const changed = { ...c, state: frozen ? 'FROZEN' : 'ACTIVE', updatedAt: this.now() };
    this.cardsState = this.cardsState.map((x) => (x.id === id ? changed : x));
    return this.log('setCardFrozen', changed);
  };

  /** The simulator's widget: no bank script, so the screen draws sample data (never a real card number). */
  cardWidget = async (id: string, kind: CardWidgetKind): Promise<CardWidgetSession> => {
    this.require(Permission.CARD_MANAGE);
    const c = this.cardsState.find((x) => x.id === id) ?? this.notFound('card');
    const ok = kind === 'ACTIVATE' ? c.state === 'PENDING' : c.state === 'ACTIVE' || c.state === 'FROZEN';
    if (!ok) throw new DemoApiError(409, 'card_not_active', t('app.demo.error.card_details_unavailable'));
    // OG-022 T23: the UAE bank's card processor shows details and the PIN in the app only; the web gets last four.
    if (IS_AE && kind !== 'ACTIVATE') throw new DemoApiError(409, 'card_details_app_only');
    const until = this.opts.credentialWaitUntil;
    if (until && (kind === 'REVEAL' || kind === 'GET_PIN'))
      throw new DemoApiError(409, 'credential_change_wait', undefined, undefined, until);
    await this.stepUp('card_details', { action: 'card_details', last4: c.last4 ?? undefined });
    return this.log('cardWidget', {
      cardId: id,
      kind,
      token: `demo-widget-${id}`,
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      environment: 'simulator',
      scriptUrl: null,
      element: null,
      last4: c.last4,
    });
  };

  private static progress = ['SUBMITTED', 'VERIFYING', 'MORE_INFO', 'IN_REVIEW', 'APPROVED', 'ACTIVE'];

  /** Each read after submit moves the demo application one step toward the bank's decision. */
  private advance(): Application {
    const i = DemoOnGemApi.progress.indexOf(this.applicationState.state);
    if (i >= 0 && i < DemoOnGemApi.progress.length - 1) {
      this.applicationState = { ...this.applicationState, state: DemoOnGemApi.progress[i + 1]! };
    }
    return this.applicationState;
  }

  applications = async () => this.log('applications', [this.advance()]);

  ownerThreshold = async () => this.log('ownerThreshold', structuredClone(DEMO_OWNER_THRESHOLD));

  /** OG-070: the rules the demo enforces, ongem-core's seed unless a test sets others. */
  rules: OnboardingRules = structuredClone(DEMO_ONBOARDING_RULES);

  onboardingRules = async () => this.log('onboardingRules', structuredClone(this.rules));

  application = async (id: string) => {
    if (id !== this.applicationState.id) this.notFound('application');
    return this.log('application', this.advance());
  };

  putOwnerIdentity = async (appId: string, ownerId: string, identity: OwnerIdentity) => {
    this.require(Permission.ONBOARDING_MANAGE);
    const app = this.applicationState;
    if (app.id !== appId) this.notFound('application');
    if (!this.rules.identifiers.ownerIdTypes.includes(identity.idType))
      throw new DemoApiError(409, 'owner_id_type_not_accepted', t('app.onboarding.id_types_unavailable'));
    const kind = REGION_CONFIG.ownerIds.find((k) => k.idType === identity.idType);
    const digits =
      kind?.numeric === false ? identity.number.trim().toUpperCase() : identity.number.replace(/\D/g, '');
    if (!kind?.pattern.test(digits))
      throw new DemoApiError(422, 'validation_failed', kind?.error ?? t('app.demo.error.id_number'));
    const owner = app.owners.find((o) => o.id === ownerId) ?? this.notFound('owner');
    const updated = {
      ...owner,
      idType: identity.idType,
      idLast4: digits.slice(-4),
      idCountry: identity.country,
    };
    this.applicationState = {
      ...app,
      owners: app.owners.map((o) => (o.id === ownerId ? updated : o)),
      requirements: app.requirements.filter((r) => r !== `owner_id_missing:${ownerId}`),
    };
    return this.log('putOwnerIdentity', updated);
  };

  confirmApplication = async (id: string) => {
    const app = this.applicationState;
    if (id !== app.id) this.notFound('application');
    if (app.requirements.length)
      throw new DemoApiError(409, 'requirements_incomplete', t('app.demo.error.owner_id_missing'));
    if (app.state !== 'COLLECTING') throw new DemoApiError(409, 'invalid_state');
    const max = this.rules.ownerLimits.maxOwners;
    if (max !== null && app.owners.length > max)
      throw new DemoApiError(
        409,
        'owner_limit_exceeded',
        t('app.onboarding.owner_limit', { max: String(max), count: String(app.owners.length) }),
      );
    this.applicationState = {
      ...app,
      state: 'READY_FOR_DISCLOSURES',
      owners: app.owners.map((o) => ({ ...o, atBank: true })),
    };
    return this.log('confirmApplication', this.applicationState);
  };

  submitApplication = async (id: string) => {
    const app = this.applicationState;
    if (id !== app.id) this.notFound('application');
    if (this.disclosuresState.some((d) => !d.acknowledged))
      throw new DemoApiError(409, 'disclosure_not_accepted', t('app.demo.error.disclosures_first'));
    if (app.state !== 'READY_FOR_DISCLOSURES') throw new DemoApiError(409, 'invalid_state');
    this.applicationState = { ...app, state: 'SUBMITTED' };
    return this.log('submitApplication', this.applicationState);
  };

  applicationDocuments = async (id: string) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (id !== this.applicationState.id) this.notFound('application');
    return this.log('applicationDocuments', this.documentsState);
  };

  /** The demo keeps the file's name and size only; nothing is stored or sent anywhere. */
  uploadApplicationDocument = async (id: string, requestId: string, file: File) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (id !== this.applicationState.id) this.notFound('application');
    const request =
      this.documentsState.requests.find((r) => r.id === requestId && r.state === 'OPEN') ??
      this.notFound('request');
    const doc: ApplicationDocument = {
      id: this.next('adoc'),
      kind: request.kind,
      ownerId: request.ownerId,
      requestId,
      name: file.name,
      contentType: file.type,
      sizeBytes: file.size,
      status: 'SENT_TO_BANK',
      rejection: null,
      suppliedBy: 'FOUNDER',
      replaceable: false,
      at: this.now(),
    };
    this.documentsState = {
      requests: this.documentsState.requests.map((r) =>
        r.id === requestId ? { ...r, state: 'FULFILLED', documentId: doc.id, closedAt: doc.at } : r,
      ),
      documents: [...this.documentsState.documents, doc],
    };
    return this.log('uploadApplicationDocument', doc);
  };

  replaceApplicationDocument = async (id: string, documentId: string, file: File) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (id !== this.applicationState.id) this.notFound('application');
    const old = this.documentsState.documents.find((d) => d.id === documentId) ?? this.notFound('document');
    const doc: ApplicationDocument = {
      ...old,
      id: this.next('adoc'),
      name: file.name,
      sizeBytes: file.size,
      at: this.now(),
    };
    this.documentsState = {
      ...this.documentsState,
      documents: [
        ...this.documentsState.documents.map((d) =>
          d.id === old.id ? { ...d, status: 'REPLACED' as const } : d,
        ),
        doc,
      ],
    };
    return this.log('replaceApplicationDocument', doc);
  };

  /** The founder's own owner record; demo mode has no capture page, so `captureUrl` stays empty. */
  startIdCapture = async (id: string, document: IdDocument, sendSms: boolean) => {
    this.require(Permission.ONBOARDING_MANAGE);
    const app = this.applicationState;
    if (id !== app.id) this.notFound('application');
    if (!CAPTURE_OPEN.includes(app.state))
      throw new DemoApiError(409, 'invalid_state', t('app.demo.error.capture_closed'));
    const owner = app.owners.find((o) => o.founder) ?? this.notFound('owner');
    const at = this.now();
    const capture: IdCapture = {
      id: this.next('cap'),
      ownerId: owner.id,
      document,
      stage: 'WAITING',
      kycStatus: null,
      smsRequested: sendSms,
      createdAt: at,
      updatedAt: at,
      captureUrl: null,
    };
    this.captures = [capture, ...this.captures];
    return this.log('startIdCapture', capture);
  };

  idCaptures = async (id: string) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (id !== this.applicationState.id) this.notFound('application');
    return this.log('idCaptures', this.captures);
  };

  /** Each read moves the demo session one step: photos received, then the bank's answer. */
  idCapture = async (id: string, captureId: string) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (id !== this.applicationState.id) this.notFound('application');
    const c = this.captures.find((x) => x.id === captureId) ?? this.notFound('capture');
    const next: IdCapture =
      c.stage === 'WAITING'
        ? { ...c, stage: 'CAPTURED' }
        : c.stage === 'CAPTURED'
          ? { ...c, stage: 'VERIFIED', kycStatus: 'ACCEPTED' }
          : c;
    this.captures = this.captures.map((x) => (x.id === c.id ? next : x));
    return this.log('idCapture', next);
  };

  requiredDisclosures = async () => this.log('requiredDisclosures', this.disclosuresState);

  disclosureText = async (versionId: string) => {
    const d = this.disclosuresState.find((x) => x.versionId === versionId) ?? this.notFound('disclosure');
    return this.log('disclosureText', {
      versionId,
      type: d.type,
      version: d.version,
      title: d.title,
      text: disclosureBody(d.title),
    });
  };

  recordDisclosure = async (versionId: string, kind: string) => {
    this.require(Permission.ONBOARDING_MANAGE);
    if (!this.disclosuresState.some((d) => d.versionId === versionId)) this.notFound('disclosure');
    if (kind === 'ACKNOWLEDGED') {
      this.disclosuresState = this.disclosuresState.map((d) =>
        d.versionId === versionId ? { ...d, acknowledged: true, recorded: true } : d,
      );
    }
    return this.log('recordDisclosure', { id: this.next('dse'), versionId, kind, syncState: 'SYNCED' });
  };

  private inbox(unread = false, limit = 50) {
    const items = this.noticesState.filter((n) => !unread || !n.readAt).slice(0, limit);
    return { items, unread: this.noticesState.filter((n) => !n.readAt).length };
  }

  notifications = async (opts?: { unread?: boolean; limit?: number }) =>
    this.log('notifications', this.inbox(opts?.unread ?? false, opts?.limit ?? 50));

  readNotification = async (id: string) => {
    if (!this.noticesState.some((n) => n.id === id)) this.notFound('notice');
    this.noticesState = this.noticesState.map((n) =>
      n.id === id && !n.readAt ? { ...n, readAt: this.now() } : n,
    );
    return this.log('readNotification', this.inbox());
  };

  readAllNotifications = async () => {
    this.noticesState = this.noticesState.map((n) => (n.readAt ? n : { ...n, readAt: this.now() }));
    return this.log('readAllNotifications', this.inbox());
  };

  notificationPreferences = async () => this.log('notificationPreferences', this.preferencesState);

  locale: 'en' | 'ar' = 'en';
  setLocale = async (locale: 'en' | 'ar') => {
    this.locale = locale;
    await this.log('setLocale', locale);
  };

  private checkChanges(kinds: PreferenceChange[]) {
    const known = new Map(this.preferencesState.kinds.map((k) => [k.kind, k]));
    for (const c of kinds) {
      const k = known.get(c.kind);
      if (!k)
        throw new DemoApiError(422, 'validation_failed', t('app.demo.error.unknown_kind', { kind: c.kind }));
      if (k.mandatory && (c.email === false || c.inApp === false))
        throw new DemoApiError(422, 'mandatory_kind', t('app.demo.error.mandatory_kind'));
      if (c.sms && !this.preferencesState.smsVerified)
        throw new DemoApiError(422, 'validation_failed', t('app.demo.error.sms_verify_first'));
    }
  }

  setNotificationPreferences = async (kinds: PreferenceChange[]) => {
    this.checkChanges(kinds);
    this.preferencesState = {
      ...this.preferencesState,
      kinds: this.preferencesState.kinds.map((k) => {
        const c = kinds.find((x) => x.kind === k.kind);
        return c
          ? {
              ...k,
              inApp: c.inApp ?? k.inApp,
              email: c.email ?? k.email,
              sms: c.sms ?? k.sms,
              push: c.push ?? k.push,
              source: 'PERSON' as const,
            }
          : k;
      }),
    };
    return this.log('setNotificationPreferences', this.preferencesState);
  };

  unreadCount = async () => this.log('unreadCount', this.noticesState.filter((n) => !n.readAt).length);

  /** The company's choices: its override where there is one, else the person's own (OG-014 1.3). */
  private companyView(): NotificationPreferences {
    return {
      ...this.preferencesState,
      companyId: this.me_.companyId ?? null,
      kinds: this.preferencesState.kinds.map((k) => {
        const o = this.companyPrefs.get(k.kind);
        return o
          ? {
              ...k,
              inApp: o.inApp ?? k.inApp,
              email: o.email ?? k.email,
              sms: o.sms ?? k.sms,
              push: o.push ?? k.push,
              source: 'COMPANY' as const,
            }
          : k;
      }),
    };
  }

  companyNotificationPreferences = async () => this.log('companyNotificationPreferences', this.companyView());

  setCompanyNotificationPreferences = async (kinds: PreferenceChange[]) => {
    this.checkChanges(kinds);
    for (const c of kinds) this.companyPrefs.set(c.kind, { ...this.companyPrefs.get(c.kind), ...c });
    return this.log('setCompanyNotificationPreferences', this.companyView());
  };

  resetCompanyNotificationPreferences = async (kind?: string) => {
    if (kind) this.companyPrefs.delete(kind);
    else this.companyPrefs.clear();
    return this.log('resetCompanyNotificationPreferences', this.companyView());
  };

  exportFormats = async () =>
    this.log('exportFormats', [
      { format: 'CSV', labelKey: 'app.exports.format_csv', extension: 'csv' },
      { format: 'QUICKBOOKS', labelKey: 'app.exports.format_quickbooks', extension: 'csv' },
      { format: 'XERO', labelKey: 'app.exports.format_xero', extension: 'csv' },
    ]);

  /** OG-075: the demo's consent text, the same words as ongem-core's `notice.sms_consent.text`. */
  smsConsent = async (language: 'en' | 'ar') =>
    this.log('smsConsent', {
      key: 'notice.sms_consent.text',
      version: 1,
      language,
      hash: 'demo',
      text: t('app.demo.sms_consent_text'),
    });

  setSmsNumber = async (number: string, consent?: SmsConsentAcceptance) => {
    if (consent?.key !== 'notice.sms_consent.text')
      throw new DemoApiError(422, 'sms_consent_required', t('app.errors.sms_consent_required'));
    if (!/^\+[1-9]\d{7,14}$/.test(number.trim()))
      throw new DemoApiError(422, 'sms_number_invalid', t('app.demo.error.sms_number_format'));
    this.smsPending = true;
    this.preferencesState = {
      ...this.preferencesState,
      smsNumberLast4: number.trim().slice(-4),
      smsVerified: false,
      kinds: this.preferencesState.kinds.map((k) => ({ ...k, sms: false })),
    };
    return this.log('setSmsNumber', this.preferencesState);
  };

  verifySmsNumber = async (code: string) => {
    if (!this.smsPending || !/^\d{6}$/.test(code) || code === '000000')
      throw new DemoApiError(422, 'sms_code_invalid', t('app.demo.error.sms_code_invalid'));
    this.smsPending = false;
    this.preferencesState = { ...this.preferencesState, smsVerified: true };
    return this.log('verifySmsNumber', this.preferencesState);
  };

  tickets = async () =>
    this.log(
      'tickets',
      this.ticketsState.map((t) => t.ticket).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );

  ticket = async (id: string) =>
    this.log('ticket', this.ticketsState.find((t) => t.ticket.id === id) ?? this.notFound('ticket'));

  private update(id: string, change: (t: TicketDetail) => TicketDetail) {
    let out: TicketDetail | undefined;
    this.ticketsState = this.ticketsState.map((t) => (t.ticket.id === id ? (out = change(t)) : t));
    return out ?? this.notFound('ticket');
  }

  private get displayName() {
    return (
      [this.me_.legalFirstName, this.me_.legalLastName].filter(Boolean).join(' ') || t('app.demo.member')
    );
  }

  openTicket = async (r: OpenTicket) => {
    if (!r.subject.trim() || !r.body.trim())
      throw new DemoApiError(422, 'validation_failed', t('app.demo.error.ticket_fields'));
    const created: TicketDetail = {
      ticket: {
        id: this.next('tkt'),
        subject: r.subject.trim(),
        category: r.category,
        status: 'RECEIVED',
        openedByName: this.displayName,
        createdAt: this.now(),
        updatedAt: this.now(),
      },
      messages: [
        {
          id: this.next('msg'),
          authorKind: 'MEMBER',
          authorName: this.displayName,
          body: r.body.trim(),
          at: this.now(),
        },
      ],
      attachments: [],
    };
    this.ticketsState = [created, ...this.ticketsState];
    return this.log('openTicket', created);
  };

  supportOptions = async () => this.log('supportOptions', structuredClone(DEFAULT_SUPPORT_OPTIONS));

  replyToTicket = async (id: string, body: string) =>
    this.log(
      'replyToTicket',
      this.update(id, (t) => ({
        ...t,
        ticket: { ...t.ticket, status: 'IN_REVIEW', updatedAt: this.now() },
        messages: [
          ...t.messages,
          {
            id: this.next('msg'),
            authorKind: 'MEMBER',
            authorName: this.displayName,
            body: body.trim(),
            at: this.now(),
          },
        ],
      })),
    );

  attachToTicket = async (id: string, file: File) => {
    if (file.size > 10 * 1024 * 1024)
      throw new DemoApiError(422, 'file_too_large', t('app.demo.error.file_too_large'));
    return this.log(
      'attachToTicket',
      this.update(id, (t) => ({
        ...t,
        ticket: { ...t.ticket, updatedAt: this.now() },
        attachments: [
          ...t.attachments,
          {
            id: this.next('att'),
            name: file.name,
            contentType: file.type || 'application/octet-stream',
            size: file.size,
            at: this.now(),
          },
        ],
      })),
    );
  };

  startConversation = async (channel: string) =>
    this.log('startConversation', { id: this.next('acv'), channel, startedAt: this.now(), turns: [] });

  sendAssistantMessage = async (_id: string, text: string) => {
    this.calls.push('sendAssistantMessage');
    return this.assistant.answer(text);
  };

  /** OG-111 R10: the demo answer, told as the live stream tells it: each read, then the reply word by word. */
  streamAssistantMessage = async (id: string, text: string, onEvent: (e: AssistantStreamEvent) => void) => {
    this.calls.push('streamAssistantMessage');
    // The same answer as a plain message (a test may stand in for it), told as events.
    const turn = await this.sendAssistantMessage(id, text);
    turn.reads.forEach((r, seq) => {
      onEvent({ type: 'tool', seq, tool: r.tool, state: 'started' });
      onEvent({ type: 'tool', seq, tool: r.tool, state: 'done', ok: r.ok, errorCode: r.errorCode ?? null });
    });
    for (const word of turn.reply.match(/\S+\s*|\s+/g) ?? []) onEvent({ type: 'delta', text: word });
    return turn;
  };

  rateAssistantTurn = async (id: string, rating: 'UP' | 'DOWN') =>
    this.log('rateAssistantTurn', {
      id,
      seq: 0,
      text: '',
      reply: '',
      outcome: 'ANSWERED',
      reads: [],
      provider: 'stub',
      model: 'ongem-demo-stub',
      latencyMs: 0,
      rating,
    });

  confirmAssistantDraft = async (id: string, resultRef: string) =>
    this.log('confirmAssistantDraft', this.assistant.decide(id, 'CONFIRMED', resultRef));

  abandonAssistantDraft = async (id: string) =>
    this.log('abandonAssistantDraft', this.assistant.decide(id, 'ABANDONED'));

  startRecording = async (platform: string) => this.log('startRecording', { id: this.next('rss'), platform });

  recordEvents = async (_id: string, events: RecordedEvent[]) => {
    this.recorded.push(...events);
    return { stored: events.length };
  };
}

export const DEMO_DEFAULT_ACCOUNT = OPS;

/** The last day of [month] (YYYY-MM). */
function demoMonthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, '0')}`;
}
