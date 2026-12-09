import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, EmptyState, Field, KeyValue, Notice, PageHeader, Panel } from '@ongem/design-system';
import { Modal } from '../lib/ui';
import { Select } from '../lib/Select';
import { useAsync } from '../lib/useAsync';
import { formatBankDate, formatDate, formatMinor } from '../lib/format';
import { parseAmount } from '../lib/amount';
import { Permission } from '../api/client';
import type { Account } from '../api/types';
import { t } from '../i18n';
import { useSession } from '../session';
import {
  Amt,
  HeroBand,
  HeroStat,
  Load,
  PrefixedInput,
  amountError,
  amountHint,
  currencyPrefix,
} from '../screens/common';
import { MATURITY_ACTIONS, uaeOf, type DepositProduct, type MaturityAction, type TermDeposit } from './api';
import { AccountSelect, StateBadge, activeAccounts, rateText, termLabel, useAction } from './common';

const day = (v: string | null | undefined) => (v ? formatBankDate(v) : t('app.uae.not_given'));

function DepositRow({ d }: { d: TermDeposit }) {
  return (
    <li>
      <Link
        className="fw-uae-row"
        to={`/deposits/${encodeURIComponent(d.id)}`}
        data-testid={`deposit-${d.id}`}
      >
        <span className="fw-uae-row__main">
          <span className="fw-uae-row__name">{d.productName}</span>
          <span className="fw-uae-row__sub">
            {t(`app.deposits.basis.${d.basis.toLowerCase()}`)}
            {d.term ? ` · ${termLabel(d.term)}` : ''}
            {d.maturityDate
              ? ` · ${t('app.deposits.matures_on', { date: formatBankDate(d.maturityDate) })}`
              : ''}
          </span>
        </span>
        <span className="fw-uae-row__end">
          <Amt value={d.principal} />
          <StateBadge prefix="app.deposits.state" state={d.state} />
        </span>
      </Link>
    </li>
  );
}

function DepositList() {
  const { api, can } = useSession();
  const list = useAsync(() => uaeOf(api).deposits(), [api]);
  return (
    <Load state={list} label="term deposits">
      {(items) => {
        const active = items.filter((d) => d.state === 'ACTIVE');
        const currency = items[0]?.principal.currency;
        const total = active.reduce((s, d) => s + d.principal.amountMinor, 0);
        return (
          <div className="fw-stack">
            {items.length > 0 && currency && (
              <HeroBand
                testId="deposits-hero"
                label={t('app.deposits.principal')}
                figure={
                  <span data-mask="" data-testid="deposits-total">
                    {formatMinor({ amountMinor: total, currency })}
                  </span>
                }
                meta={t('app.deposits.not_guaranteed')}
                stats={
                  <>
                    <HeroStat tone="success" count={active.length}>
                      {t('app.deposits.state.active')}
                    </HeroStat>
                    <HeroStat tone="pending" count={items.filter((d) => d.state === 'UNKNOWN').length}>
                      {t('app.deposits.state.unknown')}
                    </HeroStat>
                  </>
                }
              />
            )}
            {items.length ? (
              <Panel title={t('app.deposits.title')} padding="flush" className="fw-xpanel">
                <ul className="fw-uae-rows" data-testid="deposits-list">
                  {items.map((d) => (
                    <DepositRow key={d.id} d={d} />
                  ))}
                </ul>
              </Panel>
            ) : (
              <EmptyState
                title={t('app.deposits.empty_title')}
                action={
                  can(Permission.PAYMENT_CREATE) ? (
                    <Link className="og-btn og-btn--primary og-btn--md" to="/deposits/new">
                      {t('app.deposits.new')}
                    </Link>
                  ) : undefined
                }
              >
                {t('app.deposits.empty_text')}
              </EmptyState>
            )}
          </div>
        );
      }}
    </Load>
  );
}

