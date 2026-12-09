import { formatDate, formatMinor } from '../lib/format';
import { has, t, tn } from '../i18n/store';
import { REGION_CONFIG } from '../region';

const limit = (amountMinor: number) => formatMinor({ amountMinor, currency: REGION_CONFIG.currency });

/** Where a 409 wrong_region says the company is served (OG-022 R24): its home region and that region's API base. */
export interface WrongRegion {
  homeRegion: string | null;
  apiBaseUrl: string | null;
}

/** An API failure with OnGem's stable problem code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    detail?: string,
    readonly where?: WrongRegion,
    /** OG-074 `credential_change_wait`: when card actions may run again (ISO time). */
    readonly until?: string,
    /** OG-087 `policy_invalid`: each problem's stable code (and English detail, for logs only). */
    readonly problems?: { code: string; detail?: string }[],
    /** The problem document's other fields, as the API sent them (OG-106: `reason`, `refusals`, the plan refusal). */
    readonly body?: Readonly<Record<string, unknown>>,
  ) {
    super(detail || code || `HTTP ${status}`);
  }

  /** OG-106: what the plan does not include or which limit was reached, on 403 `plan_upgrade_required`. */
  get plan(): PlanRefusal | null {
    return this.code === PLAN_UPGRADE_REQUIRED ? parsePlanRefusal(this.body) : null;
  }

  /** UX-A-11: the request's reference (`reference` in the problem, else `X-Correlation-Id`), for support. */
  get reference(): string | null {
    const r = this.body?.reference;
    return typeof r === 'string' && r ? r : null;
  }

  get forbidden(): boolean {
    return this.status === 403 && this.code !== 'reverification_cancelled';
  }
}

/**
 * A refusal made by the demo client (UX-A-11): its detail is a content entry in the reader's language, never server
 * prose, so a screen may show it.
 */
export class DemoApiError extends ApiError {}

/** OG-106: the API refuses a feature the plan does not include, or an action over an allowance of the plan. */
export const PLAN_UPGRADE_REQUIRED = 'plan_upgrade_required';

export type PlanRefusal =
  | { reason: 'feature'; feature: string; plan: string | null }
  | {
      reason: 'allowance';
      allowance: string;
      limit: number | null;
      used: number | null;
      plan: string | null;
    };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The plan refusal of a problem document; null when it names neither a feature nor an allowance. */
export function parsePlanRefusal(body: Readonly<Record<string, unknown>> | undefined): PlanRefusal | null {
  if (!body) return null;
  const plan = typeof body.plan === 'string' ? body.plan : null;
  if (body.reason === 'feature' && typeof body.feature === 'string')
    return { reason: 'feature', feature: body.feature, plan };
  if (body.reason === 'allowance' && typeof body.allowance === 'string')
    return {
      reason: 'allowance',
      allowance: body.allowance,
      limit: num(body.limit),
      used: num(body.used),
      plan,
    };
  return null;
}

type PlanListener = (refusal: PlanRefusal | null) => void;
const planListeners = new Set<PlanListener>();

/** OG-106: the shell listens here and opens the upgrade prompt for an action the plan refused. */
export function onPlanRefusal(listener: PlanListener): () => void {
  planListeners.add(listener);
  return () => {
    planListeners.delete(listener);
  };
}

/**
 * OG-106: the one place a 403 `plan_upgrade_required` becomes an error. A refused action (a write) also tells the
 * shell, which shows the upgrade prompt; a refused read is shown where the page shows it.
 */
export function planRefused(body: Readonly<Record<string, unknown>>, write: boolean): ApiError {
  const e = new ApiError(
    403,
    PLAN_UPGRADE_REQUIRED,
    typeof body.detail === 'string' ? body.detail : undefined,
    undefined,
    undefined,
    undefined,
    body,
  );
  if (write) planListeners.forEach((l) => l(e.plan));
  return e;
}

/** A plan feature or allowance by its key: the content entry when there is one, else the API's title, else the key. */
export function planWord(kind: 'feature' | 'allowance', key: string, title?: string | null): string {
  const k = `app.plan.${kind}.${key}`;
  return has(k) ? t(k) : title || key.replace(/_/g, ' ');
}

/** The sentence for a plan refusal: what the plan does not include, or the limit and how much of it is used. */
export function planRefusalText(refusal: PlanRefusal | null, title?: string | null): string {
  if (!refusal) return t('app.plan.upgrade.other');
  if (refusal.reason === 'feature')
    return t('app.plan.upgrade.feature', { feature: planWord('feature', refusal.feature, title) });
  const { allowance, limit, used } = refusal;
  if (limit === null) return t('app.plan.upgrade.other');
  const k = `app.plan.upgrade.limit.${allowance}`;
  const vars = { used: used ?? limit, what: planWord('allowance', allowance, title) };
  return has(`${k}.other`) ? tn(k, limit, vars) : tn('app.plan.upgrade.limit.any', limit, vars);
}

