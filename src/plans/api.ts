import type { OnGemApi } from '../api/client';
import { ApiError } from '../api/errors';

/**
 * OG-106 subscription plans and add-ons: the shapes and calls of the customer API (WS
 * `specs/OG-106-subscription-plans-and-add-ons/contracts/subscriptions-api.md`, section 2). Money is in minor units
 * with the answer's currency; every price and saving is computed by ongem-core and only shown here.
 */
export type Grant = 'PAID' | 'LEGACY' | 'COMPLIMENTARY';
export type SubscriptionState = 'ACTIVE' | 'GRACE';
export type LineKind = 'PLAN' | 'ADD_ON' | 'OVERAGE' | 'CREDIT';
export type ChangeKind = 'UPGRADE' | 'DOWNGRADE' | 'TERM_CHANGE' | 'CANCEL' | 'NONE';
export type InvoiceState = 'DUE' | 'COLLECTING' | 'AWAITING_BANK_DEBIT' | 'PAID' | 'VOID';
export type InvoiceKind = 'RENEWAL' | 'CHANGE' | 'ADD_ON' | 'OVERAGE' | 'REFUND';
export type AllowancePeriod = 'STANDING' | 'MONTHLY';

export interface ChargeLine {
  kind: LineKind;
  label: string;
  amountMinor: number;
}

export interface UsageView {
  allowance: string;
  title: string;
  unit: string;
  period: AllowancePeriod;
  used: number;
  /** What the plan includes; null is no limit. */
  included: number | null;
  /** What the add-ons add. */
  extra: number;
  /** `included` + `extra`; null is no limit. */
  limit: number | null;
  /** The fee for each unit over the limit in a month; null means the action is refused at the limit. */
  overageUnitMinor: number | null;
}

export interface HeldAddOn {
  id: string;
  key: string;
  name: string;
  kind: 'ALLOWANCE' | 'FEATURE';
  quantity: number;
  monthlyPriceMinor: number;
  state: 'ACTIVE' | 'REMOVING';
  endsAt: string | null;
}

export interface Subscription {
  brand: string;
  plan: { key: string; name: string; rank: number };
  grant: Grant;
  state: SubscriptionState;
  currency: string;
  termMonths: number;
  termStart: string;
  termEnd: string;
  termPriceMinor: number;
  nextCharge: { at: string; amountMinor: number; lines: ChargeLine[] } | null;
  pendingChange: {
    kind: 'DOWNGRADE' | 'CANCEL' | 'TERM_CHANGE';
    planKey: string;
    planName: string;
    termMonths: number;
    effectiveAt: string;
  } | null;
  grace: { since: string; until: string; invoiceId: string; amountMinor: number } | null;
  usage: UsageView[];
  features: { key: string; title: string; included: boolean; source: 'PLAN' | 'ADD_ON' | null }[];
  addOns: HeldAddOn[];
  canManage: boolean;
  /** G-630: the fee schedule (plan catalogue) version in force, 0 when none, and when it took force. */
  catalogueVersion?: number;
  catalogueEffectiveAt?: string | null;
  /** G-630: the schedule version the company accepted last, and how; null when it never accepted one. */
  acceptedSchedule?: AcceptedSchedule | null;
  /** G-632: plan fees issued and not collected yet, per currency; they stay due until paid. */
  arrears: { amountMinor: number; currency: string }[];
  /** G-632: changes and add-ons that take force once their fee is collected. */
  pendingPayments: PendingPayment[];
}

export interface AcceptedSchedule {
  version: number;
  planKey: string;
  termMonths: number;
  acceptedAt: string;
  /** WEB or APP (the founder), OPS (staff, on the customer's request or consent), NOTICE (the notice period passed). */
  channel: string;
  effectiveAt?: string | null;
}

export interface PendingPayment {
  invoiceId: string;
  number: string;
  /** CHANGE or ADD_ON. */
  type: string;
  planKey?: string | null;
  addOnKey?: string | null;
  amountMinor: number;
  currency: string;
  /** DUE (OnGem collects it), COLLECTING, or AWAITING_BANK_DEBIT (the bank debits it itself). */
  invoiceState: InvoiceState;
}

