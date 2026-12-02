import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import './payments.css';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Permission } from '../api/client';
import { errorText } from '../api/errors';
import type { Account, Payment, Recipient } from '../api/types';
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  Field,
  Input,
  KeyValue,
  Notice,
  PageHeader,
  StatusChip,
  TextArea,
} from '@ongem/design-system';
import { Select } from '../lib/Select';
import { Modal, Skeleton } from '../lib/ui';
import { decimalToMinor, formatDate, formatMinor, minorToDecimal } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { paymentLabel } from '../lib/states';
import { useDrafts } from '../assistant/drafts';
import { t } from '../i18n';
import { REGION_CONFIG } from '../region';
import { useSession } from '../session';
import {
  AcctLast4,
  Amt,
  currencyPrefix,
  Drawer,
  FilterChips,
  Load,
  PrefixedInput,
  stateStatus,
} from './common';
import { formatDay, frequencyText } from '../lib/schedule';
import { dateLocale } from '../i18n';
import { Schedules } from './Schedules';
import { TopUp } from './TopUp';
import { RecipientsScreen } from './Recipients';
import { useFxFeatures } from './fxCommon';
import { featureOn, movementsOn, useFeatures } from '../lib/features';
import { InternationalRecipients } from './InternationalRecipients';
import { MovementDetail, MovementsList, movementKind } from './Movements';
import { ConvertScreen } from './Convert';
import { SendAbroadScreen } from './SendAbroad';

/** Payments per page on the list (UX-16): the list stays short and the form beside it stays in view. */
export const PAYMENTS_PAGE = 10;

/** Who a payment goes to, for lists (OG-035 R4): the recipient, an own account, or Top-up. */
export function payeeName(p: Payment, accounts: Account[], recipients: Recipient[]) {
  if (p.fundingSourceId) {
    const a = accounts.find((x) => x.id === p.fromAccountId);
    return a ? t('app.payments.to.topup_to', { account: a.name }) : t('app.payments.kind.topup');
  }
  if (p.toAccountId) {
    const a = accounts.find((x) => x.id === p.toAccountId);
    return a ? `${a.name}` : t('app.payments.to.your_account');
  }
  return recipients.find((r) => r.id === p.recipientId)?.name ?? t('app.payments.to.recipient');
}

/**
 * Where the payment is, in words (SL1-15): sending, sent with the bank's reference, or settled. A payment waiting for
 * approval names who approves it (Q-091): OnGem when nobody else in the company can.
 */
export function paymentStatusLine(
  state: string,
  bankReference?: string | null,
  approvalBy?: Payment['approvalBy'],
): string {
  switch (state.toUpperCase()) {
    case 'PENDING_APPROVAL':
      return approvalBy === 'ONGEM'
        ? t('app.payments.status_line.pending_approval_ongem')
        : t('app.payments.status_line.pending_approval');
    case 'REJECTED':
      return t('app.payments.status_line.rejected');
    case 'DRAFT':
    case 'PRECHECKED':
      return t('app.payments.status_line.sending');
    case 'SUBMITTED':
    case 'SENT':
    case 'BANK_REVIEW':
      // FA-035: the bank's own reference is an internal id; the founder reads where the payment is.
      void bankReference;
      return t('app.payments.status_line.sent');
    case 'SETTLED':
      return t('app.payments.status_line.settled');
    default:
      return paymentLabel(state);
  }
}

/** Approve or decline a payment waiting for a second person (G-40 top-ups, wires); the maker is refused by the API. */
function Approval({
  id,
  onDone,
  extra,
  size,
  testPrefix = '',
}: {
  id: string;
  onDone(): void;
  /** Shown first in the button row (the hub's Details). */
  extra?: ReactNode;
  size?: 'sm' | 'md';
  /** Prefix of the buttons' test ids, so the hub's buttons differ from the details'. */
  testPrefix?: string;
}) {
  const { api } = useSession();
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reasonTooLong = reason.trim().length > DECLINE_REASON_MAX;
  const inFlight = useRef(false);
  const act = async (f: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await f();
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      {error && <Notice status="failure">{error}</Notice>}
      {/* FA-037: Decline says what it does before it does it. */}
      <Modal
        open={declining}
        title={t('app.payments.decline_confirm.title')}
        onClose={() => setDeclining(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeclining(false)}>
              {t('app.common.cancel')}
            </Button>
            <Button
              variant="danger"
              data-testid={`${testPrefix}payment-reject-confirm`}
              disabled={reasonTooLong}
              onClick={() => {
                setDeclining(false);
                const why = reason.trim().replace(/\s+/g, ' ');
                void act(() => (why ? api.rejectPayment(id, why) : api.rejectPayment(id)));
              }}
            >
              {t('app.payments.decline')}
            </Button>
          </>
        }
      >
        <p>{t('app.payments.decline_confirm.text')}</p>
        {/* FA-037: an optional reason the person who asked for the payment sees. */}
        <Field
          label={t('app.payments.decline_reason.label')}
          hint={t('app.payments.decline_reason.hint')}
          error={reasonTooLong ? t('app.payments.decline_reason.too_long') : undefined}
        >
          <TextArea
            data-testid="payment-reject-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </Modal>
      <div className="fw-actions fw-approval__actions">
        {extra}
        <Button
          variant="secondary"
          size={size}
          data-testid={`${testPrefix}payment-reject`}
          disabled={busy}
          onClick={() => setDeclining(true)}
        >
          {t('app.payments.decline')}
        </Button>
        <Button
          size={size}
          data-testid={`${testPrefix}payment-approve`}
          disabled={busy}
          onClick={() => void act(() => api.approvePayment(id))}
        >
          {t('app.payments.approve')}
        </Button>
      </div>
    </>
  );
}

/** FA-037: ongem-core keeps a decline reason of up to 280 characters. */
export const DECLINE_REASON_MAX = 280;

/** FA-034: the states a payment has a receipt in (it has left or is leaving), as ongem-core answers. */
export const RECEIPT_STATES = new Set([
  'PRECHECKED',
  'SUBMITTED',
  'SENT',
  'BANK_REVIEW',
  'SETTLED',
  'RETURNED',
]);

