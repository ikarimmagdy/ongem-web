import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorText } from '../api/errors';
import type { Payment } from '../api/types';
import { Avatar, Button, Field, Icon, Input, KeyValue, Notice, Panel } from '@ongem/design-system';
import { Select } from '../lib/Select';
import { Skeleton } from '../lib/ui';
import { decimalToMinor, formatMinor, minorToDecimal } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useDrafts } from '../assistant/drafts';
import { t } from '../i18n';
import { REGION_CONFIG } from '../region';
import { useSession } from '../session';
import { AcctLast4, amountError, amountHint, currencyPrefix, Load, PrefixedInput } from './common';
import './flow.css';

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
  const fromA = accs.find((a) => a.id === fromId);
  const chosen = payable.find((r) => r.id === recipientId);
  const toName =
    kind === 'internal'
      ? accs.find((a) => a.id === toId)?.name
      : kind === 'company' && destination
        ? destinationLabel(destination)
        : chosen?.name;
  const how = kind === 'internal' || kind === 'company' ? t('app.payments.review.internal_now') : rail.how;
  const amountText = minor ? formatMinor({ amountMinor: minor, currency: REGION_CONFIG.currency }) : null;
  // The prototype's four steps, read from what is filled in: who, how much, how it arrives, then the review.
  const step = review && minor ? 3 : !target ? 0 : !minor || overBalance ? 1 : 2;
  if (review && minor) {
    return (
      <div className="fw-flow fw-send" data-testid="payment-review">
        <div className="fw-flow__main">
          <FlowSteps current={3} />
          <h2 className="fw-flow__q">{t('app.payments.review.title')}</h2>
          <section className="fw-moneyflow" aria-label={t('app.payments.summary.title')}>
            <div className="fw-moneyflow__node">
              <Avatar name={fromA?.name ?? ''} shape="square" />
              <b>{fromA?.name}</b>
              <small>
                <AcctLast4 value={fromA?.last4} />
              </small>
            </div>
            <div className="fw-moneyflow__mid">
              <span className="fw-moneyflow__amt" data-mask="">
                {amountText}
              </span>
              <span className="fw-moneyflow__line" aria-hidden="true" />
              <small>{how}</small>
            </div>
            <div className="fw-moneyflow__node">
              <Avatar name={toName ?? ''} />
              <b>{toName}</b>
            </div>
          </section>
          <Panel padding="flush" className="fw-xpanel">
            <div className="fw-xpanel__body">
              <KeyValue
                items={[
                  {
                    label: t('app.payments.review.amount'),
                    value: <span data-mask="">{amountText}</span>,
                  },
                  {
                    label: t('app.payments.review.from'),
                    value: (
                      <>
                        {fromA?.name} <AcctLast4 value={fromA?.last4} />
                      </>
                    ),
                  },
                  { label: t('app.payments.review.to'), value: toName },
                  { label: t('app.payments.review.how'), value: how },
                  ...(reference.trim()
                    ? [{ label: t('app.payments.flow.reference'), value: reference.trim() }]
                    : []),
                ]}
              />
            </div>
          </Panel>
          <p className="fw-flow__note">{t('app.payments.review.note')}</p>
          {error && <Notice status="failure">{error}</Notice>}
          <div className="fw-actions">
            <Button variant="secondary" disabled={busy} onClick={change}>
              {t('app.payments.review.change')}
            </Button>
            <Button data-testid="payment-send" disabled={busy} onClick={() => void send()}>
              {t('app.payments.review.send_amount', { amount: amountText ?? '' })}
            </Button>
          </div>
        </div>
      </div>
    );
  }
  const missing = [
    !target && t('app.payments.form.missing.to'),
    !minor && t('app.payments.form.missing.amount'),
  ].filter(Boolean) as string[];
  return (
    <div className="fw-flow fw-send">
      <div className="fw-flow__main" data-testid="payment-form">
        <FlowSteps current={step} />
        <form
          className="fw-form fw-flow__form"
          noValidate
          aria-label={t('app.payments.form.title')}
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if (valid) setReview(true);
          }}
        >
          <section className="fw-flow__section" aria-labelledby="send-q-who">
            <h2 id="send-q-who" className="fw-flow__q">
              {t('app.payments.flow.who')}
            </h2>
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
                    : chosen?.screening === 'PENDING'
                      ? t('app.payments.form.recipient_pending')
                      : undefined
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
            {chosen && kind !== 'internal' && kind !== 'company' && (
              <div className="fw-payee" data-testid="payment-payee">
                <Avatar name={chosen.name} />
                <div className="fw-payee__text">
                  <b>{chosen.name}</b>
                  <small>
                    <AcctLast4 value={chosen.accountLast4} />
                  </small>
                </div>
              </div>
            )}
          </section>
          <section className="fw-flow__section" aria-labelledby="send-q-amount">
            <h2 id="send-q-amount" className="fw-flow__q">
              {t('app.payments.flow.how_much')}
            </h2>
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
              hint={amountHint(amount, REGION_CONFIG.currency)}
              error={
                amount && !minor
                  ? amountError(amount, REGION_CONFIG.currency, t('app.payments.form.amount_error'))
                  : overBalance && fromAvailable
                    ? t('app.payments.form.over_balance', { amount: formatMinor(fromAvailable) })
                    : undefined
              }
            >
              <PrefixedInput
                large
                prefix={currencyPrefix()}
                data-testid="payment-amount"
                data-mask=""
                inputMode="decimal"
                autoComplete="off"
                placeholder={t('app.payments.flow.amount_placeholder')}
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
          </section>
          <section className="fw-flow__section" aria-labelledby="send-q-how">
            <h2 id="send-q-how" className="fw-flow__q">
              {t('app.payments.flow.arrives')}
            </h2>
            <div className="fw-route" data-testid="payment-route">
              <span className="fw-route__tile" aria-hidden="true">
                <Icon name={kind === 'internal' || kind === 'company' ? 'exchange' : 'bank'} />
              </span>
              <span className="fw-route__text">
                <span className="fw-route__name">
                  {kind === 'internal'
                    ? t('app.payments.form.internal')
                    : kind === 'company'
                      ? t('app.payments.form.between_companies')
                      : rail.option}
                </span>
                <span className="fw-route__sub">{how}</span>
              </span>
            </div>
          </section>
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
      </div>
      {/* FA-019: a live summary beside the form on a wide screen. */}
      <aside
        className="fw-send__summary fw-flow__summary"
        aria-labelledby="send-summary-title"
        data-testid="payment-summary"
      >
        <h2 id="send-summary-title" className="fw-flow__summary-title">
          {t('app.payments.summary.title')}
        </h2>
        <KeyValue
          items={[
            {
              label: t('app.payments.review.amount'),
              value: <span data-mask="">{amountText ?? t('app.payments.summary.not_chosen')}</span>,
            },
            { label: t('app.payments.review.to'), value: toName ?? t('app.payments.summary.not_chosen') },
            {
              label: t('app.payments.review.from'),
              value: fromA?.name ?? t('app.payments.summary.not_chosen'),
            },
            { label: t('app.payments.review.how'), value: how },
          ]}
        />
      </aside>
    </div>
  );
}

/** The four steps of a payment, as the prototype draws them: a numbered track, done steps ticked (OG-035 prototype). */
export function FlowSteps({ current }: { current: number }) {
  const steps = [
    t('app.payments.flow.step.recipient'),
    t('app.payments.flow.step.amount'),
    t('app.payments.flow.step.delivery'),
    t('app.payments.flow.step.review'),
  ];
  return (
    <ol className="fw-steps" aria-label={t('app.payments.flow.steps')} data-testid="payment-steps">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'next';
        return (
          <li
            key={label}
            className={`fw-steps__item fw-steps__item--${state}`}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className="fw-steps__mark" aria-hidden="true">
              {state === 'done' ? <Icon name="check" size="sm" /> : i + 1}
            </span>
            <span className="fw-steps__label">{label}</span>
            {state === 'done' && (
              <span className="og-visually-hidden">{t('app.payments.flow.step_done')}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