/** G-631: a plan change OnGem's staff propose; it is made only after the company accepts it. */
export interface Proposal {
  id: string;
  planKey: string;
  planName?: string | null;
  termMonths: number;
  /** PAID or COMPLIMENTARY. */
  grant: string;
  reason: string;
  /** PROPOSED, ACCEPTED, DECLINED, USED or EXPIRED. */
  state: string;
  proposedAt: string;
  expiresAt: string;
  decidedAt?: string | null;
}

export interface TermPrice {
  termMonths: number;
  priceMinor: number;
  perMonthMinor: number;
  savingMinor: number;
  savingPercent: number;
}

export interface PlanAllowance {
  allowance: string;
  title: string;
  unit: string;
  period: AllowancePeriod;
  limit: number | null;
  overageUnitMinor: number | null;
}

export interface CataloguePlan {
  key: string;
  name: string;
  description: string;
  rank: number;
  current: boolean;
  monthlyPriceMinor: number;
  prices: TermPrice[];
  features: string[];
  allowances: PlanAllowance[];
}

export interface CatalogueAddOn {
  key: string;
  name: string;
  description: string;
  kind: 'ALLOWANCE' | 'FEATURE';
  allowance: string | null;
  quantity: number | null;
  feature: string | null;
  monthlyPriceMinor: number;
  available: boolean;
}

export interface Catalogue {
  brand: string;
  currency: string;
  terms: { months: number }[];
  plans: CataloguePlan[];
  addOns: CatalogueAddOn[];
  /** The plan a cancel and an unpaid grace period move to; absent from an older core. */
  fallbackPlan?: string | null;
  /** G-630: the fee schedule version shown; sent back when a plan is chosen. */
  catalogueVersion?: number;
  catalogueEffectiveAt?: string | null;
  featureCatalogue: { key: string; title: string; description: string }[];
  allowanceCatalogue: {
    key: string;
    title: string;
    description: string;
    unit: string;
    period: AllowancePeriod;
  }[];
}

export interface ChangeRequest {
  planKey: string;
  termMonths: number;
  /** Preview only: what `POST /v1/subscription/cancel` would do (kind CANCEL). */
  cancel?: boolean;
  /** G-630: the fee schedule version the founder was shown (422 `catalogue_version_required`, 409 `..._stale`). */
  catalogueVersion?: number;
}

/** Why a lower plan does not fit what the company uses now. */
export interface FitRefusal {
  allowance: string;
  title: string;
  used: number;
  limit: number;
}

export interface ChangePreview {
  kind: ChangeKind;
  effect: 'NOW' | 'AT_TERM_END' | 'NONE';
  effectiveAt: string | null;
  chargeNowMinor: number;
  creditMinor: number;
  lines: ChargeLine[];
  nextTermPriceMinor: number | null;
  nextChargeAt: string | null;
  refusals: FitRefusal[];
}

export interface ChangeResult {
  subscription: Subscription;
  invoiceId: string | null;
  /** G-632: the change waits for its fee to be collected (PENDING_PAYMENT) and takes force once it is. */
  pendingPayment?: boolean;
}

export interface InvoiceView {
  id: string;
  number: string;
  kind: InvoiceKind;
  state: InvoiceState;
  issuedAt: string;
  periodStart: string | null;
  periodEnd: string | null;
  currency: string;
  totalMinor: number;
  paidAt: string | null;
  dueReason: string | null;
}

export interface InvoiceDetail extends InvoiceView {
  lines: { kind: LineKind; label: string; quantity: number; unitMinor: number; amountMinor: number }[];
  accountLast4: string | null;
  attempts: number;
  lastAttemptAt: string | null;
}