/** FA-034: downloads the payment's PDF receipt and saves it under its own name; the bytes are never kept. */
function ReceiptButton({ id }: { id: string }) {
  const { api } = useSession();
  const [phase, setPhase] = useState<'idle' | 'busy' | 'ready' | 'failed'>('idle');
  const download = async () => {
    setPhase('busy');
    try {
      const blob = await api.paymentReceipt(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `payment-receipt-${id}.pdf`;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPhase('ready');
    } catch {
      setPhase('failed');
    }
  };
  return (
    <>
      <Button
        variant="secondary"
        data-testid="payment-receipt"
        disabled={phase === 'busy'}
        onClick={() => void download()}
      >
        {phase === 'busy' ? t('app.payments.receipt.preparing') : t('app.payments.receipt.download')}
      </Button>
      <span role="status" className="og-visually-hidden" data-testid="payment-receipt-status">
        {phase === 'ready' ? t('app.payments.receipt.ready') : ''}
      </span>
      {phase === 'failed' && (
        <Notice status="failure">
          <span data-testid="payment-receipt-error">{t('app.payments.receipt.error')}</span>
        </Notice>
      )}
    </>
  );
}

/** What a payment is, for its title: a top-up, a transfer between own accounts or a payment (R-UX-4). */
export function paymentKind(p: {
  fundingSourceId?: string | null;
  toAccountId?: string | null;
  toCompanyId?: string | null;
}): string {
  return p.fundingSourceId
    ? t('app.payments.kind.topup')
    : p.toCompanyId
      ? t('app.payments.detail.company_transfer')
      : p.toAccountId
        ? t('app.payments.kind.transfer')
        : t('app.payments.kind.payment');
}

/** How a payment travels, in words, never a rail code (FA-035): the method and when it arrives. */
export function paymentMethod(p: Payment): string {
  if (p.fundingSourceId) return REGION_CONFIG.topUpRail;
  if (p.toCompanyId) return t('app.payments.detail.company_transfer');
  if (p.toAccountId) return t('app.payments.review.internal_now');
  return REGION_CONFIG.rails.find((r) => r.rail === p.rail)?.how ?? REGION_CONFIG.paymentRail(p.rail);
}

/** The timeline without repeats (FA-035): consecutive steps that read the same are one step, at its first time. */
export function timelineSteps(timeline: Payment['timeline']): { label: string; at: string }[] {
  const out: { label: string; at: string }[] = [];
  for (const step of timeline) {
    const label = paymentLabel(step.to);
    if (out[out.length - 1]?.label !== label) out.push({ label, at: step.at });
  }
  return out;
}

/** A payment's title: "Payment to Acme Supplies LLC", a transfer or a top-up to an account (FA-035). */
export function paymentTitle(p: Payment, payee: string): string {
  return p.fundingSourceId
    ? t('app.payments.detail.title_topup', { payee })
    : p.toAccountId
      ? t('app.payments.detail.title_transfer', { payee })
      : t('app.payments.detail.title_payment', { payee });
}

/**
 * A payment's details in the side sheet over the Payments hub (design v7): who, the amount and where it is, the approval
 * or receipt, the progress and the facts. `onChanged` tells the hub that an approval changed the payment.
 */
export function PaymentDetail({
  id,
  justSent = false,
  onClose,
  onChanged,
}: {
  id: string;
  justSent?: boolean;
  onClose(): void;
  onChanged?(): void;
}) {
  const { api, can } = useSession();
  const navigate = useNavigate();
  const [n, setN] = useState(0);
  const payment = useAsync(() => api.payment(id), [api, id, n]);
  const accounts = useAsync(() => api.accounts(), [api]);
  const recipients = useAsync(() => api.recipients().catch(() => []), [api]);
  const accs = accounts.status === 'success' ? accounts.data : [];
  const recs = recipients.status === 'success' ? recipients.data : [];
  const loaded = payment.status === 'success' ? payment.data : null;
  const titleOf = (p: Payment) =>
    paymentTitle(
      p,
      p.fundingSourceId
        ? (accs.find((a) => a.id === p.fromAccountId)?.name ?? t('app.payments.to.your_account'))
        : payeeName(p, accs, recs),
    );
  const title = loaded ? titleOf(loaded) : null;
  // FA-035: the browser tab names the payment, not the list.
  useEffect(() => {
    if (title) document.title = t('app.nav.document_title', { page: title });
  }, [title]);
  return (
    <Drawer
      title={title ? <span data-testid="payment-kind">{title}</span> : t('app.payments.detail.details')}
      onClose={onClose}
      testId="payment-drawer"
    >
      <Load state={payment} label={t('app.payments.loading.payment')}>
        {(p) => {
          const payee = payeeName(p, accs, recs);
          const from = accs.find((a) => a.id === (p.fundingSourceId ? undefined : p.fromAccountId));
          const steps = timelineSteps(p.timeline);
          return (
            <>
              {justSent && (
                // FA-034: a confirmation after sending: what left, to whom, from where and when it arrives.
                <section className="fw-sent" data-testid="payment-sent" aria-labelledby="payment-sent-title">
                  <span className="fw-sent__mark" aria-hidden="true">
                    <Icon name="check" size="lg" />
                  </span>
                  <h3 id="payment-sent-title" className="fw-sent__title">
                    {p.state === 'PENDING_APPROVAL'
                      ? t('app.payments.sent.waiting_title')
                      : t('app.payments.sent.title')}
                  </h3>
                  <p className="og-money fw-sent__amount" data-mask="">
                    {formatMinor(p.amount)}
                  </p>
                  <p className="fw-sent__to">{t('app.payments.sent.to', { payee })}</p>
                  <div className="fw-actions fw-sent__actions">
                    <Button data-testid="payment-send-another" onClick={() => navigate('/payments/new')}>
                      {t('app.payments.sent.another')}
                    </Button>
                    <Button
                      variant="secondary"
                      data-testid="payment-print"
                      onClick={() => typeof window.print === 'function' && window.print()}
                    >
                      {t('app.payments.sent.print')}
                    </Button>
                    {RECEIPT_STATES.has(p.state) && <ReceiptButton id={p.id} />}
                  </div>
                </section>
              )}
              <div className="fw-pd" data-testid="payment-detail">
                <div className="fw-pd__who">
                  <PayTile p={p} />
                  <div className="fw-ncard__text">
                    <span className="fw-ncard__name">{payee}</span>
                    <span className="fw-ncard__sub">
                      {paymentMethod(p)}
                      {p.createdAt ? ` · ${formatDate(p.createdAt)}` : ''}
                    </span>
                  </div>
                </div>
                <div className="fw-pd__status">
                  <p className="fw-pd__amount og-money" data-mask="">
                    {formatMinor(p.amount)}
                  </p>
                  <StatusChip status={stateStatus(p.state)}>{paymentLabel(p.state)}</StatusChip>
                  <p role="status" data-testid="payment-status-line">
                    {paymentStatusLine(p.state, p.providerReference, p.approvalBy)}
                  </p>
                  {p.state === 'REJECTED' && p.declinedBy && (
                    <p data-testid="payment-declined-by">
                      {t('app.payments.detail.declined_by', { name: p.declinedBy })}
                    </p>
                  )}
                </div>
                {p.state === 'PENDING_APPROVAL' &&
                  p.approvalBy !== 'ONGEM' &&
                  can(Permission.PAYMENT_APPROVE) && (
                    <Approval
                      id={p.id}
                      onDone={() => {
                        setN((x) => x + 1);
                        onChanged?.();
                      }}
                    />
                  )}
                {!justSent && RECEIPT_STATES.has(p.state) && (
                  <div className="fw-actions">
                    <ReceiptButton id={p.id} />
                  </div>
                )}
                <section aria-labelledby={`pd-progress-${p.id}`}>
                  <h3 id={`pd-progress-${p.id}`} className="fw-pd__eyebrow">
                    {t('app.payments.detail.progress')}
                  </h3>
                  <ol
                    className="fw-tl"
                    aria-label={t('app.payments.detail.timeline')}
                    data-testid="payment-timeline"
                  >
                    {steps.map((step, i) => (
                      <li
                        key={i}
                        className={i === steps.length - 1 ? 'fw-tl__item is-current' : 'fw-tl__item'}
                      >
                        <span className="fw-tl__dot" aria-hidden="true" />
                        <span>
                          <span className="fw-tl__label">{step.label}</span>
                          <span className="fw-tl__date">{formatDate(step.at, { time: true })}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
                <section aria-labelledby={`pd-facts-${p.id}`}>
                  <h3 id={`pd-facts-${p.id}`} className="fw-pd__eyebrow">
                    {t('app.payments.detail.details')}
                  </h3>
                  <KeyValue
                    items={[
                      {
                        label: t('app.payments.detail.status'),
                        value: paymentLabel(p.state),
                      },
                      {
                        label: t('app.payments.review.to'),
                        value: <span data-testid="payment-to">{payee}</span>,
                      },
                      ...(from
                        ? [
                            {
                              label: t('app.payments.review.from'),
                              value: (
                                <span data-testid="payment-from-account">
                                  {from.name} <AcctLast4 value={from.last4} />
                                </span>
                              ),
                            },
                          ]
                        : []),
                      {
                        label: t('app.payments.detail.method'),
                        value: <span data-testid="payment-method">{paymentMethod(p)}</span>,
                      },
                      {
                        label: t('app.payments.detail.reference'),
                        value: p.reference ?? t('app.payments.detail.none'),
                      },
                      ...(p.requestedBy
                        ? [
                            {
                              label: t('app.payments.detail.requested_by'),
                              value: <span data-testid="payment-requested-by">{p.requestedBy}</span>,
                            },
                          ]
                        : []),
                      ...(p.state === 'REJECTED' && p.declineReason
                        ? [
                            {
                              label: t('app.payments.detail.decline_reason'),
                              value: <span data-testid="payment-decline-reason">{p.declineReason}</span>,
                            },
                          ]
                        : []),
                      ...(p.state === 'RETURNED'
                        ? [
                            {
                              label: t('app.payments.detail.returned'),
                              value: (
                                <span data-testid="return-code">
                                  {`${p.returnCode ?? ''} ${p.returnReason ?? ''}`.trim()}
                                </span>
                              ),
                            },
                          ]
                        : []),
                    ]}
                  />
                </section>
              </div>
            </>
          );
        }}
      </Load>
    </Drawer>
  );
}

/** New payment: an ACH to a recipient or a transfer between own accounts; review, then send with step-up (OG-030 R4). */
export function NewPayment() {
  const { api, companies, currentCompanyId } = useSession();
  const drafts = useDrafts();
  const navigate = useNavigate();
  const [q] = useSearchParams();
  const accounts = useAsync(() => api.accounts(), [api]);
  const recipients = useAsync(() => api.recipients(), [api]);
  const rails = REGION_CONFIG.rails;
  const railValue = (r: (typeof rails)[number]) => r.rail.toLowerCase();
  const [kind, setKind] = useState(q.get('kind') === 'internal' ? 'internal' : railValue(rails[0]!));
  // OG-023 R11: the person's other ACTIVE companies in this region, whose accounts can take a transfer.
  const others = companies.filter(
    (m) =>
      m.companyId !== currentCompanyId &&
      (m.region ?? api.region) === api.region &&
      (m.companyState ?? 'ACTIVE') === 'ACTIVE',
  );
  const othersKey = others.map((m) => m.companyId).join(',');
  const companyAccounts = useAsync(
    async () =>
      kind !== 'company'
        ? []
        : (
            await Promise.all(
              others.map(async (c) =>
                (await api.forCompany(c.companyId).accounts())
                  .filter((a) => a.status === 'ACTIVE')
                  .map((a) => ({ company: c.companyName ?? t('app.shell.company'), account: a })),
              ),
            )
          ).flat(),
    [api, othersKey, kind],
  );
  const [toCompanyAccount, setToCompanyAccount] = useState('');
  const [from, setFrom] = useState(q.get('from') ?? '');
  const [toAccount, setToAccount] = useState(q.get('to') ?? '');
  const [recipient, setRecipient] = useState(q.get('recipient') ?? '');
  const [amount, setAmount] = useState(() => {
    const m = Number(q.get('amount'));
    return Number.isSafeInteger(m) && m > 0
      ? minorToDecimal({ amountMinor: m, currency: REGION_CONFIG.currency })
      : '';
  });
  const [reference, setReference] = useState(q.get('ref') ?? '');
  const [review, setReview] = useState(false);
  // FA-036: Review is always offered; pressing it with something missing says what.
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The payment created for this review: a retry after a failed send sends it again, never a second payment.
  const created = useRef<Payment | null>(null);
  const inFlight = useRef(false);
  if (accounts.status !== 'success' || recipients.status !== 'success') {
    return (
      <Load
        state={accounts.status !== 'success' ? accounts : (recipients as never)}
        label={t('app.payments.loading.accounts')}
      >
        {() => null}
      </Load>
    );
  }
  // Money moves only from and to an ACTIVE account (the API also sends OPENING, FROZEN, RESTRICTED, CLOSING, CLOSED).
  const accs = accounts.data.filter((a) => a.status === 'ACTIVE');
  // A prefilled value (from a draft or a link) counts only when it is one of the options on screen.
  const fromId = accs.some((a) => a.id === from) ? from : accs[0]?.id || '';
  const minor = decimalToMinor(amount, REGION_CONFIG.currency);
  // ongem-core refuses only a BLOCKED payee: a new recipient stays PENDING until the bank checks it on the first payment,
  // so holding payments to CLEAR ones only would leave every new recipient unpayable.
  const payable = recipients.data.filter((r) => r.screening !== 'BLOCKED');
  const toId = accs.some((a) => a.id === toAccount && a.id !== fromId) ? toAccount : '';
  const recipientId = payable.some((r) => r.id === recipient) ? recipient : '';
  const fromCurrency = accs.find((a) => a.id === fromId)?.currency;
  const destinations =
    companyAccounts.status === 'success'
      ? companyAccounts.data.filter((d) => !fromCurrency || d.account.currency === fromCurrency)
      : [];
  const destination = destinations.find((d) => d.account.id === toCompanyAccount);
  const companyToId = destination?.account.id ?? '';
  const destinationLabel = (d: (typeof destinations)[number]) =>
    t('app.payments.form.company_account', { company: d.company, name: d.account.name });
  const target = kind === 'internal' ? toId : kind === 'company' ? companyToId : recipientId;
  // FA-031: the From account's available balance shows under it, and an amount over it is refused before Review.
  const fromAvailable = accs.find((a) => a.id === fromId)?.balance?.available ?? null;
  const overBalance = Boolean(minor && fromAvailable && minor > fromAvailable.amountMinor);
  const valid = Boolean(fromId && target && minor && !overBalance);
  const rail = rails.find((r) => railValue(r) === kind) ?? rails[0]!;
  const send = async () => {
    if (!minor || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const draft =
        created.current ??
        (await api.createPayment({
          fromAccountId: fromId,
          rail: kind === 'internal' ? 'BOOK' : kind === 'company' ? 'INTERNAL' : rail.rail,
          achTiming: kind === 'internal' || kind === 'company' ? null : (rail.achTiming ?? null),
          recipientId: kind === 'internal' || kind === 'company' ? null : recipientId,
          toAccountId: kind === 'internal' ? toId : kind === 'company' ? companyToId : null,
          amountMinor: minor,
          currency: REGION_CONFIG.currency,
          reference: reference.trim() || null,
        }));
      created.current = draft;
      const sent = await api.sendPayment(draft.id);
      created.current = null;
      await drafts.done(['PAYMENT', 'INTERNAL_TRANSFER'], sent.id, {
        fromAccountId: fromId,
        amountMinor: minor,
        ...(kind === 'internal'
          ? { toAccountId: toId }
          : kind === 'company'
            ? { toAccountId: companyToId }
            : { recipientId }),
      });
      navigate(`/payments/${sent.id}?sent=1`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const change = () => {
    created.current = null;
    setReview(false);
  };
  if (review && minor) {
    const fromA = accs.find((a) => a.id === fromId);
    return (
      <Card title={t('app.payments.review.title')} data-testid="payment-review">
        <KeyValue
          items={[
            {
              label: t('app.payments.review.amount'),
              value: (
                <span data-mask="">
                  {formatMinor({ amountMinor: minor, currency: REGION_CONFIG.currency })}
                </span>
              ),
            },
            {
              label: t('app.payments.review.from'),
              value: (
                <>
                  {fromA?.name} <AcctLast4 value={fromA?.last4} />
                </>
              ),
            },
            {
              label: t('app.payments.review.to'),
              value:
                kind === 'internal'
                  ? accs.find((a) => a.id === toId)?.name
                  : kind === 'company' && destination
                    ? destinationLabel(destination)
                    : payable.find((r) => r.id === recipientId)?.name,
            },
            {
              label: t('app.payments.review.how'),
              value:
                kind === 'internal' || kind === 'company' ? t('app.payments.review.internal_now') : rail.how,
            },
          ]}
        />
        <p>{t('app.payments.review.note')}</p>
        {error && <Notice status="failure">{error}</Notice>}
        <div className="fw-actions">
          <Button variant="secondary" disabled={busy} onClick={change}>
            {t('app.payments.review.change')}
          </Button>
          <Button data-testid="payment-send" disabled={busy} onClick={() => void send()}>
            {t('app.payments.review.send')}
          </Button>
        </div>
      </Card>
    );
  }
  const missing = [
    !target && t('app.payments.form.missing.to'),
    !minor && t('app.payments.form.missing.amount'),
  ].filter(Boolean) as string[];
  const toName =
    kind === 'internal'
      ? accs.find((a) => a.id === toId)?.name
      : kind === 'company' && destination
        ? destinationLabel(destination)
        : payable.find((r) => r.id === recipientId)?.name;
  return (
    <div className="fw-send">
      <Card title={t('app.payments.form.title')} data-testid="payment-form">
        <form
          className="fw-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if (valid) setReview(true);
          }}
        >
          <Field label={t('app.payments.form.type')}>
            <Select
              data-testid="payment-kind"
              value={kind}
              onChange={setKind}
              options={[
                ...rails.map((r) => ({ value: railValue(r), label: r.option })),
                { value: 'internal', label: t('app.payments.form.internal') },
                ...(others.length
                  ? [{ value: 'company', label: t('app.payments.form.between_companies') }]
                  : []),
              ]}
            />
          </Field>
          {kind === 'company' ? (
            companyAccounts.status === 'loading' ? (
              <Skeleton label={t('app.payments.form.companies_loading')} />
            ) : companyAccounts.status === 'error' ? (
              <Notice status="failure">{errorText(companyAccounts.error)}</Notice>
            ) : (
              <Field label={t('app.payments.form.to_account')}>
                <Select
                  data-testid="payment-to-company-account"
                  value={companyToId}
                  onChange={setToCompanyAccount}
                  options={[
                    { value: '', label: t('app.payments.form.choose_account') },
                    ...destinations.map((d) => ({ value: d.account.id, label: destinationLabel(d) })),
                  ]}
                />
              </Field>
            )
          ) : kind === 'internal' ? (
            <Field label={t('app.payments.form.to_account')}>
              <Select
                data-testid="payment-to-account"
                value={toId}
                onChange={setToAccount}
                options={[
                  { value: '', label: t('app.payments.form.choose_account') },
                  ...accs.filter((a) => a.id !== fromId).map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
            </Field>
          ) : (
            <Field
              label={t('app.payments.form.recipient')}
              hint={
                !payable.length
                  ? t('app.payments.form.recipient_first')
                  : payable.some((r) => r.id === recipientId && r.screening === 'PENDING')
                    ? t('app.payments.form.recipient_pending')
                    : rail.how
              }
            >
              <Select
                data-testid="payment-recipient"
                value={recipientId}
                onChange={setRecipient}
                options={[
                  { value: '', label: t('app.payments.form.choose_recipient') },
                  ...payable.map((r) => ({ value: r.id, label: r.name })),
                ]}
              />
            </Field>
          )}
          <Field
            label={t('app.payments.review.from')}
            hint={
              fromAvailable ? (
                <span data-testid="payment-from-available" data-mask="">
                  {t('app.payments.form.available', { amount: formatMinor(fromAvailable) })}
                </span>
              ) : undefined
            }
          >
            <Select
              data-testid="payment-from"
              data-mask=""
              value={fromId}
              onChange={setFrom}
              options={accs.map((a) => ({
                value: a.id,
                label: t('app.payments.form.account_ending', { name: a.name, last4: a.last4 ?? '' }),
              }))}
            />
          </Field>
          <Field
            label={REGION_CONFIG.amountLabel}
            error={
              amount && !minor
                ? t('app.payments.form.amount_error')
                : overBalance && fromAvailable
                  ? t('app.payments.form.over_balance', { amount: formatMinor(fromAvailable) })
                  : undefined
            }
          >
            <PrefixedInput
              prefix={currencyPrefix()}
              data-testid="payment-amount"
              data-mask=""
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label={t('app.payments.form.reference')}>
            <Input
              data-testid="payment-reference"
              maxLength={80}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </Field>
          {tried && missing.length > 0 && !overBalance && (
            <p className="og-field__error" role="alert" data-testid="payment-missing">
              {t('app.payments.form.missing.intro', { items: missing.join(', ') })}
            </p>
          )}
          <div className="fw-actions">
            <Button type="submit" data-testid="payment-review-button" disabled={overBalance}>
              {t('app.payments.form.review')}
            </Button>
          </div>
        </form>
      </Card>
      {/* FA-019: a live summary beside the form on a wide screen. */}
      <aside
        className="fw-send__summary"
        aria-label={t('app.payments.summary.title')}
        data-testid="payment-summary"
      >
        <h2 className="og-card__title">{t('app.payments.summary.title')}</h2>
        <KeyValue
          items={[
            {
              label: t('app.payments.review.amount'),
              value: (
                <span data-mask="">
                  {minor
                    ? formatMinor({ amountMinor: minor, currency: REGION_CONFIG.currency })
                    : t('app.payments.summary.not_chosen')}
                </span>
              ),
            },
            { label: t('app.payments.review.to'), value: toName ?? t('app.payments.summary.not_chosen') },
            {
              label: t('app.payments.review.from'),
              value: accs.find((a) => a.id === fromId)?.name ?? t('app.payments.summary.not_chosen'),
            },
            {
              label: t('app.payments.review.how'),
              value:
                kind === 'internal' || kind === 'company' ? t('app.payments.review.internal_now') : rail.how,
            },
          ]}
        />
      </aside>
    </div>
  );
}

/** The Payments tabs (OG-035 R6), each a route; the old routes are the tab routes. */
export const PAYMENT_TABS = [
  { id: 'all', to: '/payments' },
  { id: 'send', to: '/payments/new' },
  { id: 'scheduled', to: '/payments/schedules' },
  { id: 'recipients', to: '/payments/recipients' },
  { id: 'add_money', to: '/payments/top-up' },
  { id: 'approvals', to: '/payments/approvals' },
] as const;
export type PaymentTab = (typeof PAYMENT_TABS)[number]['id'];

/** The tab a route belongs to; a payment's detail belongs to All payments. */
export function paymentTabOf(pathname: string): PaymentTab {
  const end = pathname.replace(/\/+$/, '');
  return PAYMENT_TABS.find((x) => x.id !== 'all' && end === x.to)?.id ?? 'all';
}

/** The tabs this person may open: Send needs payment:create, Add money an ACTIVE company, approvals payment:approve. */
export function visiblePaymentTabs(can: (p: string) => boolean, companyState: string) {
  // OG-101: Scheduled and Add money are features of the brand; off, their tabs do not exist.
  return PAYMENT_TABS.filter((x) =>
    x.id === 'send'
      ? can(Permission.PAYMENT_CREATE)
      : x.id === 'scheduled'
        ? can(Permission.PAYMENT_VIEW) && featureOn('scheduled_payments')
        : x.id === 'add_money'
          ? can(Permission.PAYMENT_VIEW) && companyState === 'ACTIVE' && featureOn('add_money')
          : x.id === 'approvals'
            ? can(Permission.PAYMENT_APPROVE)
            : true,
  );
}

/** FA-023: the tabs are lists only; Send and Add money are actions in the page header. */
const LIST_TABS: PaymentTab[] = ['all', 'scheduled', 'approvals', 'recipients'];
const ACTION_TABS: PaymentTab[] = ['send', 'add_money'];

/** OG-054: the International tab (movements, Convert, Send abroad) and its routes; shown when the API offers either. */
export const INTERNATIONAL_ROUTE = /^\/payments\/(international|convert|abroad|movements)(\/|$)/;

function PaymentsTabs({
  current,
  waiting,
  international,
}: {
  current: PaymentTab | 'international';
  waiting: number;
  international: boolean;
}) {
  const { can, companyState } = useSession();
  const list = useRef<HTMLUListElement>(null);
  // FA-022: the selected tab is scrolled into view on a phone.
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  const visible = visiblePaymentTabs(can, companyState);
  return (
    <nav className="fw-tabs" aria-label={t('app.payments.tabs.label')} data-testid="payments-tabs">
      <ul className="fw-tabs__list" ref={list}>
        {LIST_TABS.map((id) => visible.find((x) => x.id === id))
          .filter((x): x is (typeof PAYMENT_TABS)[number] => Boolean(x))
          .map((x) => (
            <li key={x.id}>
              <Link
                to={x.to}
                className={`fw-tabs__tab${x.id === current ? ' is-active' : ''}`}
                aria-current={x.id === current ? 'page' : undefined}
                data-testid={`payments-tab-${x.id}`}
              >
                {t(`app.payments.tabs.${x.id}`)}
                {x.id === 'approvals' && waiting > 0 && (
                  <span className="fw-tabs__count" data-testid="approvals-count">
                    {waiting}
                  </span>
                )}
              </Link>
            </li>
          ))}
        {international && (
          <li>
            <Link
              to="/payments/international"
              className={`fw-tabs__tab${current === 'international' ? ' is-active' : ''}`}
              aria-current={current === 'international' ? 'page' : undefined}
              data-testid="payments-tab-international"
            >
              {t('app.payments.tabs.international')}
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}

function PaymentsActions({ current }: { current: PaymentTab | 'international' }) {
  const { can, companyState } = useSession();
  const visible = visiblePaymentTabs(can, companyState);
  return (
    <>
      {ACTION_TABS.map((id) => visible.find((x) => x.id === id))
        .filter((x): x is (typeof PAYMENT_TABS)[number] => Boolean(x))
        .map((x) => (
          <Link
            key={x.id}
            to={x.to}
            className={`og-btn og-btn--md ${x.id === 'send' ? 'og-btn--primary' : 'og-btn--secondary'}`}
            aria-current={x.id === current ? 'page' : undefined}
            data-testid={`payments-tab-${x.id}`}
          >
            {t(`app.payments.tabs.${x.id}`)}
          </Link>
        ))}
    </>
  );
}

/** Payments waiting for a second person (OG-035 R6), each with Approve and Decline; OnGem's own approvals are left out. */
export function Approvals() {
  const { api } = useSession();
  const navigate = useNavigate();
  const [n, setN] = useState(0);
  const list = useAsync(() => api.payments(null, 100), [api, n]);
  const accounts = useAsync(() => api.accounts(), [api]);
  const recipients = useAsync(() => api.recipients(), [api]);
  const accs = accounts.status === 'success' ? accounts.data : [];
  const recs = recipients.status === 'success' ? recipients.data : [];
  // OG-054: international movements waiting for a second person, beside the payments; none when the API has none.
  const movements = useAsync(
    () =>
      typeof api.movements === 'function'
        ? api.movements().then(
            (ms) => ms.filter((m) => m.state === 'PENDING_APPROVAL'),
            () => [],
          )
        : Promise.resolve([]),
    [api],
  );
  const waitingAbroad = movements.status === 'success' ? movements.data : [];
  return (
    <>
      {waitingAbroad.length > 0 && (
        <ul className="fw-list" data-testid="approvals-movements">
          {waitingAbroad.map((m) => (
            <li key={m.id}>
              <button
                className="fw-row"
                data-testid={`approval-movement-${m.id}`}
                onClick={() => navigate(`/payments/movements/${m.id}`)}
              >
                <span className="fw-row__main">
                  <strong>{movementKind(m)}</strong>
                  <span className="fw-row__sub">{m.reference ?? formatDate(m.createdAt)}</span>
                </span>
                <span className="og-money" data-mask="">
                  {formatMinor(m.deliver)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Load state={list} label="payments">
        {(page) => {
          const waiting = page.items.filter(
            (p) => p.state === 'PENDING_APPROVAL' && p.approvalBy !== 'ONGEM',
          );
          return waiting.length ? (
            <ul className="fw-cards fw-cards--page" data-testid="approvals-list">
              {waiting.map((p) => (
                <li key={p.id} className="fw-ncard fw-approval" data-testid={`approval-${p.id}`}>
                  <button className="fw-ncard__open" onClick={() => navigate(`/payments/${p.id}`)}>
                    <Avatar name={payeeName(p, accs, recs)} tone="soft" />
                    <span className="fw-ncard__text">
                      <span className="fw-ncard__name">{payeeName(p, accs, recs)}</span>
                      <span className="fw-ncard__sub">{p.reference ?? paymentKind(p)}</span>
                      {/* FA-037: from which account and when it was asked for. */}
                      {p.requestedBy && (
                        <span className="fw-ncard__sub" data-testid={`approval-requested-by-${p.id}`}>
                          {t('app.payments.requested_by', { name: p.requestedBy })}
                        </span>
                      )}
                      <span className="fw-ncard__sub" data-testid={`approval-from-${p.id}`}>
                        {t('app.payments.approvals.from_on', {
                          account:
                            accs.find((a) => a.id === p.fromAccountId)?.name ??
                            t('app.payments.to.your_account'),
                          date: p.createdAt ? formatDate(p.createdAt) : '',
                        })}
                      </span>
                    </span>
                    <span className="fw-ncard__amount">
                      <Amt value={p.amount} />
                    </span>
                  </button>
                  <Approval id={p.id} size="sm" onDone={() => setN((x) => x + 1)} />
                </li>
              ))}
            </ul>
          ) : (
            waitingAbroad.length === 0 && (
              <EmptyState title={t('app.payments.approvals.empty.title')}>
                {t('app.payments.approvals.empty.text')}
              </EmptyState>
            )
          );
        }}
      </Load>
    </>
  );
}

export function PaymentsScreen() {
  const { api, can } = useSession();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const intl = INTERNATIONAL_ROUTE.test(location.pathname);
  const tab = paymentTabOf(location.pathname);
  const { movementId } = useParams();
  const fx = useFxFeatures();
  const flags = useFeatures();
  const fxOn = fx.status === 'success' && (fx.data.abroad || fx.data.convert);
  // Cursors of the pages before the current one; the last entry is the current page's cursor (null = first page).
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1];
  // Reloaded from the first page whenever another tab was open, so a payment or top-up just made shows at once (R-UX-4).
  useEffect(() => {
    if (tab !== 'all') setCursors([null]);
  }, [tab]);
  // A change made in the details (an approval) reads the hub again.
  const [changed, setChanged] = useState(0);
  const accounts = useAsync(() => api.accounts(), [api]);
  const recipients = useAsync(() => api.recipients(), [api]);
  const accs = accounts.status === 'success' ? accounts.data : [];
  const recs = recipients.status === 'success' ? recipients.data : [];
  const approver = can(Permission.PAYMENT_APPROVE);
  const pending = useAsync(
    () => (approver ? api.payments(null, 100) : Promise.resolve(null)),
    [api, tab, id, approver, changed],
  );
  const waiting =
    pending.status === 'success' && pending.data
      ? pending.data.items.filter((p) => p.state === 'PENDING_APPROVAL' && p.approvalBy !== 'ONGEM').length
      : 0;
  const [search] = useSearchParams();
  const tabs = (
    <PaymentsTabs
      current={intl ? 'international' : tab}
      waiting={waiting}
      international={(fxOn || intl) && movementsOn(flags)}
    />
  );
  // Design v7: Recipients is a page of its own, with its own title, under the same tabs.
  if (!intl && tab === 'recipients')
    return (
      <div className="fw-tab-panel" data-testid="payments-panel-recipients">
        <RecipientsScreen tabs={tabs} />
        {fx.status === 'success' && fx.data.abroad && (
          <InternationalRecipients corridors={fx.data.corridors} />
        )}
      </div>
    );
  return (
    <>
      <PageHeader
        title={t('app.payments.title')}
        subtitle={tab === 'all' && !intl ? t('app.payments.subtitle') : undefined}
        actions={<PaymentsActions current={intl ? 'international' : tab} />}
      />
      {tabs}
      {intl ? (
        <div className="fw-tab-panel" data-testid="payments-panel-international">
          {location.pathname.startsWith('/payments/movements/') && movementId ? (
            <>
              <Button variant="ghost" className="fw-back" onClick={() => navigate('/payments/international')}>
                {t('app.fx.back_to_list')}
              </Button>
              <MovementDetail id={movementId} justSent={search.get('sent') === '1'} />
            </>
          ) : location.pathname.startsWith('/payments/convert') ? (
            can(Permission.PAYMENT_CREATE) ? (
              <ConvertScreen />
            ) : (
              <Notice status="info">{t('app.payments.role_denied')}</Notice>
            )
          ) : location.pathname.startsWith('/payments/abroad') ? (
            can(Permission.PAYMENT_CREATE) ? (
              <SendAbroadScreen />
            ) : (
              <Notice status="info">{t('app.payments.role_denied')}</Notice>
            )
          ) : (
            <MovementsList
              abroad={fx.status === 'success' && fx.data.abroad}
              convert={fx.status === 'success' && fx.data.convert}
            />
          )}
        </div>
      ) : tab === 'all' ? (
        <>
          <PaymentsHub
            changed={changed}
            accs={accs}
            recs={recs}
            onChanged={() => setChanged((x) => x + 1)}
            list={
              <PaymentsList
                id={id}
                cursors={cursors}
                setCursors={setCursors}
                cursor={cursor ?? null}
                changed={changed}
                accs={accs}
                recs={recs}
                onOpen={(pid) => navigate(`/payments/${pid}`)}
              />
            }
          />
          {id && (
            <PaymentDetail
              id={id}
              justSent={search.get('sent') === '1'}
              onClose={() => navigate('/payments')}
              onChanged={() => setChanged((x) => x + 1)}
            />
          )}
        </>
      ) : (
        <div className="fw-tab-panel" data-testid={`payments-panel-${tab}`}>
          {tab === 'scheduled' ? (
            <Schedules />
          ) : tab === 'add_money' ? (
            <TopUp />
          ) : tab === 'approvals' ? (
            can(Permission.PAYMENT_APPROVE) ? (
              <Approvals />
            ) : (
              <Notice status="info">
                <span data-testid="approvals-denied">{t('app.payments.approvals.role_denied')}</span>
              </Notice>
            )
          ) : can(Permission.PAYMENT_CREATE) ? (
            <NewPayment />
          ) : (
            <Notice status="info">{t('app.payments.role_denied')}</Notice>
          )}
        </div>
      )}
    </>
  );
}

/** The states a payment is still moving in (design v7 "on the way"). */
const IN_FLIGHT = ['PENDING_APPROVAL', 'DRAFT', 'PRECHECKED', 'SUBMITTED', 'SENT', 'BANK_REVIEW'];
/** The four stages of the hero, in order, and the states each holds. */
const STAGES = [
  { id: 'approval', icon: 'team', states: ['PENDING_APPROVAL'] },
  { id: 'checks', icon: 'lock', states: ['DRAFT', 'PRECHECKED'] },
  { id: 'bank', icon: 'bank', states: ['SUBMITTED', 'SENT', 'BANK_REVIEW'] },
  { id: 'delivered', icon: 'check', states: ['SETTLED'] },
] as const;

/** The sum of the payments in the region's currency (others are left out of a total). */
function totalOf(list: Payment[]) {
  const currency = REGION_CONFIG.currency;
  return formatMinor({
    amountMinor: list
      .filter((p) => p.amount.currency === currency)
      .reduce((s, p) => s + p.amount.amountMinor, 0),
    currency,
  });
}

/** A money text with its cents apart, so the hero can draw them lighter. */
export function splitCents(text: string): [string, string] {
  const m = /^(.*\d)([.,]\d+)(\D*)$/.exec(text);
  return m ? [m[1]!, m[2]! + m[3]!] : [text, ''];
}

/** The round mark before a payment: money out in violet, money in (a top-up) in mint. */
function PayTile({ p }: { p: Pick<Payment, 'fundingSourceId'> }) {
  return (
    <span className={`fw-tile${p.fundingSourceId ? ' fw-tile--in' : ''}`} aria-hidden="true">
      <Icon name={p.fundingSourceId ? 'arrowDownLeft' : 'arrowUpRight'} />
    </span>
  );
}

/** A panel with a title, its count and an optional link (prototype panel-h). */
function HubPanel({
  title,
  count,
  end,
  children,
  testId,
}: {
  title: string;
  count?: number;
  end?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  const hid = useId();
  return (
    <section className="fw-pp" aria-labelledby={hid} data-testid={testId}>
      <div className="fw-pp__head">
        <h2 className="fw-pp__title" id={hid}>
          {title}
          {count !== undefined && (
            <span className="fw-pp__count">
              <span aria-hidden="true">{count}</span>
              <span className="og-visually-hidden">{t('app.payments.hub.count', { count })}</span>
            </span>
          )}
        </h2>
        {end}
      </div>
      {children}
    </section>
  );
}

/** Where a payment is, as a track: the steps it has passed, the one it is on and the ones still ahead. */
function PaymentTrack({ p }: { p: Payment }) {
  const steps = timelineSteps(p.timeline);
  const s = p.state.toUpperCase();
  const ahead = [
    ...(['PENDING_APPROVAL', 'DRAFT', 'PRECHECKED'].includes(s) ? [paymentLabel('SENT')] : []),
    paymentLabel('SETTLED'),
  ].filter((l) => !steps.some((x) => x.label === l));
  const pendingTone = stateStatus(p.state) === 'pending';
  return (
    <ol className="fw-track" aria-label={t('app.payments.detail.timeline')}>
      {steps.map((step, i) => {
        const current = i === steps.length - 1;
        return (
          <li
            key={`d${i}`}
            className={`fw-track__step ${current ? `is-current${pendingTone ? ' is-pending' : ''}` : 'is-done'}`}
            aria-current={current ? 'step' : undefined}
          >
            <span className="fw-track__dot" aria-hidden="true" />
            <span className="fw-track__label">{step.label}</span>
            <span className="fw-track__time">{formatDate(step.at, { time: true })}</span>
          </li>
        );
      })}
      {ahead.map((label) => (
        <li key={label} className="fw-track__step">
          <span className="fw-track__dot" aria-hidden="true" />
          <span className="fw-track__label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** A schedule's next date as a calendar tile: the month in the reader's language, the day in Latin digits. */
function CalTile({ day }: { day?: string | null }) {
  if (!day) return null;
  const d = new Date(`${day}T12:00:00Z`);
  return (
    <span className="fw-cal" aria-hidden="true">
      <span className="fw-cal__month">
        {d.toLocaleDateString(dateLocale(), { month: 'short', timeZone: 'UTC' })}
      </span>
      <span className="fw-cal__day">{String(d.getUTCDate())}</span>
    </span>
  );
}

/**
 * The Payments hub (design v7, the prototype's Payments): what is on the way as a navy hero with the four stages, the
 * payments that need this person, those on the way with their track, the schedules, and every payment page by page.
 */
function PaymentsHub({
  changed,
  accs,
  recs,
  list,
  onChanged,
}: {
  changed: number;
  accs: Account[];
  recs: Recipient[];
  list: ReactNode;
  onChanged(): void;
}) {
  const { api, can } = useSession();
  const recent = useAsync(() => api.payments(null, 100), [api, changed]);
  const schedulesOn = featureOn('scheduled_payments') && can(Permission.PAYMENT_VIEW);
  const schedules = useAsync(
    () => (schedulesOn ? api.schedules().catch(() => []) : Promise.resolve([])),
    [api, schedulesOn, changed],
  );
  const items = recent.status === 'success' ? recent.data.items : [];
  const approver = can(Permission.PAYMENT_APPROVE);
  const sender = can(Permission.PAYMENT_CREATE);
  const toApprove = (p: Payment) => approver && p.state === 'PENDING_APPROVAL' && p.approvalBy !== 'ONGEM';
  const needs = items.filter((p) => toApprove(p) || ['RETURNED', 'FAILED'].includes(p.state));
  const moving = items.filter((p) => IN_FLIGHT.includes(p.state) && !toApprove(p));
  const inFlight = items.filter((p) => IN_FLIGHT.includes(p.state));
  const delivered = items.filter((p) => p.state === 'SETTLED');
  const active = (schedules.status === 'success' ? schedules.data : []).filter((s) => s.state === 'ACTIVE');
  const [big, cents] = splitCents(totalOf(inFlight));
  const payee = (p: Payment) => payeeName(p, accs, recs);
  const sub = (p: Payment) =>
    [paymentMethod(p), p.reference, p.createdAt ? formatDate(p.createdAt) : null].filter(Boolean).join(' · ');

  const needCard = (p: Payment) => {
    const approval = toApprove(p);
    const tone = approval ? 'pending' : 'failure';
    const lead = approval
      ? t('app.payments.hub.approval')
      : p.state === 'FAILED'
        ? t('app.payments.hub.failed')
        : t('app.payments.hub.returned');
    const why = approval
      ? p.requestedBy
        ? t('app.payments.hub.approval_by', { name: p.requestedBy })
        : t('app.payments.hub.approval_text')
      : p.state === 'FAILED'
        ? t('app.payments.hub.failed_text')
        : p.returnReason || t('app.payments.hub.returned_text');
    const again = new URLSearchParams({
      ...(p.recipientId ? { recipient: p.recipientId } : {}),
      amount: String(p.amount.amountMinor),
      ...(p.reference ? { ref: p.reference } : {}),
    });
    return (
      <li key={p.id} className="fw-ncard" data-testid={`hub-need-${p.id}`}>
        <div className="fw-ncard__top">
          <Avatar name={payee(p)} tone="soft" />
          <div className="fw-ncard__text">
            <span className="fw-ncard__name">{payee(p)}</span>
            <span className="fw-ncard__sub">{sub(p)}</span>
          </div>
          <span className="fw-ncard__amount" data-mask="">
            {formatMinor(p.amount)}
          </span>
        </div>
        <p className={`fw-ncard__why fw-ncard__why--${tone}`}>
          <span className="fw-ncard__ico" aria-hidden="true">
            <Icon name={approval ? 'team' : 'info'} />
          </span>
          <span>
            <b>{lead}</b> {why}
          </span>
        </p>
        {approval ? (
          <Approval
            id={p.id}
            onDone={onChanged}
            size="sm"
            testPrefix="hub-"
            extra={
              <Link
                to={`/payments/${p.id}`}
                className="og-btn og-btn--sm og-btn--secondary"
                aria-label={t('app.payments.hub.details_named', { payee: payee(p) })}
              >
                {t('app.payments.hub.details')}
              </Link>
            }
          />
        ) : (
          <div className="fw-ncard__actions">
            <Link
              to={`/payments/${p.id}`}
              className="og-btn og-btn--sm og-btn--secondary"
              aria-label={t('app.payments.hub.details_named', { payee: payee(p) })}
            >
              {t('app.payments.hub.details')}
            </Link>
            {sender && p.recipientId && (
              <Link to={`/payments/new?${again.toString()}`} className="og-btn og-btn--sm og-btn--primary">
                {t('app.payments.hub.send_again')}
              </Link>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="fw-ph" data-testid="payments-hub">
      <section className="fw-hero" aria-labelledby="ph-hero-label" data-testid="payments-hero">
        <div className="fw-hero__in">
          <div>
            <h2 id="ph-hero-label" className="fw-hero__label">
              {t('app.payments.hub.on_the_way')}
            </h2>
            <p className="fw-hero__big" data-mask="" data-testid="payments-on-the-way">
              {big}
              <span className="fw-hero__cents">{cents}</span>
            </p>
            <p className="fw-hero__meta">
              {t('app.payments.hub.in_flight', { count: inFlight.length, delivered: totalOf(delivered) })}
            </p>
            <div className="fw-hero__chips">
              <span className="fw-hero__chip">
                <i className="fw-hero__dot fw-hero__dot--failure" aria-hidden="true" />
                <b>{needs.length}</b> {t('app.payments.hub.chip_need')}
              </span>
              <span className="fw-hero__chip">
                <i className="fw-hero__dot fw-hero__dot--info" aria-hidden="true" />
                <b>{moving.length}</b> {t('app.payments.hub.chip_progress')}
              </span>
              {schedulesOn && (
                <span className="fw-hero__chip">
                  <i className="fw-hero__dot fw-hero__dot--violet" aria-hidden="true" />
                  <b>{active.length}</b> {t('app.payments.hub.chip_scheduled')}
                </span>
              )}
            </div>
          </div>
          <ol className="fw-flow" aria-label={t('app.payments.hub.flow_label')}>
            {STAGES.map((g) => {
              const l = items.filter((p) => (g.states as readonly string[]).includes(p.state));
              return (
                <li key={g.id} className={`fw-flow__step${l.length ? ' is-on' : ''}`}>
                  <span className="fw-flow__icon" aria-hidden="true">
                    <Icon name={g.icon} />
                  </span>
                  <span className="fw-flow__count">{l.length}</span>
                  <span className="fw-flow__label">{t(`app.payments.hub.stage.${g.id}`)}</span>
                  <span className="fw-flow__amount" data-mask="">
                    {totalOf(l)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>
      <div className="fw-ph__grid">
        <div className="fw-ph__stack">
          <HubPanel title={t('app.payments.hub.needs_you')} count={needs.length} testId="hub-needs">
            <Load state={recent} label={t('app.payments.loading.payments')}>
              {() =>
                needs.length ? (
                  <ul className="fw-cards">{needs.map(needCard)}</ul>
                ) : (
                  <p className="fw-pp__empty">{t('app.payments.hub.needs_none')}</p>
                )
              }
            </Load>
          </HubPanel>
          <HubPanel title={t('app.payments.hub.on_the_way_title')} count={moving.length} testId="hub-moving">
            <Load state={recent} label={t('app.payments.loading.payments')}>
              {() =>
                moving.length ? (
                  <ul className="fw-cards">
                    {moving.map((p) => (
                      <li key={p.id}>
                        <Link
                          to={`/payments/${p.id}`}
                          className="fw-ncard"
                          data-testid={`hub-moving-${p.id}`}
                        >
                          <span className="fw-ncard__top">
                            <Avatar name={payee(p)} tone="soft" />
                            <span className="fw-ncard__text">
                              <span className="fw-ncard__name">{payee(p)}</span>
                              <span className="fw-ncard__sub">{sub(p)}</span>
                            </span>
                            <span className="fw-ncard__end">
                              <StatusChip status={stateStatus(p.state)}>{paymentLabel(p.state)}</StatusChip>
                              <span className="fw-ncard__amount" data-mask="">
                                {formatMinor(p.amount)}
                              </span>
                            </span>
                          </span>
                          <PaymentTrack p={p} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="fw-pp__empty">{t('app.payments.hub.none_in_progress')}</p>
                )
              }
            </Load>
          </HubPanel>
        </div>
        <div className="fw-ph__stack">
          {schedulesOn && (
            <HubPanel
              title={t('app.payments.hub.scheduled')}
              count={active.length}
              testId="hub-scheduled"
              end={
                <Link to="/payments/schedules" className="fw-pp__link">
                  {t('app.payments.hub.schedule_one')}
                </Link>
              }
            >
              <ul className="fw-cards">
                {active.map((s) => (
                  <li key={s.id}>
                    <Link to="/payments/schedules" className="fw-ncard fw-scard">
                      <CalTile day={s.nextRunOn} />
                      <span className="fw-ncard__text">
                        <span className="fw-ncard__name">
                          {recs.find((r) => r.id === s.recipientId)?.name ?? t('app.payments.to.recipient')}
                        </span>
                        <span className="fw-ncard__sub">
                          {[
                            frequencyText(s.frequency, s.interval),
                            s.nextRunOn ? t('app.payments.hub.next', { date: formatDay(s.nextRunOn) }) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="fw-ncard__amount" data-mask="">
                        {formatMinor(s.amount)}
                      </span>
                    </Link>
                  </li>
                ))}
                {sender && (
                  <li>
                    <Link to="/payments/schedules" className="fw-ncard fw-scard fw-scard--add">
                      <span className="fw-cal" aria-hidden="true">
                        <Icon name="send" />
                      </span>
                      <span className="fw-ncard__text">
                        <span className="fw-ncard__name">{t('app.payments.hub.schedule_add')}</span>
                        <span className="fw-ncard__sub">{t('app.payments.hub.schedule_add_text')}</span>
                      </span>
                    </Link>
                  </li>
                )}
              </ul>
            </HubPanel>
          )}
          <HubPanel title={t('app.payments.hub.all')} testId="hub-all">
            {list}
          </HubPanel>
        </div>
      </div>
    </div>
  );
}

function PaymentsList({
  id,
  cursors,
  setCursors,
  cursor,
  changed,
  accs,
  recs,
  onOpen,
}: {
  id?: string;
  cursors: (string | null)[];
  setCursors: (f: (x: (string | null)[]) => (string | null)[]) => void;
  cursor: string | null;
  changed: number;
  accs: Account[];
  recs: Recipient[];
  onOpen(id: string): void;
}) {
  const { api } = useSession();
  const list = useAsync(() => api.payments(cursor, PAYMENTS_PAGE), [api, cursor, changed]);
  // OG-040: a status filter over the page shown; a new page starts unfiltered.
  const [status, setStatus] = useState('all');
  useEffect(() => setStatus('all'), [cursor]);
  return (
    <Load state={list} label={t('app.payments.loading.payments')}>
      {(page) =>
        page.items.length ? (
          <>
            <div className="fw-ph__filters">
              <FilterChips
                label={t('app.payments.filter.label')}
                testId="payments-filter"
                value={status}
                onChange={setStatus}
                options={[
                  { id: 'all', label: t('app.payments.filter.all') },
                  ...[...new Set(page.items.map((p) => p.state))].map((st) => ({
                    id: st,
                    label: paymentLabel(st),
                  })),
                ]}
              />
            </div>
            <ul className="fw-arows" data-testid="payments-list">
              {page.items
                .filter((p) => status === 'all' || p.state === status)
                .map((p) => {
                  const done = p.state === 'SETTLED';
                  const voided = ['FAILED', 'REJECTED', 'CANCELLED'].includes(p.state);
                  return (
                    <li key={p.id}>
                      <button
                        className={`fw-arow${p.id === id ? ' is-active' : ''}`}
                        data-testid={`payment-${p.id}`}
                        onClick={() => onOpen(p.id)}
                      >
                        <PayTile p={p} />
                        <span className="fw-arow__text">
                          <span className="fw-arow__name">{payeeName(p, accs, recs)}</span>
                          <span className="fw-arow__sub">
                            {p.createdAt ? `${formatDate(p.createdAt)} · ` : ''}
                            {p.fundingSourceId
                              ? t('app.payments.kind.topup')
                              : p.toCompanyId
                                ? t('app.payments.detail.company_transfer')
                                : p.toAccountId
                                  ? t('app.payments.detail.internal_transfer')
                                  : REGION_CONFIG.paymentRail(p.rail)}
                          </span>
                        </span>
                        <span className={`fw-arow__end${voided ? ' is-void' : ''}`}>
                          <Amt value={p.amount} />
                          {done ? (
                            <span className="og-visually-hidden">{paymentLabel(p.state)}</span>
                          ) : (
                            <StatusChip status={stateStatus(p.state)}>{paymentLabel(p.state)}</StatusChip>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
            </ul>
            {(page.next || cursors.length > 1) && (
              <nav
                className="fw-pager"
                aria-label={t('app.payments.pager.label')}
                data-testid="payments-pager"
              >
                <Button
                  variant="secondary"
                  data-testid="payments-newer"
                  disabled={cursors.length === 1}
                  onClick={() => setCursors((x) => x.slice(0, -1))}
                >
                  {t('app.payments.pager.newer')}
                </Button>
                <span className="fw-pager__label" aria-live="polite">
                  {t('app.payments.pager.page', { page: cursors.length })}
                </span>
                <Button
                  variant="secondary"
                  data-testid="payments-older"
                  disabled={!page.next}
                  onClick={() => setCursors((x) => [...x, page.next as string])}
                >
                  {t('app.payments.pager.older')}
                </Button>
              </nav>
            )}
          </>
        ) : (
          <EmptyState title={t('app.payments.empty.title')}>{t('app.payments.empty.text')}</EmptyState>
        )
      }
    </Load>
  );
}