function ProductCard({ p, chosen, onChoose }: { p: DepositProduct; chosen: boolean; onChoose(): void }) {
  return (
    <button
      type="button"
      className="fw-uae-choice"
      aria-pressed={chosen}
      data-testid={`deposit-product-${p.id}`}
      onClick={onChoose}
    >
      <span className="fw-uae-choice__tag">{t(`app.deposits.basis.${p.basis.toLowerCase()}`)}</span>
      <span className="fw-uae-choice__name">{p.name}</span>
      {rateText(p.expectedProfitRate) && (
        <span className="fw-uae-choice__rate">{rateText(p.expectedProfitRate)}</span>
      )}
      <span className="fw-uae-choice__sub" data-mask="">
        {p.minimum && p.maximum
          ? t('app.deposits.range', { min: formatMinor(p.minimum), max: formatMinor(p.maximum) })
          : p.minimum
            ? t('app.deposits.minimum', { min: formatMinor(p.minimum) })
            : null}
      </span>
      <span className="fw-uae-choice__sub">{p.terms.map(termLabel).join(' · ')}</span>
    </button>
  );
}

const maturityOptions = () =>
  MATURITY_ACTIONS.map((a) => ({ value: a, label: t(`app.deposits.maturity.${a.toLowerCase()}`) }));

function BookDeposit({ accounts }: { accounts: Account[] }) {
  const { api } = useSession();
  const navigate = useNavigate();
  const usable = activeAccounts(accounts);
  const [accountId, setAccountId] = useState(usable[0]?.id ?? '');
  const products = useAsync(
    () => (accountId ? uaeOf(api).depositProducts(accountId) : Promise.resolve([])),
    [api, accountId],
  );
  const [productId, setProductId] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [amount, setAmount] = useState('');
  const [maturity, setMaturity] = useState<MaturityAction>('RENEW_WITH_PROFIT');
  const [payout, setPayout] = useState(usable[0]?.id ?? '');
  const [review, setReview] = useState(false);
  const [touched, setTouched] = useState(false);
  const action = useAction();
  const product = products.status === 'success' ? products.data.find((p) => p.id === productId) : undefined;
  const currency = product?.currency ?? usable[0]?.currency ?? 'AED';
  const reading = parseAmount(amount, currency);
  const minor = reading.ok ? reading.minor : null;
  const outOfRange =
    minor !== null &&
    !!product &&
    ((product.minimum && minor < product.minimum.amountMinor) ||
      (product.maximum && minor > product.maximum.amountMinor));
  const amountProblem = !touched
    ? undefined
    : (amountError(amount, currency, t('app.record.amount_invalid')) ??
      (minor === null || minor <= 0
        ? t('app.record.amount_invalid')
        : outOfRange && product?.minimum
          ? t('app.deposits.amount_range', {
              min: formatMinor(product.minimum),
              max: product.maximum ? formatMinor(product.maximum) : '',
            })
          : undefined));
  const needsPayout = maturity !== 'RENEW_WITH_PROFIT';
  const ready = !!product && !!term && minor !== null && minor > 0 && !outOfRange;
  const book = () =>
    action.run(
      (key) =>
        uaeOf(api).bookDeposit(
          {
            accountId,
            productId: product!.id,
            amountMinor: minor!,
            currency,
            term,
            maturityAction: maturity,
            ...(needsPayout && payout ? { payoutAccountId: payout } : {}),
          },
          key,
        ),
      (d) => navigate(`/deposits/${encodeURIComponent(d.id)}`, { state: { booked: true } }),
    );
  if (!usable.length) return <Notice status="info">{t('app.deposits.products_empty')}</Notice>;
  if (review && product && minor !== null)
    return (
      <Panel title={t('app.deposits.review_title')} data-testid="deposit-review">
        <KeyValue
          items={[
            { label: t('app.uae.from_account'), value: usable.find((a) => a.id === accountId)?.name ?? '' },
            {
              label: t('app.deposits.products_title'),
              value: `${product.name} (${t(`app.deposits.basis.${product.basis.toLowerCase()}`)})`,
            },
            { label: t('app.deposits.term'), value: termLabel(term) },
            { label: t('app.uae.amount'), value: <Amt value={{ amountMinor: minor, currency }} /> },
            ...(product.expectedProfitRate
              ? [{ label: t('app.deposits.expected_profit'), value: rateText(product.expectedProfitRate) }]
              : []),
            {
              label: t('app.deposits.maturity_title'),
              value: t(`app.deposits.maturity.${maturity.toLowerCase()}`),
            },
            ...(needsPayout
              ? [{ label: t('app.uae.to_account'), value: usable.find((a) => a.id === payout)?.name ?? '' }]
              : []),
          ]}
        />
        <p className="fw-uae-note" data-testid="deposit-not-guaranteed">
          {t('app.deposits.not_guaranteed')}
        </p>
        <p className="fw-uae-note">{t('app.uae.step_up_note')}</p>
        {action.error && <Notice status="failure">{action.error}</Notice>}
        <div className="fw-uae-actions">
          <Button variant="secondary" onClick={() => setReview(false)} disabled={action.busy}>
            {t('app.uae.back')}
          </Button>
          <Button data-testid="deposit-book" onClick={() => void book()} disabled={action.busy}>
            {t('app.deposits.book')}
          </Button>
        </div>
      </Panel>
    );
  return (
    <div className="fw-stack">
      <Panel title={t('app.deposits.products_title')}>
        <AccountSelect
          accounts={usable}
          value={accountId}
          onChange={(id) => {
            setAccountId(id);
            setProductId(null);
          }}
          label={t('app.uae.from_account')}
          testId="deposit-account"
        />
        <Load state={products} label="deposit products">
          {(list) =>
            list.length ? (
              <div className="fw-uae-choices" data-testid="deposit-products">
                {list.map((p) => (
                  <ProductCard
                    key={p.id}
                    p={p}
                    chosen={p.id === productId}
                    onChoose={() => {
                      setProductId(p.id);
                      setTerm(p.terms[0] ?? '');
                    }}
                  />
                ))}
              </div>
            ) : (
              <Notice status="info">{t('app.deposits.products_empty')}</Notice>
            )
          }
        </Load>
        <p className="fw-uae-note">{t('app.deposits.not_guaranteed')}</p>
      </Panel>
      {product && (
        <Panel title={product.name} data-testid="deposit-form">
          <div className="fw-uae-form">
            <Field label={t('app.deposits.term')}>
              <Select
                data-testid="deposit-term"
                value={term}
                onChange={setTerm}
                options={product.terms.map((x) => ({ value: x, label: termLabel(x) }))}
              />
            </Field>
            <Field label={t('app.uae.amount')} hint={amountHint(amount, currency)} error={amountProblem}>
              <PrefixedInput
                prefix={currencyPrefix()}
                inputMode="decimal"
                data-testid="deposit-amount"
                data-mask=""
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onBlur={() => setTouched(true)}
              />
            </Field>
            <Field label={t('app.deposits.maturity_title')}>
              <Select
                data-testid="deposit-maturity"
                value={maturity}
                onChange={(v) => setMaturity(v as MaturityAction)}
                options={maturityOptions()}
              />
            </Field>
            {needsPayout && (
              <AccountSelect
                accounts={usable}
                value={payout}
                onChange={setPayout}
                label={t('app.uae.to_account')}
                testId="deposit-payout"
              />
            )}
          </div>
          <div className="fw-uae-actions">
            <Button
              data-testid="deposit-review-go"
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
      )}
    </div>
  );
}