export interface PlansBackend {
  /** 404 `plans_not_offered` (or any 404 of an older core): the brand sells no plans. */
  subscription(): Promise<Subscription>;
  catalogue(): Promise<Catalogue>;
  preview(request: ChangeRequest): Promise<ChangePreview>;
  /** 409 `plan_does_not_fit` (with `refusals`), 409 `collection_failed` (with `reason`). */
  change(request: ChangeRequest, key?: string): Promise<ChangeResult>;
  /** Drops the waiting change. 404 `no_pending_change`. */
  keepPlan(): Promise<Subscription>;
  cancel(key?: string): Promise<ChangeResult>;
  addAddOn(addOnKey: string, key?: string): Promise<ChangeResult>;
  removeAddOn(id: string): Promise<ChangeResult>;
  invoices(): Promise<InvoiceView[]>;
  invoice(id: string): Promise<InvoiceDetail>;
  /** G-631: the plan changes staff proposed, newest first. */
  proposals(): Promise<Proposal[]>;
  /** Accepts with the fee schedule version shown; 409 `catalogue_version_stale`, 404 `proposal_not_found`. */
  acceptProposal(id: string, catalogueVersion: number): Promise<Proposal>;
  declineProposal(id: string): Promise<Proposal>;
  /** G-632: drops a change or add-on that waits for its fee while the invoice is DUE. */
  withdrawPendingPayment(invoiceId: string): Promise<Subscription>;
}

/** Where the founder chose: the web app. */
export const CHANNEL = 'WEB';

/** 422 `catalogue_version_required` and 409 `catalogue_version_stale`: the plans changed; reload and show them again. */
export const catalogueStale = (e: unknown): boolean =>
  e instanceof ApiError && (e.code === 'catalogue_version_stale' || e.code === 'catalogue_version_required');

const q = encodeURIComponent;
const BASE = '/v1/subscription';

export const planPaths = {
  subscription: BASE,
  catalogue: `${BASE}/plans`,
  preview: `${BASE}/change/preview`,
  change: `${BASE}/change`,
  pendingChange: `${BASE}/pending-change`,
  cancel: `${BASE}/cancel`,
  addOns: `${BASE}/add-ons`,
  addOn: (id: string) => `${BASE}/add-ons/${q(id)}`,
  invoices: `${BASE}/invoices`,
  invoice: (id: string) => `${BASE}/invoices/${q(id)}`,
  proposals: `${BASE}/proposals`,
  acceptProposal: (id: string) => `${BASE}/proposals/${q(id)}/accept`,
  declineProposal: (id: string) => `${BASE}/proposals/${q(id)}/decline`,
  pendingPayment: (invoiceId: string) => `${BASE}/pending-payments/${q(invoiceId)}`,
  /** The catalogue without a token, for the request's brand (the public pricing page). */
  publicCatalogue: '/v1/public/brand/plans',
};

export const PLANS_NOT_OFFERED = 'plans_not_offered';

type Body = { json: unknown } | undefined;
type Caller = {
  call<T>(method: string, path: string, body?: Body, accept?: string, idempotencyKey?: string): Promise<T>;
};

/** A subscription answer with its lists present; anything else reads as a brand that sells no plans. */
function asSubscription(body: Partial<Subscription> | null): Subscription {
  if (!body || typeof body.plan?.key !== 'string' || typeof body.currency !== 'string')
    throw new ApiError(404, PLANS_NOT_OFFERED);
  return {
    ...body,
    usage: Array.isArray(body.usage) ? body.usage : [],
    features: Array.isArray(body.features) ? body.features : [],
    addOns: Array.isArray(body.addOns) ? body.addOns : [],
    canManage: body.canManage === true,
    arrears: Array.isArray(body.arrears) ? body.arrears : [],
    pendingPayments: Array.isArray(body.pendingPayments) ? body.pendingPayments : [],
  } as Subscription;
}

/** The subscription endpoints through the live client: bearer, the company, an Idempotency-Key on every write. */
export class LivePlans implements PlansBackend {
  constructor(private readonly api: Caller) {}

  private get = <T>(path: string) => this.api.call<T>('GET', path);
  private post = <T>(path: string, json?: unknown, key?: string) =>
    this.api.call<T>('POST', path, json === undefined ? undefined : { json }, undefined, key);