/** OG-054: every error code of the multi-currency contract has its own sentence (`app.errors.<code>`, both languages). */
export const OG054_CODES = [
  'currency_unsupported',
  'corridor_not_found',
  'corridor_unavailable',
  'corridor_amount_out_of_range',
  'corridor_exists',
  'corridor_change_pending',
  'corridor_change_not_found',
  'corridor_change_not_pending',
  'recipient_field_required',
  'recipient_corridor_mismatch',
  'iban_invalid',
  'bic_invalid',
  'sort_code_invalid',
  'routing_number_invalid',
  'account_number_invalid',
  'currency_accounts_disabled',
  'currency_account_unavailable',
  'currency_account_exists',
  'primary_account_required',
  'account_open_pending',
  'receiving_details_unavailable',
  'first_party_unavailable',
  'drift_item_not_found',
  'drift_run_not_found',
  'idempotency_key_required',
  'idempotency_key_reused',
  'ops_issuer_required',
  'validation_failed',
  'account_not_found',
  'recipient_not_found',
  'company_closing',
  'company_frozen',
  'company_closed',
  'fx_pair_unavailable',
  'fx_quote_mismatch',
  'fx_quote_expired',
  'fx_quote_not_accepted',
  'fx_quote_in_use',
  'fx_quote_not_found',
  'movement_beneficiary_unavailable',
  'movement_not_found',
  'movement_account_not_found',
  'movement_not_pending_approval',
  'movement_wrong_state',
  'monthly_limit_exceeded',
  'reason_required',
] as const;

/** The problem codes a founder reads a sentence for: content entries `app.errors.<code>` (OG-033 R1). */
const KNOWN = new Set([
  'reverification_cancelled',
  'ach_person_payee_not_allowed',
  'simulator_only',
  'method_not_available',
  'reverification_required',
  'permission_denied',
  'forbidden',
  'draft_result_mismatch',
  'draft_not_open',
  'draft_not_found',
  'idempotency_in_progress',
  'insufficient_funds',
  'funding_source_not_verified',
  'funding_source_refused',
  'funding_source_not_found',
  'limit_exceeded',
  'daily_limit_exceeded',
  'rail_unavailable',
  'self_approval_forbidden',
  'payment_not_pending_approval',
  'invalid_transition',
  'schedule_not_found',
  'recipient_blocked',
  'capability_unavailable',
  'company_not_member',
  'invite_not_valid',
  'invite_email_mismatch',
  'invite_exists',
  'membership_limit',
  'destination_not_allowed',
  'device_revoked',
  'device_required',
  'device_proof_required',
  'device_proof_invalid',
  'rate_limited',
  'sms_consent_required',
  'sms_consent_outdated',
  'sms_consent_unavailable',
  'sms_code_limit',
  // Counsel's points (G-630 to G-638): codes a founder can meet.
  'catalogue_version_required',
  'catalogue_version_stale',
  'change_pending_payment',
  'proposal_not_found',
  'last_verified_account_required',
  'verified_external_account_required',
  'hold_not_needed',
  'pilot_staff_approval_ended',
  'payee_changed_since_creation',
  ...OG054_CODES,
  // OG-022 T33: the UAE bank's record, second bank, cards, term deposits and bill payments.
  'business_country_not_accepted',
  'currency_not_offered',
  'party_checks_failed',
  'second_bank_not_enabled',
  'second_bank_consent_required',
  'second_bank_link_unknown',
  'second_bank_unavailable',
  'account_has_card',
  'card_not_awaiting_activation',
  'card_details_app_only',
  'widget_unavailable',
  'limits_unavailable',
  'deposits_unavailable',
  'product_not_found',
  'deposit_not_found',
  'deposit_not_active',
  'bill_payments_unavailable',
  'biller_not_found',
  'inquiry_unavailable',
  'bill_not_found',
  'bill_payment_not_found',
  'bank_rejected',
  'bank_unavailable',
  'feature_disabled',
  'card_not_active',
  'account_not_transactable',
  'invalid_state',
  'card_not_found',
  'application_exists',
  // OG-022: a statement the bank does not provide to OnGem yet.
  'statement_not_available',
]);

/** The line a screen shows for a failure; never the API's own prose (UX-A-11): an unknown code is one general sentence with the request's reference. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    // OG-106: a plan refusal says what the plan does not include or which limit was reached, never a general refusal.
    if (e.code === PLAN_UPGRADE_REQUIRED) return planRefusalText(e.plan);
    // OG-074: a card action waits after a password, email or second factor change; the sentence says until when.
    if (e.code === 'credential_change_wait')
      return e.until
        ? t('app.errors.credential_change_wait', { until: formatDate(e.until, { time: true }) })
        : t('app.errors.credential_change_wait_unknown');
    // 409 is a transfer between accounts at different banks or regions (OG-023); 422 is a rail that cannot be scheduled.
    if (e.code === 'capability_unavailable' && e.status === 409)
      return t('app.errors.capability_unavailable_accounts');
    if (e.code && KNOWN.has(e.code))
      return t(`app.errors.${e.code}`, {
        limit: limit(REGION_CONFIG.topUpLimit),
        daily_limit: limit(REGION_CONFIG.topUpDailyLimit),
      });
    if (e.status === 403) return t('app.errors.forbidden');
    if (e.status === 0) return t('app.errors.network');
    if (e instanceof DemoApiError && e.message !== (e.code ?? `HTTP ${e.status}`)) return e.message;
    return e.reference
      ? t('app.errors.unknown_with_reference', { reference: e.reference })
      : t('app.errors.unknown');
  }
  return t('app.errors.unknown');
}
