import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, EmptyState, Field, Input, KeyValue, Notice, PageHeader, Panel } from '@ongem/design-system';
import { Select } from '../lib/Select';
import { useAsync } from '../lib/useAsync';
import { formatBankDate, formatDate, formatMinor, minorToDecimal } from '../lib/format';
import { parseAmount } from '../lib/amount';
import { Permission } from '../api/client';
import type { Account } from '../api/types';
import { t } from '../i18n';
import { useSession } from '../session';
import { Amt, Load, PrefixedInput, amountError, amountHint, currencyPrefix } from '../screens/common';
import {
  BANK_HISTORY_DAYS,
  uaeOf,
  type BillDue,
  type BillPayment,
  type Biller,
  type BillerField,
} from './api';
import { AccountSelect, StateBadge, activeAccounts, useAction } from './common';

/** Whether a biller field's value passes the bank's own rules (required, length, pattern, a listed option). */
export function fieldValid(f: BillerField, value: string): boolean {
  const v = value.trim();
  if (!v) return !f.required;
  if (f.maxLength && v.length > f.maxLength) return false;
  if (f.type === 'SELECT') return f.options.some((o) => o.value === v);
  if (f.type === 'NUMBER' && !/^\d+$/.test(v)) return false;
  if (f.type === 'PHONE' && !/^\+?\d{6,15}$/.test(v)) return false;
  if (f.pattern) {
    try {
      if (!new RegExp(f.pattern).test(v)) return false;
    } catch {
      // A pattern the browser cannot read is left to the bank.
    }
  }
  return true;
}

function PaymentRow({ p }: { p: BillPayment }) {
  return (
    <li>
      <Link className="fw-uae-row" to={`/bills/${encodeURIComponent(p.id)}`} data-testid={`bill-${p.id}`}>
        <span className="fw-uae-row__main">
          <span className="fw-uae-row__name">{p.billerName}</span>
          <span className="fw-uae-row__sub">{formatDate(p.createdAt)}</span>
        </span>
        <span className="fw-uae-row__end">
          <Amt value={p.amount} />
          <StateBadge prefix="app.bills.state" state={p.state} />
        </span>
      </Link>
    </li>
  );
}

