import { useEffect, useState, type ReactNode } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { Link, Navigate } from 'react-router-dom';
import { ApiError, errorText, planWord } from '../api/errors';
import {
  Button,
  Card,
  KeyValue,
  Notice,
  PageHeader,
  StatusChip,
  useToast,
  type Column,
  type Status,
} from '@ongem/design-system';
import { Modal, Skeleton, Table } from '../lib/ui';
import { t } from '../i18n';
import { featureOn, useFeatures } from '../lib/features';
import { formatDate, formatNumber } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { AcctLast4, FilterChips, Load } from '../screens/common';
import { useSession } from '../session';
import {
  catalogueStale,
  plansNotOffered,
  plansOf,
  type Catalogue,
  type CatalogueAddOn,
  type CataloguePlan,
  type ChangePreview,
  type ChangeRequest,
  type ChargeLine,
  type FitRefusal,
  type HeldAddOn,
  type InvoiceState,
  type InvoiceView,
  type Subscription,
  type UsageView,
} from './api';
import { setSubscription } from './state';
import { PlanFees, Proposals } from './PlanFees';
import {
  dueReasonText,
  fitRefusalText,
  money,
  planState,
  savingText,
  termLabel,
  termPriceText,
} from './words';

const CODES = new Set([
  'collection_failed',
  'plan_does_not_fit',
  'plan_not_found',
  'term_not_offered',
  'no_pending_change',
  'add_on_not_available',
  'add_on_already_active',
]);

/** The sentence for a failed plan call: the plan wording of its code, else the app's general one. */
function planErrorText(e: unknown): string {
  if (e instanceof ApiError && e.code === 'collection_failed') {
    const reason = typeof e.body?.reason === 'string' ? e.body.reason : '';
    return [t('app.plan.error.collection_failed'), reason ? dueReasonText(reason) : '']
      .filter(Boolean)
      .join(' ');
  }
  if (e instanceof ApiError && e.code && CODES.has(e.code)) return t(`app.plan.error.${e.code}`);
  // Another change of the plan is still being made: the same words as a request the API is still working on.
  if (e instanceof ApiError && e.code === 'change_in_progress')
    return errorText(new ApiError(e.status, 'idempotency_in_progress'));
  return errorText(e);
}

/** The refusals of a 409 `plan_does_not_fit`, as the preview lists them. */
function refusalsOf(e: unknown): FitRefusal[] {
  const list = e instanceof ApiError && e.code === 'plan_does_not_fit' ? e.body?.refusals : null;
  return Array.isArray(list)
    ? (list as FitRefusal[]).filter((r) => typeof r?.allowance === 'string' && typeof r.limit === 'number')
    : [];
}