function NewDeposit() {
  const { api } = useSession();
  const accounts = useAsync(() => api.accounts(), [api]);
  return (
    <Load state={accounts} label="accounts">
      {(list) => <BookDeposit accounts={list} />}
    </Load>
  );
}

function MaturityChange({ d, accounts, onDone }: { d: TermDeposit; accounts: Account[]; onDone(): void }) {
  const { api } = useSession();
  const usable = activeAccounts(accounts);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<MaturityAction>(d.maturityAction as MaturityAction);
  const [payout, setPayout] = useState(d.payoutAccountId ?? usable[0]?.id ?? '');
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const needsPayout = value !== 'RENEW_WITH_PROFIT';
  if (!open)
    return (
      <div className="fw-uae-inline">
        <span data-testid="deposit-maturity-value">
          {t(`app.deposits.maturity.${d.maturityAction.toLowerCase()}`)}
        </span>
        {d.state === 'ACTIVE' && (
          <Button
            size="sm"
            variant="secondary"
            data-testid="deposit-maturity-change"
            onClick={() => {
              setOpen(true);
              setSaved(false);
            }}
          >
            {t('app.deposits.maturity_change')}
          </Button>
        )}
        {saved && (
          <span role="status" className="fw-uae-ok">
            {t('app.deposits.maturity_saved')}
          </span>
        )}
      </div>
    );
  return (
    <div className="fw-uae-form" data-testid="deposit-maturity-form">
      <Field label={t('app.deposits.maturity_title')}>
        <Select
          data-testid="deposit-maturity-select"
          value={value}
          onChange={(v) => setValue(v as MaturityAction)}
          options={maturityOptions()}
        />
      </Field>
      {needsPayout && (
        <AccountSelect
          accounts={usable}
          value={payout}
          onChange={setPayout}
          label={t('app.uae.to_account')}
          testId="deposit-maturity-payout"
        />
      )}
      {action.error && <Notice status="failure">{action.error}</Notice>}
      <div className="fw-uae-actions">
        <Button variant="secondary" onClick={() => setOpen(false)} disabled={action.busy}>
          {t('app.uae.cancel')}
        </Button>
        <Button
          data-testid="deposit-maturity-save"
          disabled={action.busy}
          onClick={() =>
            void action.run(
              (key) => uaeOf(api).setMaturity(d.id, value, needsPayout ? payout : undefined, key),
              () => {
                setOpen(false);
                setSaved(true);
                onDone();
              },
            )
          }
        >
          {t('app.uae.save')}
        </Button>
      </div>
    </div>
  );
}