function BankHistory({ accounts }: { accounts: Account[] }) {
  const { api } = useSession();
  const usable = activeAccounts(accounts);
  const [accountId, setAccountId] = useState(usable[0]?.id ?? '');
  const rows = useAsync(
    () => (accountId ? uaeOf(api).bankBillPayments(accountId, BANK_HISTORY_DAYS) : Promise.resolve([])),
    [api, accountId],
  );
  if (!usable.length) return null;
  return (
    <Panel
      title={t('app.bills.bank_history_title', { days: BANK_HISTORY_DAYS })}
      data-testid="bills-bank-history"
    >
      <AccountSelect
        accounts={usable}
        value={accountId}
        onChange={setAccountId}
        label={t('app.uae.from_account')}
        testId="bills-bank-account"
      />
      <Load state={rows} label="bank bill payments">
        {(list) =>
          list.length ? (
            <ul className="fw-uae-rows">
              {list.map((r, i) => (
                <li key={`${r.receipt ?? i}`} className="fw-uae-row">
                  <span className="fw-uae-row__main">
                    <span className="fw-uae-row__name">{r.billerName}</span>
                    <span className="fw-uae-row__sub">
                      {r.at ? formatDate(r.at) : ''}
                      {r.receipt ? ` · ${t('app.bills.receipt', { receipt: r.receipt })}` : ''}
                      {r.paymentId ? ` · ${t('app.bills.made_here')}` : ''}
                    </span>
                  </span>
                  <span className="fw-uae-row__end">
                    <Amt value={r.amount} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fw-uae-note">{t('app.bills.bank_history_empty')}</p>
          )
        }
      </Load>
    </Panel>
  );
}

function BillList() {
  const { api, can } = useSession();
  const list = useAsync(() => uaeOf(api).billPayments(), [api]);
  const accounts = useAsync(() => api.accounts(), [api]);
  return (
    <div className="fw-grid2">
      <Load state={list} label="bill payments">
        {(items) =>
          items.length ? (
            <Panel title={t('app.bills.history_title')} padding="flush" className="fw-xpanel">
              <ul className="fw-uae-rows" data-testid="bills-list">
                {items.map((p) => (
                  <PaymentRow key={p.id} p={p} />
                ))}
              </ul>
            </Panel>
          ) : (
            <EmptyState
              title={t('app.bills.empty_title')}
              action={
                can(Permission.PAYMENT_CREATE) ? (
                  <Link className="og-btn og-btn--primary og-btn--md" to="/bills/pay">
                    {t('app.bills.pay_new')}
                  </Link>
                ) : undefined
              }
            >
              {t('app.bills.empty_text')}
            </EmptyState>
          )
        }
      </Load>
      {accounts.status === 'success' && <BankHistory accounts={accounts.data} />}
    </div>
  );
}

function BillForm({
  biller,
  accountId,
  accounts,
}: {
  biller: Biller;
  accountId: string;
  accounts: Account[];
}) {
  const { api } = useSession();
  const navigate = useNavigate();
  const [values, setValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  const [due, setDue] = useState<BillDue | null>(null);
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState(false);
  const inquiry = useAction();
  const pay = useAction();
  const fieldsOk = biller.fields.every((f) => fieldValid(f, values[f.key] ?? ''));
  const currency = biller.currency;
  const fixed = !!due?.amountDue && !biller.partial;
  const reading = parseAmount(amount, currency);
  const minor = fixed ? (due?.amountDue?.amountMinor ?? null) : reading.ok ? reading.minor : null;
  const min = due?.minimum ?? biller.minimum;
  const max = due?.maximum ?? biller.maximum;
  const outOfRange = minor !== null && ((min && minor < min.amountMinor) || (max && minor > max.amountMinor));
  const amountProblem =
    !touched || fixed
      ? undefined
      : (amountError(amount, currency, t('app.record.amount_invalid')) ??
        (minor === null || minor <= 0
          ? t('app.record.amount_invalid')
          : outOfRange && min && max
            ? t('app.bills.amount_range', { min: formatMinor(min), max: formatMinor(max) })
            : outOfRange
              ? t('app.record.amount_invalid')
              : undefined));
  const ready = fieldsOk && minor !== null && minor > 0 && !outOfRange && (!biller.inquiry || !!due);
  const clean = () =>
    Object.fromEntries(biller.fields.map((f) => [f.key, (values[f.key] ?? '').trim()]).filter(([, v]) => v));
  const set = (k: string, v: string) => {
    setValues((x) => ({ ...x, [k]: v }));
    setDue(null);
  };
  const account = accounts.find((a) => a.id === accountId);
  if (review && minor !== null)
    return (
      <Panel title={t('app.uae.review')} data-testid="bill-review">
        <KeyValue
          items={[
            { label: t('app.bills.billers_title'), value: biller.name },
            ...biller.fields.map((f) => ({
              label: f.label,
              value: (
                <span data-mask="">
                  {f.options.find((o) => o.value === values[f.key])?.label ?? values[f.key]}
                </span>
              ),
            })),
            { label: t('app.uae.from_account'), value: account?.name ?? '' },
            { label: t('app.uae.amount'), value: <Amt value={{ amountMinor: minor, currency }} /> },
          ]}
        />
        <p className="fw-uae-note">{t('app.uae.step_up_note')}</p>
        {pay.error && <Notice status="failure">{pay.error}</Notice>}
        <div className="fw-uae-actions">
          <Button variant="secondary" onClick={() => setReview(false)} disabled={pay.busy}>
            {t('app.uae.back')}
          </Button>
          <Button
            data-testid="bill-pay"
            disabled={pay.busy}
            onClick={() =>
              void pay.run(
                (key) =>
                  uaeOf(api).payBill(
                    {
                      accountId,
                      billerId: biller.id,
                      amountMinor: minor,
                      currency,
                      fields: clean(),
                      ...(due?.inquiryRef ? { inquiryRef: due.inquiryRef } : {}),
                    },
                    key,
                  ),
                (p) => navigate(`/bills/${encodeURIComponent(p.id)}`, { state: { paid: true } }),
              )
            }
          >
            {t('app.bills.pay', { amount: formatMinor({ amountMinor: minor, currency }) })}
          </Button>
        </div>
      </Panel>
    );
  return (
    <Panel title={biller.name} data-testid="bill-form">
      <div className="fw-uae-form">
        {biller.fields.map((f) => {
          const v = values[f.key] ?? '';
          const bad = touched && !fieldValid(f, v);
          return (
            <Field
              key={f.key}
              label={f.label}
              error={bad ? (v ? t('app.bills.field_invalid') : t('app.record.required')) : undefined}
            >
              {f.type === 'SELECT' ? (
                <Select
                  data-testid={`bill-field-${f.key}`}
                  value={v}
                  onChange={(x) => set(f.key, x)}
                  options={[
                    { value: '', label: f.label, placeholder: true },
                    ...f.options.map((o) => ({ value: o.value, label: o.label })),
                  ]}
                />
              ) : (
                <Input
                  data-testid={`bill-field-${f.key}`}
                  data-mask=""
                  inputMode={f.type === 'NUMBER' ? 'numeric' : f.type === 'PHONE' ? 'tel' : undefined}
                  maxLength={f.maxLength ?? undefined}
                  value={v}
                  onChange={(e) => set(f.key, e.target.value)}
                  onBlur={() => setTouched(true)}
                />
              )}
            </Field>
          );
        })}
      </div>
      {biller.inquiry && (
        <div className="fw-uae-actions">
          <Button
            variant="secondary"
            data-testid="bill-inquire"
            disabled={inquiry.busy}
            onClick={() => {
              setTouched(true);
              if (!fieldsOk) return;
              void inquiry.run(
                () => uaeOf(api).inquireBill(accountId, biller.id, clean()),
                (d) => {
                  setDue(d);
                  if (d.amountDue) setAmount(minorToDecimal(d.amountDue));
                },
              );
            }}
          >
            {t('app.bills.check_due')}
          </Button>
        </div>
      )}
      {inquiry.error && <Notice status="failure">{inquiry.error}</Notice>}
      {due && (
        <div className="fw-uae-due" data-testid="bill-due">
          {due.amountDue && due.amountDue.amountMinor > 0 ? (
            <KeyValue
              items={[
                { label: t('app.bills.due_amount'), value: <Amt value={due.amountDue} /> },
                ...(due.dueDate
                  ? [{ label: t('app.bills.due_date', { date: formatBankDate(due.dueDate) }), value: '' }]
                  : []),
              ]}
            />
          ) : (
            <p className="fw-uae-note">{t('app.bills.nothing_due')}</p>
          )}
          {biller.partial && <p className="fw-uae-note">{t('app.bills.partial_ok')}</p>}
        </div>
      )}
      {(!biller.inquiry || (due && !fixed)) && (
        <Field label={t('app.uae.amount')} hint={amountHint(amount, currency)} error={amountProblem}>
          <PrefixedInput
            prefix={currencyPrefix()}
            inputMode="decimal"
            data-testid="bill-amount"
            data-mask=""
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </Field>
      )}
      <div className="fw-uae-actions">
        <Button
          data-testid="bill-review-go"
          disabled={!ready}
          onClick={() => {
            setTouched(true);
            if (ready) setReview(true);
          }}
        >
          {t('app.uae.review')}
        </Button>
      </div>
    </Panel>
  );
}

function PayBill({ accounts }: { accounts: Account[] }) {
  const { api } = useSession();
  const usable = activeAccounts(accounts);
  const [accountId, setAccountId] = useState(usable[0]?.id ?? '');
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [billerId, setBillerId] = useState<string | null>(null);
  const categories = useAsync(
    () => (accountId ? uaeOf(api).billCategories(accountId) : Promise.resolve([])),
    [api, accountId],
  );
  const billers = useAsync(
    () => (accountId && category ? uaeOf(api).billers(accountId, category) : Promise.resolve([])),
    [api, accountId, category],
  );
  const biller = billers.status === 'success' ? billers.data.find((b) => b.id === billerId) : undefined;
  if (!usable.length) return <Notice status="info">{t('app.errors.bill_payments_unavailable')}</Notice>;
  return (
    <div className="fw-stack">
      <Panel title={t('app.bills.categories_title')}>
        <AccountSelect
          accounts={usable}
          value={accountId}
          onChange={(id) => {
            setAccountId(id);
            setCategory(null);
            setBillerId(null);
          }}
          label={t('app.uae.from_account')}
          testId="bill-account"
        />
        <Load state={categories} label="biller categories">
          {(list) => (
            <div
              className="fw-uae-chips"
              role="group"
              aria-label={t('app.bills.categories_title')}
              data-testid="bill-categories"
            >
              {list.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className="fw-uae-chip"
                  aria-pressed={c.code === category}
                  data-testid={`bill-category-${c.code}`}
                  onClick={() => {
                    setCategory(c.code);
                    setBillerId(null);
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </Load>
      </Panel>
      {category && (
        <Panel title={t('app.bills.billers_title')}>
          <Field label={t('app.bills.search')}>
            <Input
              data-testid="bill-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </Field>
          <Load state={billers} label="billers">
            {(list) => {
              const shown = list.filter((b) => b.name.toLowerCase().includes(search.trim().toLowerCase()));
              return shown.length ? (
                <div className="fw-uae-choices" data-testid="bill-billers">
                  {shown.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="fw-uae-choice"
                      aria-pressed={b.id === billerId}
                      data-testid={`biller-${b.id}`}
                      onClick={() => setBillerId(b.id)}
                    >
                      <span className="fw-uae-choice__name">{b.name}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="fw-uae-note">{t('app.bills.billers_empty')}</p>
              );
            }}
          </Load>
        </Panel>
      )}
      {biller && <BillForm key={biller.id} biller={biller} accountId={accountId} accounts={usable} />}
    </div>
  );
}

function NewBill() {
  const { api } = useSession();
  const accounts = useAsync(() => api.accounts(), [api]);
  return (
    <Load state={accounts} label="accounts">
      {(list) => <PayBill accounts={list} />}
    </Load>
  );
}

function BillDetail({ id }: { id: string }) {
  const { api } = useSession();
  const detail = useAsync(() => uaeOf(api).billPayment(id), [api, id]);
  const paid = (useLocation().state as { paid?: boolean } | null)?.paid === true;
  return (
    <Load state={detail} label="bill payment">
      {({ payment: p }) => (
        <Panel title={p.billerName} data-testid="bill-detail">
          <StateBadge prefix="app.bills.state" state={p.state} testId="bill-state" />
          {paid && p.state !== 'UNKNOWN' && (
            <Notice status="success">
              <span role="status">{t('app.bills.paid')}</span>
            </Notice>
          )}
          {p.state === 'UNKNOWN' && (
            <Notice status="pending">
              <span data-testid="bill-unknown">{t('app.uae.unknown_note')}</span>
            </Notice>
          )}
          <KeyValue
            items={[
              { label: t('app.uae.amount'), value: <Amt value={p.amount} /> },
              ...(p.receipt
                ? [{ label: t('app.bills.receipt', { receipt: '' }).trim(), value: p.receipt }]
                : []),
              { label: t('app.uae.history'), value: formatDate(p.createdAt, { time: true }) },
            ]}
          />
        </Panel>
      )}
    </Load>
  );
}

/** OG-022 T33 bill payments (`/bills`, `/bills/pay`, `/bills/:id`) from an account at the UAE bank. */
export function BillsScreen({ mode }: { mode?: 'pay' }) {
  const { id } = useParams();
  const { can } = useSession();
  return (
    <div className="fw-uae">
      <PageHeader
        title={mode === 'pay' ? t('app.bills.pay_new') : t('app.bills.title')}
        subtitle={mode || id ? undefined : t('app.bills.subtitle')}
        actions={
          !mode && !id && can(Permission.PAYMENT_CREATE) ? (
            <Link className="og-btn og-btn--primary og-btn--md" to="/bills/pay" data-testid="bill-new">
              {t('app.bills.pay_new')}
            </Link>
          ) : mode || id ? (
            <Link className="og-btn og-btn--ghost og-btn--md" to="/bills">
              {t('app.uae.back')}
            </Link>
          ) : undefined
        }
      />
      {mode === 'pay' ? <NewBill /> : id ? <BillDetail id={id} /> : <BillList />}
    </div>
  );
}