  /** An answer that is not a subscription (an older core, a proxy's page) reads as a brand that sells no plans. */
  subscription = async () =>
    asSubscription(await this.get<Partial<Subscription> | null>(planPaths.subscription));
  catalogue = () => this.get<Catalogue>(planPaths.catalogue);
  preview = ({ planKey, termMonths, cancel }: ChangeRequest) =>
    this.post<ChangePreview>(
      planPaths.preview,
      cancel ? { planKey, termMonths, cancel } : { planKey, termMonths },
    );
  change = ({ planKey, termMonths, catalogueVersion }: ChangeRequest, key?: string) =>
    this.post<ChangeResult>(
      planPaths.change,
      { planKey, termMonths, catalogueVersion, channel: CHANNEL },
      key,
    );
  keepPlan = () => this.api.call<Subscription>('DELETE', planPaths.pendingChange);
  cancel = (key?: string) => this.post<ChangeResult>(planPaths.cancel, undefined, key);
  addAddOn = (addOnKey: string, key?: string) =>
    this.post<ChangeResult>(planPaths.addOns, { key: addOnKey }, key);
  /** The contract names no body for the removal: the subscription alone, or wrapped like the other changes. */
  removeAddOn = async (id: string) => {
    const answer = await this.api.call<ChangeResult | Subscription>('DELETE', planPaths.addOn(id));
    return 'subscription' in answer ? answer : { subscription: answer, invoiceId: null };
  };
  invoices = async () => (await this.get<{ items: InvoiceView[] }>(planPaths.invoices)).items ?? [];
  invoice = (id: string) => this.get<InvoiceDetail>(planPaths.invoice(id));
  proposals = async () => (await this.get<{ items?: Proposal[] }>(planPaths.proposals)).items ?? [];
  acceptProposal = (id: string, catalogueVersion: number) =>
    this.post<Proposal>(planPaths.acceptProposal(id), { catalogueVersion, channel: CHANNEL });
  declineProposal = (id: string) => this.post<Proposal>(planPaths.declineProposal(id), { channel: CHANNEL });
  withdrawPendingPayment = async (invoiceId: string) =>
    asSubscription(
      await this.api.call<Partial<Subscription> | null>('DELETE', planPaths.pendingPayment(invoiceId)),
    );
}

/** A demo client without plans answers as a brand that sells none. */
const off = new Proxy({} as PlansBackend, {
  get: () => () => Promise.reject(new ApiError(404, PLANS_NOT_OFFERED)),
});

/**
 * Whether a failed read of the subscription means the brand sells no plans: 404 `plans_not_offered`, and the 404 of an
 * older core that has no such endpoint. Then there is no page, no menu entry, nothing gated and no error.
 */
export const plansNotOffered = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

const live = new WeakMap<OnGemApi, PlansBackend>();

/** The subscription calls of [api]: the live client's endpoints, or the demo's sample plans. */
export function plansOf(api: OnGemApi): PlansBackend {
  if (api.kind === 'live') {
    let p = live.get(api);
    if (!p) {
      p = new LivePlans(api as unknown as Caller);
      live.set(api, p);
    }
    return p;
  }
  return (api as unknown as { plans?: PlansBackend }).plans ?? off;
}

/** The public catalogue (`GET /v1/public/brand/plans`, no token, no cookies); null when it cannot be read or is a 404. */
export async function loadPublicCatalogue(
  base: string,
  brandOverride: string | null = null,
  fetcher: typeof fetch = fetch,
): Promise<Catalogue | null> {
  try {
    const query = brandOverride ? `?brand=${q(brandOverride)}` : '';
    const res = await fetcher(`${base.replace(/\/$/, '')}${planPaths.publicCatalogue}${query}`, {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<Catalogue> | null;
    if (!body || !Array.isArray(body.plans) || !body.plans.length || !Array.isArray(body.terms)) return null;
    if (typeof body.currency !== 'string') return null;
    return {
      brand: body.brand ?? '',
      currency: body.currency,
      terms: body.terms,
      plans: body.plans,
      addOns: body.addOns ?? [],
      fallbackPlan: body.fallbackPlan ?? null,
      featureCatalogue: body.featureCatalogue ?? [],
      allowanceCatalogue: body.allowanceCatalogue ?? [],
    };
  } catch {
    return null;
  }
}