function CloseEarly({ d, onDone }: { d: TermDeposit; onDone(): void }) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const quote = useAsync(
    () => (open ? uaeOf(api).earlyClosureQuote(d.id) : Promise.resolve(null)),
    [api, d.id, open],
  );
  const action = useAction();
  return (
    <>
      <Button variant="secondary" data-testid="deposit-close-early" onClick={() => setOpen(true)}>
        {t('app.deposits.close_early')}
      </Button>
      <Modal
        open={open}
        title={t('app.deposits.quote_title')}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={action.busy}>
              {t('app.uae.cancel')}
            </Button>
            <Button
              variant="danger"
              data-testid="deposit-close-confirm"
              disabled={action.busy || quote.status !== 'success'}
              onClick={() =>
                void action.run(
                  (key) => uaeOf(api).closeDeposit(d.id, undefined, key),
                  () => {
                    setOpen(false);
                    onDone();
                  },
                )
              }
            >
              {t('app.deposits.close_confirm')}
            </Button>
          </>
        }
      >
        <Load state={quote} label="early closure quote">
          {(q) =>
            q && (
              <div className="fw-stack" data-testid="deposit-quote">
                <p className="fw-uae-note">
                  {t('app.deposits.quote_intro', { date: formatBankDate(q.asOf) })}
                </p>
                <KeyValue
                  items={[
                    { label: t('app.deposits.principal'), value: <Amt value={q.principal} /> },
                    { label: t('app.deposits.quote_profit'), value: <Amt value={q.profit} /> },
                    ...(q.charges
                      ? [{ label: t('app.deposits.quote_charges'), value: <Amt value={q.charges} /> }]
                      : []),
                    { label: t('app.deposits.quote_payout'), value: <Amt value={q.payout} /> },
                  ]}
                />
              </div>
            )
          }
        </Load>
        {action.error && <Notice status="failure">{action.error}</Notice>}
      </Modal>
    </>
  );
}