/** Charge lines: what each is for and its amount; a credit is named a credit and shown as money back. */
function Lines({ lines, currency }: { lines: ChargeLine[]; currency: string }) {
  return (
    <ul className="fw-plan-lines" data-testid="plan-lines">
      {lines.map((l, i) => (
        <li key={`${l.label}-${i}`} className={l.kind === 'CREDIT' ? 'is-credit' : undefined}>
          <span>
            {l.kind === 'CREDIT' && <strong>{t('app.plan.line.credit')} </strong>}
            {l.label}
          </span>
          <span className="og-money fw-num" data-mask="">
            {money(l.amountMinor, currency)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Refusals({ refusals, plan }: { refusals: FitRefusal[]; plan: string }) {
  if (!refusals.length) return null;
  return (
    <Notice status="failure">
      <p>{t('app.plan.refusal.title', { plan })}</p>
      <ul className="fw-plan-refusals" data-testid="plan-refusals">
        {refusals.map((r) => (
          <li key={r.allowance}>{fitRefusalText(r, plan)}</li>
        ))}
      </ul>
    </Notice>
  );
}

const charged = (s: Subscription) => s.grant === 'PAID' && s.termPriceMinor > 0;

/** How the plan is held: paid for a term, kept at no charge, or complimentary. */
const heldText = (s: Subscription): string =>
  s.grant === 'LEGACY'
    ? t('app.plan.held.legacy')
    : s.grant === 'COMPLIMENTARY'
      ? t('app.plan.held.complimentary')
      : s.termPriceMinor > 0
        ? t('app.plan.held.paid')
        : t('app.plan.held.free');

function GraceNotice({ s }: { s: Subscription }) {
  const flags = useFeatures();
  if (s.state !== 'GRACE' || !s.grace) return null;
  return (
    <div data-testid="plan-grace">
      <Notice
        status="pending"
        action={
          featureOn('add_money', flags) ? (
            <Link to="/payments/top-up" className="og-btn og-btn--secondary og-btn--md">
              {t('app.plan.grace.add_money')}
            </Link>
          ) : undefined
        }
      >
        <p>
          <StatusBadge domain="subscription" state={s.state} />{' '}
          <strong>
            {t('app.plan.grace.title', { amount: money(s.grace.amountMinor, s.currency), plan: s.plan.name })}
          </strong>
        </p>
        <p>{t('app.plan.grace.text', { date: formatDate(s.grace.until), plan: s.plan.name })}</p>
        <p>{t('app.plan.grace.money_safe')}</p>
      </Notice>
    </div>
  );
}

function CurrentPlan({
  s,
  onKeep,
  onCancel,
}: {
  s: Subscription;
  onKeep(): Promise<void>;
  /** Absent until the catalogue names the plan a cancel moves to. */
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = async () => {
    setBusy(true);
    setError(null);
    try {
      await onKeep();
    } catch (e) {
      setError(planErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const pending = s.pendingChange;
  const ends = pending && pending.kind !== 'TERM_CHANGE';
  const rows: { label: ReactNode; value: ReactNode }[] = [
    { label: t('app.plan.current.plan'), value: <strong data-testid="plan-name">{s.plan.name}</strong> },
    { label: t('app.plan.current.held'), value: <span data-testid="plan-held">{heldText(s)}</span> },
  ];
  if (charged(s))
    rows.push({
      label: t('app.plan.current.term'),
      value: (
        <span data-testid="plan-term-now">
          {termLabel(s.termMonths)},{' '}
          {termPriceText(
            {
              termMonths: s.termMonths,
              priceMinor: s.termPriceMinor,
              perMonthMinor: 0,
              savingMinor: 0,
              savingPercent: 0,
            },
            s.currency,
          )}
        </span>
      ),
    });
  if (charged(s) || pending)
    rows.push({
      label: ends ? t('app.plan.current.ends') : t('app.plan.current.renews'),
      value: <span data-testid="plan-term-end">{formatDate(s.termEnd)}</span>,
    });
  // G-630: the fee schedule the company accepted, and a newer one when it took force since.
  rows.push({
    label: t('app.plan.schedule.label'),
    value: (
      <span data-testid="plan-schedule">
        {s.acceptedSchedule
          ? t('app.plan.schedule.accepted', {
              version: s.acceptedSchedule.version,
              date: formatDate(s.acceptedSchedule.acceptedAt),
            })
          : t('app.plan.schedule.none')}
        {!!s.catalogueVersion &&
          s.catalogueVersion !== s.acceptedSchedule?.version &&
          s.catalogueEffectiveAt && (
            <span className="fw-row__sub" data-testid="plan-schedule-newer">
              {' '}
              {t('app.plan.schedule.newer', {
                version: s.catalogueVersion,
                date: formatDate(s.catalogueEffectiveAt),
              })}
            </span>
          )}
      </span>
    ),
  });
  if (s.nextCharge)
    rows.push({
      label: t('app.plan.current.next_charge'),
      value: (
        <span data-testid="plan-next-charge">
          <span className="og-money" data-mask="">
            {money(s.nextCharge.amountMinor, s.currency)}
          </span>{' '}
          {t('app.plan.current.on_date', { date: formatDate(s.nextCharge.at) })}
        </span>
      ),
    });
  return (
    <Card title={t('app.plan.current.title')} data-testid="plan-current">
      <KeyValue items={rows} />
      {s.nextCharge && s.nextCharge.lines.length > 0 && (
        <Lines lines={s.nextCharge.lines} currency={s.currency} />
      )}
      {!s.nextCharge && !pending && s.state !== 'GRACE' && (
        <p className="fw-hint">{t('app.plan.current.no_charge')}</p>
      )}
      {pending && (
        <div data-testid="plan-pending">
          <Notice
            status="info"
            action={
              s.canManage ? (
                <Button
                  variant="secondary"
                  data-testid="plan-keep"
                  disabled={busy}
                  onClick={() => void keep()}
                >
                  {t('app.plan.pending.keep')}
                </Button>
              ) : undefined
            }
          >
            {pending.kind === 'TERM_CHANGE'
              ? t('app.plan.pending.term', {
                  plan: pending.planName,
                  term: termLabel(pending.termMonths),
                  date: formatDate(pending.effectiveAt),
                })
              : t('app.plan.pending.plan', { plan: pending.planName, date: formatDate(pending.effectiveAt) })}
          </Notice>
        </div>
      )}
      {error && <Notice status="failure">{error}</Notice>}
      {!s.canManage && <p className="fw-hint">{t('app.plan.read_only')}</p>}
      {s.canManage && onCancel && charged(s) && pending?.kind !== 'CANCEL' && (
        <div className="fw-actions">
          <Button variant="ghost" data-testid="plan-cancel" onClick={onCancel}>
            {t('app.plan.cancel.action')}
          </Button>
        </div>
      )}
    </Card>
  );
}

function UsageBar({ u, currency }: { u: UsageView; currency: string }) {
  const title = planWord('allowance', u.allowance, u.title);
  const id = `plan-usage-${u.allowance}`;
  const full = u.limit !== null && u.used >= u.limit;
  const notes = [
    u.limit !== null && u.extra > 0 && u.included !== null
      ? t('app.plan.usage.breakdown', { included: formatNumber(u.included), extra: formatNumber(u.extra) })
      : null,
    u.period === 'MONTHLY' ? t('app.plan.usage.resets') : null,
    u.overageUnitMinor !== null && u.limit !== null
      ? t('app.plan.usage.overage', { amount: money(u.overageUnitMinor, currency) })
      : null,
  ].filter(Boolean);
  return (
    <li className="fw-usage" data-testid={id}>
      <div className="fw-usage__head">
        <strong id={`${id}-title`}>{title}</strong>
        <span className="fw-num" data-testid={`${id}-count`}>
          {u.limit === null
            ? t('app.plan.usage.no_limit', { used: formatNumber(u.used) })
            : t('app.plan.usage.of', { used: formatNumber(u.used), limit: formatNumber(u.limit) })}
        </span>
      </div>
      {u.limit !== null && (
        <div
          className={`fw-usage__bar${full ? ' is-full' : ''}`}
          role="progressbar"
          aria-labelledby={`${id}-title`}
          aria-valuemin={0}
          aria-valuemax={u.limit}
          aria-valuenow={Math.min(u.used, u.limit)}
          aria-valuetext={t('app.plan.usage.of', {
            used: formatNumber(u.used),
            limit: formatNumber(u.limit),
          })}
        >
          <span style={{ inlineSize: `${u.limit ? Math.min(100, (u.used / u.limit) * 100) : 100}%` }} />
        </div>
      )}
      {notes.length > 0 && <p className="fw-hint">{notes.join(' ')}</p>}
    </li>
  );
}

function PlanColumn({
  plan,
  catalogue,
  months,
  s,
  onChoose,
}: {
  plan: CataloguePlan;
  catalogue: Catalogue;
  months: number;
  s: Subscription;
  onChoose(request: ChangeRequest): void;
}) {
  const price = plan.prices.find((p) => p.termMonths === months);
  const saving = price ? savingText(price, catalogue.currency) : null;
  const isNow = plan.current && months === s.termMonths;
  const waiting = s.pendingChange?.planKey === plan.key && s.pendingChange.termMonths === months;
  return (
    <li className={`fw-plan${plan.current ? ' is-current' : ''}`} data-testid={`plan-option-${plan.key}`}>
      <div className="fw-plan__head">
        <h3>{plan.name}</h3>
        {plan.current && <StatusChip status="info">{t('app.plan.compare.current')}</StatusChip>}
      </div>
      {plan.description && <p className="fw-hint">{plan.description}</p>}
      {price && (
        <div className="fw-plan__price">
          <p className="fw-plan__amount fw-num" data-testid={`plan-price-${plan.key}`}>
            {price.priceMinor === 0 ? t('app.plan.price.free') : termPriceText(price, catalogue.currency)}
          </p>
          {months !== 1 && price.priceMinor > 0 && (
            <p className="fw-hint" data-testid={`plan-per-month-${plan.key}`}>
              {t('app.plan.price.per_month', { amount: money(price.perMonthMinor, catalogue.currency) })}
            </p>
          )}
          {saving && (
            <p className="fw-plan__saving" data-testid={`plan-saving-${plan.key}`}>
              {saving}
            </p>
          )}
        </div>
      )}
      <h4>{t('app.plan.compare.allowances')}</h4>
      <ul className="fw-plan__list">
        {plan.allowances.map((a) => (
          <li key={a.allowance}>
            {a.limit === null
              ? t('app.plan.compare.allowance_no_limit', {
                  what: planWord('allowance', a.allowance, a.title),
                })
              : t('app.plan.compare.allowance', {
                  what: planWord('allowance', a.allowance, a.title),
                  limit: formatNumber(a.limit),
                })}
            {a.period === 'MONTHLY' && a.limit !== null ? ` ${t('app.plan.compare.each_month')}` : ''}
            {a.overageUnitMinor !== null && a.limit !== null
              ? ` ${t('app.plan.usage.overage', { amount: money(a.overageUnitMinor, catalogue.currency) })}`
              : ''}
          </li>
        ))}
      </ul>
      <h4>{t('app.plan.compare.features')}</h4>
      <ul className="fw-plan__list fw-plan__features">
        {catalogue.featureCatalogue.map((f) => {
          const included = plan.features.includes(f.key);
          return (
            <li key={f.key} className={included ? 'is-in' : 'is-out'}>
              <span className="og-visually-hidden">
                {included ? t('app.plan.compare.included') : t('app.plan.compare.not_included')}{' '}
              </span>
              {planWord('feature', f.key, f.title)}
              {/* UX-A-30 (G-278): an excluded feature says so in words on screen too, not by strike-through. */}
              {!included && (
                <span className="fw-plan__out" aria-hidden="true">
                  {t('app.plan.compare.not_included_mark')}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {s.canManage && price && (
        <div className="fw-actions">
          {isNow ? (
            <span className="fw-hint">{t('app.plan.compare.yours')}</span>
          ) : waiting ? (
            <span className="fw-hint">{t('app.plan.compare.waiting')}</span>
          ) : (
            <Button
              variant={plan.rank > s.plan.rank ? 'primary' : 'secondary'}
              data-testid={`plan-choose-${plan.key}`}
              onClick={() => onChoose({ planKey: plan.key, termMonths: months })}
            >
              {plan.current
                ? t('app.plan.compare.switch_term', { term: termLabel(months) })
                : t('app.plan.compare.choose', { plan: plan.name })}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** What a change does, from the API's preview: when it takes effect, what is charged now and what does not fit. */
function PreviewBody({
  preview,
  plan,
  months,
  currency,
  cancel = false,
}: {
  preview: ChangePreview;
  plan: string;
  months: number;
  currency: string;
  cancel?: boolean;
}) {
  const date = preview.effectiveAt ? formatDate(preview.effectiveAt) : '';
  // A refund on cancel is a negative line; an answer without creditMinor still says what is paid back.
  const back =
    preview.creditMinor > 0
      ? preview.creditMinor
      : cancel
        ? -preview.lines.reduce((n, l) => n + Math.min(0, l.amountMinor), 0)
        : 0;
  return (
    <div data-testid="plan-preview">
      <p data-testid="plan-preview-effect">
        {preview.effect === 'NONE'
          ? t('app.plan.preview.none')
          : preview.effect === 'NOW'
            ? t('app.plan.preview.now', { plan, term: termLabel(months) })
            : cancel
              ? t('app.plan.cancel.at_term_end', { plan, date })
              : t('app.plan.preview.at_term_end', { plan, term: termLabel(months), date })}
      </p>
      {preview.lines.length > 0 && <Lines lines={preview.lines} currency={currency} />}
      {preview.effect !== 'NONE' && (
        <p data-testid="plan-preview-charge">
          {preview.chargeNowMinor > 0
            ? t('app.plan.preview.charge_now', { amount: money(preview.chargeNowMinor, currency) })
            : back > 0
              ? t('app.plan.preview.credit', { amount: money(back, currency) })
              : cancel || preview.effect === 'AT_TERM_END'
                ? t('app.plan.preview.no_refund')
                : t('app.plan.preview.no_charge')}
        </p>
      )}
      {preview.effect !== 'NONE' && preview.nextTermPriceMinor !== null && preview.nextChargeAt && (
        <p className="fw-hint" data-testid="plan-preview-next">
          {t('app.plan.preview.next', {
            amount: money(preview.nextTermPriceMinor, currency),
            date: formatDate(preview.nextChargeAt),
          })}
        </p>
      )}
      <Refusals refusals={preview.refusals} plan={plan} />
    </div>
  );
}

/**
 * The confirmation of a plan change or a cancel: it asks the API's preview first and shows what happens, and only
 * then offers Confirm. One Idempotency-Key for the dialog, so a second tap cannot charge twice.
 */
function ChangeDialog({
  request,
  planName,
  currency,
  cancel,
  onClose,
  onDone,
  onStale,
}: {
  request: ChangeRequest;
  planName: string;
  currency: string;
  cancel: boolean;
  onClose(): void;
  onDone(s: Subscription, pendingPayment: boolean): void;
  /** G-630: the plans changed since the page loaded; the page reloads them and says so. */
  onStale(message: string): void;
}) {
  const { api } = useSession();
  const [key] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<FitRefusal[]>([]);
  const preview = useAsync(
    () => plansOf(api).preview(request),
    [api, request.planKey, request.termMonths, request.cancel],
  );
  const ready = preview.status === 'success' ? preview.data : null;
  const blocked = !ready || ready.effect === 'NONE' || ready.refusals.length > 0 || refused.length > 0;
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = cancel ? await plansOf(api).cancel(key) : await plansOf(api).change(request, key);
      onDone(done.subscription, done.pendingPayment === true);
    } catch (e) {
      if (catalogueStale(e)) return onStale(errorText(e));
      const list = refusalsOf(e);
      setRefused(list);
      setError(list.length ? null : planErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={
        <span data-testid="plan-change-title">
          {cancel ? t('app.plan.cancel.title') : t('app.plan.preview.title', { plan: planName })}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {cancel ? t('app.plan.cancel.keep') : t('app.common.cancel')}
          </Button>
          <Button
            variant={cancel ? 'danger' : 'primary'}
            data-testid="plan-change-confirm"
            disabled={blocked || busy}
            onClick={() => void confirm()}
          >
            {cancel ? t('app.plan.cancel.confirm') : t('app.plan.preview.confirm')}
          </Button>
        </>
      }
    >
      <Load state={preview} label="plan_change">
        {(p) => (
          <PreviewBody
            preview={p}
            plan={planName}
            months={request.termMonths}
            currency={currency}
            cancel={cancel}
          />
        )}
      </Load>
      {refused.length > 0 && <Refusals refusals={refused} plan={planName} />}
      {error && (
        <div data-testid="plan-change-error">
          <Notice status="failure">{error}</Notice>
        </div>
      )}
    </Modal>
  );
}

type AddOnAsk = { add: CatalogueAddOn } | { remove: HeldAddOn };

function AddOnDialog({
  ask,
  s,
  onClose,
  onDone,
}: {
  ask: AddOnAsk;
  s: Subscription;
  onClose(): void;
  onDone(s: Subscription): void;
}) {
  const { api } = useSession();
  const [key] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<FitRefusal[]>([]);
  const adding = 'add' in ask;
  const item = adding ? ask.add : ask.remove;
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = adding
        ? await plansOf(api).addAddOn(ask.add.key, key)
        : await plansOf(api).removeAddOn(ask.remove.id);
      onDone(done.subscription);
    } catch (e) {
      const list = refusalsOf(e);
      setRefused(list);
      setError(list.length ? null : planErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const price = t('app.plan.price.month', { amount: money(item.monthlyPriceMinor, s.currency) });
  return (
    <Modal
      open
      title={
        <span data-testid="plan-addon-title">
          {adding
            ? t('app.plan.addons.add_title', { name: item.name })
            : t('app.plan.addons.remove_title', { name: item.name })}
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('app.common.cancel')}
          </Button>
          <Button
            variant={adding ? 'primary' : 'danger'}
            data-testid="plan-addon-confirm"
            disabled={busy || refused.length > 0}
            onClick={() => void confirm()}
          >
            {adding ? t('app.plan.addons.add_confirm') : t('app.plan.addons.remove_confirm')}
          </Button>
        </>
      }
    >
      <p data-testid="plan-addon-text">
        {adding
          ? charged(s)
            ? t('app.plan.addons.add_text', { name: item.name, price, date: formatDate(s.termEnd) })
            : t('app.plan.addons.add_text_free', { name: item.name, price })
          : t('app.plan.addons.remove_text', { name: item.name, date: formatDate(s.termEnd) })}
      </p>
      {refused.length > 0 && <Refusals refusals={refused} plan={s.plan.name} />}
      {error && (
        <div data-testid="plan-addon-error">
          <Notice status="failure">{error}</Notice>
        </div>
      )}
    </Modal>
  );
}

function AddOns({
  s,
  catalogue,
  onAsk,
}: {
  s: Subscription;
  catalogue: Catalogue;
  onAsk(ask: AddOnAsk): void;
}) {
  const available = catalogue.addOns.filter((a) => a.available);
  if (!s.addOns.length && !available.length) return null;
  const month = (minor: number) => t('app.plan.price.month', { amount: money(minor, s.currency) });
  return (
    <Card title={t('app.plan.addons.title')} data-testid="plan-addons">
      {s.addOns.length > 0 && (
        <>
          <h3 className="fw-plan-sub">{t('app.plan.addons.yours')}</h3>
          <ul className="fw-list" data-testid="plan-addons-held">
            {s.addOns.map((a) => (
              <li key={a.id} className="fw-row fw-row--static" data-testid={`plan-addon-${a.id}`}>
                <span className="fw-row__main">
                  <strong>{a.name}</strong>
                  {a.state === 'REMOVING' && <StatusBadge domain="addon" state={a.state} />}
                  <span className="fw-row__sub">
                    {a.state === 'REMOVING'
                      ? t('app.plan.addons.removing', { date: formatDate(a.endsAt ?? s.termEnd) })
                      : month(a.monthlyPriceMinor)}
                  </span>
                </span>
                {s.canManage && a.state === 'ACTIVE' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid={`plan-addon-remove-${a.key}`}
                    aria-label={t('app.plan.addons.remove_named', { name: a.name })}
                    onClick={() => onAsk({ remove: a })}
                  >
                    {t('app.plan.addons.remove')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {available.length > 0 && (
        <>
          <h3 className="fw-plan-sub">{t('app.plan.addons.available')}</h3>
          <ul className="fw-list" data-testid="plan-addons-available">
            {available.map((a) => (
              <li key={a.key} className="fw-row fw-row--static">
                <span className="fw-row__main">
                  <strong>{a.name}</strong>
                  <span className="fw-row__sub">
                    {[a.description, month(a.monthlyPriceMinor)].filter(Boolean).join(' ')}
                  </span>
                </span>
                {s.canManage && (
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid={`plan-addon-add-${a.key}`}
                    aria-label={t('app.plan.addons.add_named', { name: a.name })}
                    onClick={() => onAsk({ add: a })}
                  >
                    {t('app.plan.addons.add')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

const INVOICE_STATUS: Record<InvoiceState, Status> = {
  PAID: 'success',
  DUE: 'failure',
  COLLECTING: 'info',
  AWAITING_BANK_DEBIT: 'info',
  VOID: 'neutral',
};

const periodText = (i: InvoiceView) =>
  i.periodStart && i.periodEnd
    ? t('app.plan.invoices.period_range', { from: formatDate(i.periodStart), to: formatDate(i.periodEnd) })
    : '';

function InvoiceState_({ invoice }: { invoice: InvoiceView }) {
  return (
    <>
      <StatusBadge
        domain="invoice"
        state={invoice.state}
        tone={INVOICE_STATUS[invoice.state] ?? 'pending'}
        label={planState('invoice_state', invoice.state)}
      />
      {invoice.state === 'DUE' && invoice.dueReason && (
        <span className="fw-hint fw-plan-reason"> {dueReasonText(invoice.dueReason)}</span>
      )}
    </>
  );
}

function InvoiceDialog({ id, onClose }: { id: string; onClose(): void }) {
  const { api } = useSession();
  const state = useAsync(() => plansOf(api).invoice(id), [api, id]);
  return (
    <Modal
      open
      title={
        state.status === 'success'
          ? t('app.plan.invoices.one_title', { number: state.data.number })
          : t('app.plan.invoices.one')
      }
      onClose={onClose}
      closeLabel={t('app.common.close')}
    >
      <Load state={state} label="invoice">
        {(inv) => (
          <div data-testid="plan-invoice">
            <KeyValue
              items={[
                { label: t('app.plan.invoices.date'), value: formatDate(inv.issuedAt) },
                { label: t('app.plan.invoices.what'), value: planState('invoice_kind', inv.kind) },
                ...(periodText(inv)
                  ? [{ label: t('app.plan.invoices.period'), value: periodText(inv) }]
                  : []),
                { label: t('app.plan.invoices.state'), value: <InvoiceState_ invoice={inv} /> },
                ...(inv.accountLast4
                  ? [
                      {
                        label: t('app.plan.invoices.account'),
                        value: (
                          <span data-testid="plan-invoice-account">
                            <AcctLast4 value={inv.accountLast4} />
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            <Lines lines={inv.lines} currency={inv.currency} />
            <p className="fw-plan-total">
              <strong>{t('app.plan.invoices.total')}</strong>
              <span className="og-money fw-num" data-mask="" data-testid="plan-invoice-total">
                {money(inv.totalMinor, inv.currency)}
              </span>
            </p>
          </div>
        )}
      </Load>
    </Modal>
  );
}

function Invoices({ reloadKey }: { reloadKey: number }) {
  const { api } = useSession();
  const state = useAsync(() => plansOf(api).invoices(), [api, reloadKey]);
  const [open, setOpen] = useState<string | null>(null);
  const columns: Column<InvoiceView>[] = [
    {
      key: 'number',
      header: t('app.plan.invoices.number'),
      render: (i) => (
        <button
          type="button"
          className="fw-plan-link"
          data-testid={`plan-invoice-open-${i.number}`}
          aria-label={t('app.plan.invoices.open', { number: i.number })}
          onClick={() => setOpen(i.id)}
        >
          {i.number}
        </button>
      ),
    },
    { key: 'date', header: t('app.plan.invoices.date'), render: (i) => formatDate(i.issuedAt) },
    { key: 'what', header: t('app.plan.invoices.what'), render: (i) => planState('invoice_kind', i.kind) },
    { key: 'period', header: t('app.plan.invoices.period'), render: periodText },
    {
      key: 'total',
      header: t('app.plan.invoices.total'),
      align: 'end',
      render: (i) => (
        <span className="og-money" data-mask="">
          {money(i.totalMinor, i.currency)}
        </span>
      ),
    },
    { key: 'state', header: t('app.plan.invoices.state'), render: (i) => <InvoiceState_ invoice={i} /> },
  ];
  return (
    <Card title={t('app.plan.invoices.title')} data-testid="plan-invoices">
      <Load state={state} label="invoices">
        {(items) => (
          <Table
            caption={t('app.plan.invoices.title')}
            hideCaption
            columns={columns}
            rows={items}
            rowKey={(i) => i.id}
            empty={t('app.plan.invoices.empty')}
          />
        )}
      </Load>
      {open && <InvoiceDialog id={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Compare({
  s,
  catalogue,
  onChoose,
}: {
  s: Subscription;
  catalogue: Catalogue;
  onChoose(request: ChangeRequest): void;
}) {
  const offered = catalogue.terms.map((x) => x.months);
  const [months, setMonths] = useState(offered.includes(s.termMonths) ? s.termMonths : (offered[0] ?? 1));
  const plans = [...catalogue.plans].sort((a, b) => a.rank - b.rank);
  return (
    <Card title={t('app.plan.compare.title')} data-testid="plan-compare">
      {offered.length > 1 && (
        <FilterChips
          label={t('app.plan.compare.term_label')}
          testId="plan-term"
          value={String(months)}
          onChange={(id) => setMonths(Number(id))}
          options={offered.map((m) => ({ id: String(m), label: termLabel(m) }))}
        />
      )}
      <ul className="fw-plans">
        {plans.map((p) => (
          <PlanColumn key={p.key} plan={p} catalogue={catalogue} months={months} s={s} onChoose={onChoose} />
        ))}
      </ul>
    </Card>
  );
}

/**
 * OG-106 Plan and billing (`/settings/plan`): the company's plan and next charge, use against the plan's allowances,
 * the plans side by side, add-ons and invoices. An owner (`canManage`) changes things; everyone else reads. A brand
 * that sells no plans has no such page: the path lands on Home without an error.
 */
export function PlanScreen() {
  const { api } = useSession();
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const state = useAsync(() => plansOf(api).subscription(), [api, reload]);
  const [changed, setChanged] = useState<Subscription | null>(null);
  const [n, setN] = useState(0);
  const [stale, setStale] = useState<string | null>(null);
  /** G-630: the fee schedule changed: read the plan and the plans again, and show the new schedule. */
  const onStale = (message: string) => {
    setChange(null);
    setChanged(null);
    setStale(message);
    setReload((x) => x + 1);
    setN((x) => x + 1);
  };
  const catalogue = useAsync(() => plansOf(api).catalogue(), [api, n]);
  const [change, setChange] = useState<{ request: ChangeRequest; cancel: boolean } | null>(null);
  const [addOn, setAddOn] = useState<AddOnAsk | null>(null);
  const loaded = state.status === 'success' ? state.data : null;
  useEffect(() => {
    if (loaded) setSubscription(loaded);
  }, [loaded]);
  if (state.status === 'error' && plansNotOffered(state.error)) return <Navigate to="/" replace />;
  const apply = (s: Subscription, message: string) => {
    setStale(null);
    setChanged(s);
    setSubscription(s);
    setN((x) => x + 1);
    setChange(null);
    setAddOn(null);
    toast.show(message, 'success');
  };
  const planName = (key: string) =>
    (catalogue.status === 'success' ? catalogue.data.plans.find((p) => p.key === key)?.name : null) ?? key;
  /** The plan a cancel moves to: the catalogue's `fallbackPlan`, else (an older core) the lowest plan that costs nothing. */
  const fallback =
    catalogue.status === 'success'
      ? ((catalogue.data.fallbackPlan
          ? catalogue.data.plans.find((p) => p.key === catalogue.data.fallbackPlan)
          : undefined) ??
        [...catalogue.data.plans].sort((a, b) => a.rank - b.rank).find((p) => p.monthlyPriceMinor === 0))
      : undefined;
  return (
    <>
      <PageHeader title={t('app.plan.title')} subtitle={t('app.plan.subtitle')} />
      <Load state={state} label="plan">
        {(first) => {
          const s = changed ?? first;
          return (
            <div className="fw-stack fw-plan-page" data-testid="plan-page">
              {stale && (
                <div data-testid="plan-stale" role="status">
                  <Notice status="info">
                    {stale} {t('app.plan.stale')}
                  </Notice>
                </div>
              )}
              <GraceNotice s={s} />
              <CurrentPlan
                s={s}
                onKeep={async () => apply(await plansOf(api).keepPlan(), t('app.plan.pending.kept'))}
                onCancel={
                  fallback
                    ? () =>
                        setChange({
                          request: { planKey: fallback.key, termMonths: 1, cancel: true },
                          cancel: true,
                        })
                    : undefined
                }
              />
              <PlanFees
                s={s}
                planName={planName}
                addOnName={(key) =>
                  (catalogue.status === 'success'
                    ? catalogue.data.addOns.find((a) => a.key === key)?.name
                    : null) ?? key
                }
                onChanged={(next) => apply(next, t('app.plan.fees.withdrawn'))}
              />
              <Proposals
                s={s}
                catalogueVersion={
                  catalogue.status === 'success' ? catalogue.data.catalogueVersion : undefined
                }
                planName={planName}
                reloadKey={n}
                onStale={onStale}
              />
              <Card title={t('app.plan.usage.title')} data-testid="plan-usage">
                {s.usage.length ? (
                  <ul className="fw-usages">
                    {s.usage.map((u) => (
                      <UsageBar key={u.allowance} u={u} currency={s.currency} />
                    ))}
                  </ul>
                ) : (
                  <p className="fw-hint">{t('app.plan.usage.none')}</p>
                )}
              </Card>
              {catalogue.status === 'loading' ? (
                <Skeleton label={t('app.common.loading.plans')} />
              ) : (
                <Load state={catalogue} label="plans">
                  {(c) => (
                    <>
                      <Compare
                        s={s}
                        catalogue={c}
                        onChoose={(request) =>
                          setChange({
                            request: { ...request, catalogueVersion: c.catalogueVersion },
                            cancel: false,
                          })
                        }
                      />
                      <AddOns s={s} catalogue={c} onAsk={setAddOn} />
                    </>
                  )}
                </Load>
              )}
              <Invoices reloadKey={n} />
              {change && (
                <ChangeDialog
                  request={change.request}
                  planName={planName(change.request.planKey)}
                  currency={s.currency}
                  cancel={change.cancel}
                  onClose={() => setChange(null)}
                  onStale={onStale}
                  onDone={(next, pendingPayment) =>
                    apply(
                      next,
                      pendingPayment
                        ? t('app.plan.preview.done_pending_payment')
                        : change.cancel && next.pendingChange
                          ? t('app.plan.cancel.done')
                          : next.pendingChange
                            ? t('app.plan.preview.done_later')
                            : t('app.plan.preview.done'),
                    )
                  }
                />
              )}
              {addOn && (
                <AddOnDialog
                  ask={addOn}
                  s={s}
                  onClose={() => setAddOn(null)}
                  onDone={(next) =>
                    apply(next, 'add' in addOn ? t('app.plan.addons.added') : t('app.plan.addons.removed'))
                  }
                />
              )}
            </div>
          );
        }}
      </Load>
    </>
  );
}