function DepositDetail({ id }: { id: string }) {
  const { api, can } = useSession();
  const [n, setN] = useState(0);
  const detail = useAsync(() => uaeOf(api).deposit(id), [api, id, n]);
  const accounts = useAsync(() => api.accounts(), [api]);
  const [closed, setClosed] = useState(false);
  const booked = (useLocation().state as { booked?: boolean } | null)?.booked === true;
  const accountList = useMemo(() => (accounts.status === 'success' ? accounts.data : []), [accounts]);
  const nameOf = (acc?: string | null) =>
    accountList.find((a) => a.id === acc)?.name ?? t('app.uae.not_given');
  return (
    <Load state={detail} label="term deposit">
      {({ deposit: d, history, bankAnswering }) => (
        <div className="fw-grid2">
          <div className="fw-stack">
            <Panel title={d.productName} data-testid="deposit-detail">
              <div className="fw-uae-inline">
                <StateBadge prefix="app.deposits.state" state={d.state} testId="deposit-state" />
                <span className="fw-uae-note">{t(`app.deposits.basis.${d.basis.toLowerCase()}`)}</span>
              </div>
              {d.state === 'UNKNOWN' && (
                <Notice status="pending">
                  <span data-testid="deposit-unknown">{t('app.uae.unknown_note')}</span>
                </Notice>
              )}
              {!bankAnswering && d.state !== 'UNKNOWN' && (
                <Notice status="info">{t('app.deposits.bank_not_answering')}</Notice>
              )}
              {booked && !closed && (
                <Notice status="success">
                  <span role="status" data-testid="deposit-booked">
                    {t('app.deposits.booked')}
                  </span>
                </Notice>
              )}
              {closed && (
                <Notice status="success">
                  <span role="status">{t('app.deposits.closed')}</span>
                </Notice>
              )}
              <KeyValue
                items={[
                  { label: t('app.deposits.principal'), value: <Amt value={d.principal} /> },
                  ...(d.expectedProfit
                    ? [{ label: t('app.deposits.expected_profit'), value: <Amt value={d.expectedProfit} /> }]
                    : []),
                  {
                    label: t('app.deposits.term'),
                    value: d.term ? termLabel(d.term) : t('app.uae.not_given'),
                  },
                  { label: t('app.deposits.start_date'), value: day(d.startDate) },
                  { label: t('app.deposits.maturity_date'), value: day(d.maturityDate) },
                  { label: t('app.uae.from_account'), value: nameOf(d.accountId) },
                ]}
              />
              {d.expectedProfitRate && <p className="fw-uae-note">{rateText(d.expectedProfitRate)}</p>}
              <p className="fw-uae-note">{t('app.deposits.not_guaranteed')}</p>
            </Panel>
            <Panel title={t('app.deposits.maturity_title')}>
              {accounts.status === 'success' && (
                <MaturityChange d={d} accounts={accounts.data} onDone={() => setN((x) => x + 1)} />
              )}
              {d.payoutAccountId && d.maturityAction !== 'RENEW_WITH_PROFIT' && (
                <p className="fw-uae-note">
                  {t('app.uae.to_account')}: {nameOf(d.payoutAccountId)}
                </p>
              )}
              {d.state === 'ACTIVE' && can(Permission.PAYMENT_CREATE) && (
                <div className="fw-uae-actions">
                  <CloseEarly
                    d={d}
                    onDone={() => {
                      setClosed(true);
                      setN((x) => x + 1);
                    }}
                  />
                </div>
              )}
            </Panel>
          </div>
          <Panel title={t('app.uae.history')}>
            <ol className="fw-uae-history" data-testid="deposit-history">
              {history.map((h, i) => (
                <li key={`${h.at}-${i}`}>
                  <StateBadge prefix="app.deposits.state" state={h.to} />
                  <span className="fw-uae-note">{formatDate(h.at, { time: true })}</span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      )}
    </Load>
  );
}

/** OG-022 T33 term deposits (`/deposits`, `/deposits/new`, `/deposits/:id`), Islamic deposits that earn a profit. */
export function DepositsScreen({ mode }: { mode?: 'new' }) {
  const { id } = useParams();
  const { can } = useSession();
  const title =
    mode === 'new' ? t('app.deposits.new') : id ? t('app.deposits.detail_title') : t('app.deposits.title');
  return (
    <div className="fw-uae">
      <PageHeader
        title={title}
        subtitle={mode || id ? undefined : t('app.deposits.subtitle')}
        actions={
          !mode && !id && can(Permission.PAYMENT_CREATE) ? (
            <Link className="og-btn og-btn--primary og-btn--md" to="/deposits/new" data-testid="deposit-new">
              {t('app.deposits.new')}
            </Link>
          ) : mode || id ? (
            <Link className="og-btn og-btn--ghost og-btn--md" to="/deposits">
              {t('app.uae.back')}
            </Link>
          ) : undefined
        }
      />
      {mode === 'new' ? <NewDeposit /> : id ? <DepositDetail id={id} /> : <DepositList />}
    </div>
  );
}
