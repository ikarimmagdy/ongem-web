import { useEffect, useState, type ReactNode } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Account, Statement, Transaction } from '../api/types';
import { errorText } from '../api/errors';
import { Button, EmptyState, KeyValue, Notice, PageHeader, Panel, StatusChip } from '@ongem/design-system';
import { Modal, Table } from '../lib/ui';
import { formatBankDate, formatDate, formatMinor, formatPeriod } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { featureOn, useFeatures } from '../lib/features';
import { useSession } from '../session';
import { T, t } from '../i18n';
import { REGION_CONFIG } from '../region';
import {
  AcctLast4,
  Amt,
  FilterChips,
  HeroBand,
  HeroStat,
  LineIcon,
  Load,
  SetRow,
  StatementUnavailable,
  human,
  stateStatus,
  statementAvailable,
  statementNotAvailable,
} from './common';
import { ExportActivity } from './ExportActivity';
import './accounts.css';
import { institutionLabel, pairRate } from '../lib/fx';
import { OpenCurrencyAccount, ReceivingDetailsCard } from './CurrencyAccounts';
import { useFxFeatures } from './fxCommon';
import { Last4 } from './common';

const PAGE = 20;

/**
 * A transaction's line: the API sends no counterparty, and `origin` (ONGEM or PROVIDER) says who recorded it, which is
 * not a description; the rail and the direction are what the founder can read.
 */
export function describeTransaction(tx: Pick<Transaction, 'rail' | 'direction'>): string {
  const rails: Record<string, string> = REGION_CONFIG.railNames;
  const rail = tx.rail ? (rails[tx.rail] ?? human(tx.rail)) : t('app.accounts.txn_unknown_rail');
  return t(tx.direction === 'CREDIT' ? 'app.accounts.txn_in' : 'app.accounts.txn_out', { rail });
}

/** Formatted money with a break point between the currency and the number, for a table cell where money may wrap. */
function moneyText(text: string): ReactNode {
  const i = text.search(/\d/);
  return i > 0 ? (
    <>
      {text.slice(0, i)}
      <wbr />
      {text.slice(i)}
    </>
  ) : (
    text
  );
}

/** An amount with its sign, tight and isolated left to right, so Arabic never moves the minus after it (FA-048). */
function SignedAmt({ credit, value }: { credit: boolean; value: Transaction['amount'] }) {
  return (
    <bdi dir="ltr" className="og-money" data-mask="">
      {credit ? '+' : '\u2212'}
      {moneyText(formatMinor(value))}
    </bdi>
  );
}

/** OG-054: a transaction made by a conversion shows its rate, the provider's fee and OnGem's margin, and opens it. */
function TxnFx({ tx }: { tx: Transaction }) {
  const fx = tx.fx!;
  const line = [
    pairRate(fx.pair, fx.rate),
    fx.providerFee ? t('app.fx.txn.fee', { amount: formatMinor(fx.providerFee) }) : null,
    fx.margin ? t('app.fx.txn.margin', { amount: formatMinor(fx.margin) }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="fw-row__sub fw-txn__fx" data-testid={`txn-fx-${tx.id}`}>
      <span dir="ltr">{line}</span>
      {tx.movementId && (
        <>
          {' '}
          <Link to={`/payments/movements/${tx.movementId}`}>{t('app.fx.txn.open')}</Link>
        </>
      )}
    </span>
  );
}

/** An account's number in short: a currency account's local last 4, else the region's account mask. */
function AccountNumber({ a }: { a: Account }) {
  return a.receiving ? <Last4 value={a.receiving.last4 ?? a.last4} /> : <AcctLast4 value={a.last4} />;
}

function Balance({ a }: { a: Account }) {
  if (!a.balance) return <span className="fw-row__sub">{t('app.accounts.no_balance')}</span>;
  return (
    <span className="fw-row__main">
      <Amt value={a.balance.available} />
      {a.balance.stale && (
        <span className="fw-stale" data-testid={`stale-${a.id}`}>
          <T
            k="app.accounts.stale_last_known"
            vars={{ time: <bdi dir="ltr">{formatDate(a.balance.asOf, { time: true })}</bdi> }}
          />
        </span>
      )}
    </span>
  );
}

/** A statement's opening and closing balance and its lines, in a dialog (account detail and Documents, OG-035 R7). */
export function StatementModal({ statement, onClose }: { statement: Statement | null; onClose(): void }) {
  return (
    <Modal
      open={Boolean(statement)}
      title={t('app.accounts.statement_period', { period: formatPeriod(statement?.period ?? '') })}
      onClose={onClose}
      closeLabel={t('app.common.close')}
    >
      {statement && (
        <div data-testid="statement-view">
          <KeyValue
            items={[
              { label: t('app.accounts.opening_balance'), value: <Amt value={statement.opening} /> },
              { label: t('app.accounts.closing_balance'), value: <Amt value={statement.closing} /> },
            ]}
          />
          <Table
            caption={t('app.accounts.statement_lines')}
            rows={statement.transactions.map((l, i) => ({ ...l, i }))}
            rowKey={(l) => String(l.i)}
            columns={[
              {
                key: 'date',
                header: t('app.accounts.col_date'),
                render: (l) => (l.date ? formatBankDate(l.date) : ''),
              },
              {
                key: 'dir',
                header: t('app.accounts.col_in_or_out'),
                render: (l) => t(l.direction === 'CREDIT' ? 'app.accounts.in' : 'app.accounts.out'),
              },
              {
                key: 'amount',
                header: t('app.accounts.col_amount'),
                align: 'end',
                render: (l) => <Amt value={l.amount} />,
              },
            ]}
          />
        </div>
      )}
    </Modal>
  );
}

/** The states in which an account has closure details (G-634): RESTRICTED holds a balance for the payout. */
const CLOSURE_STATES = new Set(['RESTRICTED', 'CLOSING', 'CLOSED']);

function AccountDetail({ id }: { id: string }) {
  const { api } = useSession();
  const [limit, setLimit] = useState(PAGE);
  const account = useAsync(() => api.account(id), [api, id]);
  const txns = useAsync(() => api.transactions(id, limit), [api, id, limit]);
  const flags = useFeatures();
  const statementsOn = featureOn('statements', flags);
  const statements = useAsync(
    () => (statementsOn ? api.statements(id).catch(() => []) : Promise.resolve([])),
    [api, id, statementsOn],
  );
  const [statement, setStatement] = useState<Statement | null>(null);
  const [direction, setDirection] = useState('all');
  const [statementError, setStatementError] = useState<string | null>(null);
  const [statementMissing, setStatementMissing] = useState(false);
  const openStatement = (period: string) => {
    setStatementError(null);
    setStatementMissing(false);
    api
      .statement(id, period)
      .then(setStatement, (e: unknown) =>
        statementNotAvailable(e) ? setStatementMissing(true) : setStatementError(errorText(e)),
      );
  };
  return (
    <Load state={account} label="account">
      {(a) => (
        <div className="fw-acct" data-testid="account-detail">
          <HeroBand
            className="fw-acct__hero"
            testId="account-hero"
            title={
              <>
                {a.name} <AccountNumber a={a} />
              </>
            }
            label={t('app.accounts.available')}
            figure={
              a.balance ? (
                <span className="og-money" data-mask="">
                  {formatMinor(a.balance.available)}
                </span>
              ) : (
                t('app.accounts.not_known')
              )
            }
            meta={
              institutionLabel(a) ? (
                <span data-testid="account-institution">{institutionLabel(a)}</span>
              ) : undefined
            }
            stats={
              <>
                {a.balance && (
                  <HeroStat tone="neutral" count={<Amt value={a.balance.posted} />}>
                    {t('app.accounts.posted')}
                  </HeroStat>
                )}
                <HeroStat tone={stateStatus(a.status) === 'success' ? 'success' : 'pending'}>
                  {human(a.status)}
                </HeroStat>
                <HeroStat tone="info">{a.currency}</HeroStat>
              </>
            }
          />
          {a.balance?.stale && <p className="fw-stale">{t('app.accounts.stale_balance')}</p>}
          {CLOSURE_STATES.has(a.status) && (
            // G-634, G-635: a closing account says what happens to its balance and payments.
            <Notice
              status="pending"
              action={
                <Link to={`/accounts/${a.id}/closure`} data-testid="account-closure-open">
                  {t('app.accounts.closure.open')}
                </Link>
              }
            >
              <span data-testid="account-closure-notice">{t('app.accounts.closure.notice')}</span>
            </Notice>
          )}
          <div className="fw-grid2">
            <div className="fw-stack">
              <Panel
                title={t('app.accounts.transactions')}
                className="fw-acct__txns"
                headerEnd={
                  <FilterChips
                    label={t('app.accounts.filter_label')}
                    testId="txn-filter"
                    value={direction}
                    onChange={setDirection}
                    options={[
                      { id: 'all', label: t('app.payments.filter.all') },
                      { id: 'CREDIT', label: t('app.mobile.filter.in') },
                      { id: 'DEBIT', label: t('app.mobile.filter.out') },
                    ]}
                  />
                }
              >
                <Load state={txns} label="transactions">
                  {(rows) => (
                    <>
                      <Table
                        hideCaption
                        stack
                        caption={t('app.accounts.transactions_caption')}
                        rows={direction === 'all' ? rows : rows.filter((tx) => tx.direction === direction)}
                        rowKey={(tx) => tx.id}
                        empty={t('app.accounts.no_transactions')}
                        columns={[
                          {
                            key: 'date',
                            header: t('app.accounts.col_date'),
                            render: (tx) => (tx.effectiveDate ? formatBankDate(tx.effectiveDate) : ''),
                          },
                          {
                            key: 'what',
                            header: t('app.accounts.col_description'),
                            // FA-011: who first (as the bank names them), how as secondary text; how alone without a name.
                            // UX-C-08: what it was for (the bank's memo) under the name, or in its place without one.
                            render: (tx) => (
                              <>
                                {tx.counterparty || tx.description ? (
                                  <span
                                    className="fw-txn"
                                    data-testid={`txn-${tx.counterparty ? 'counterparty' : 'description'}-${tx.id}`}
                                  >
                                    <span className="fw-txn__who" data-mask="">
                                      {tx.counterparty || tx.description}
                                    </span>
                                    {tx.counterparty && tx.description && (
                                      <span
                                        className="fw-row__sub"
                                        data-mask=""
                                        data-testid={`txn-description-${tx.id}`}
                                      >
                                        {tx.description}
                                      </span>
                                    )}
                                    <span className="fw-row__sub">{describeTransaction(tx)}</span>
                                  </span>
                                ) : (
                                  describeTransaction(tx)
                                )}
                                {tx.fx && <TxnFx tx={tx} />}
                              </>
                            ),
                          },
                          {
                            key: 'stage',
                            header: t('app.accounts.status'),
                            // FA-011: only a transaction not yet posted carries a chip; a posted one needs no word.
                            render: (tx) =>
                              tx.stage === 'POSTED' ? null : (
                                <StatusChip status={stateStatus(tx.stage)}>{human(tx.stage)}</StatusChip>
                              ),
                          },
                          {
                            key: 'amount',
                            header: t('app.accounts.col_amount'),
                            align: 'end',
                            // FA-011, FA-048: the sign sits against the amount (U+2212 minus) and the pair reads left to right.
                            render: (tx) => (
                              <SignedAmt credit={tx.direction === 'CREDIT'} value={tx.amount} />
                            ),
                          },
                        ]}
                      />
                      {rows.length >= limit && limit < 100 && (
                        <Button
                          variant="secondary"
                          data-testid="show-more"
                          onClick={() => setLimit(Math.min(100, limit + PAGE))}
                        >
                          {t('app.accounts.show_more')}
                        </Button>
                      )}
                    </>
                  )}
                </Load>
              </Panel>
            </div>
            <div className="fw-stack">
              <Panel title={t('app.accounts.details')} padding="flush" className="fw-xpanel">
                <div className="fw-setrows">
                  {institutionLabel(a) && (
                    <SetRow
                      icon="bank"
                      tone="mint"
                      title={t('app.fx.account.held_at')}
                      sub={institutionLabel(a)}
                    />
                  )}
                  <SetRow icon="globe" tone="blue" title={t('app.fx.account.currency')} end={a.currency} />
                  <SetRow
                    icon="shield"
                    title={t('app.accounts.status')}
                    end={<StatusBadge domain="account" state={a.status} label={human(a.status)} />}
                  />
                </div>
              </Panel>
              {a.receiving && <ReceivingDetailsCard account={a} />}
              {statementsOn && (
                <Panel title={t('app.accounts.statements')} padding="flush" className="fw-xpanel">
                  <Load state={statements} label="statements">
                    {(list) =>
                      list.length ? (
                        <ul className="fw-acct__stmts">
                          {list.map((s) => (
                            <li key={s.period}>
                              {statementAvailable(s) ? (
                                <button
                                  className="fw-acct__stmt"
                                  data-testid={`statement-${s.period}`}
                                  onClick={() => openStatement(s.period)}
                                >
                                  <span className="fw-tile fw-tile--neutral" aria-hidden="true">
                                    <LineIcon name="doc" />
                                  </span>
                                  <span className="fw-acct__stmtname">
                                    {t('app.accounts.statement_period', { period: formatPeriod(s.period) })}
                                  </span>
                                  <LineIcon name="arrow" size={16} />
                                </button>
                              ) : (
                                <div
                                  className="fw-acct__stmt fw-acct__stmt--off"
                                  data-testid={`statement-${s.period}`}
                                >
                                  <span className="fw-tile fw-tile--neutral" aria-hidden="true">
                                    <LineIcon name="doc" />
                                  </span>
                                  <span className="fw-acct__stmtname">
                                    {t('app.accounts.statement_period', { period: formatPeriod(s.period) })}
                                    <span className="fw-acct__stmtsub">
                                      {t('app.statements.unavailable_text')}
                                    </span>
                                  </span>
                                  <span className="fw-acct__stmtoff">
                                    {t('app.statements.unavailable_label')}
                                  </span>
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="fw-xpanel__body">{t('app.accounts.no_statements')}</p>
                      )
                    }
                  </Load>
                  {statementError && (
                    <div className="fw-xpanel__body">
                      <Notice status="failure">{statementError}</Notice>
                    </div>
                  )}
                  {statementMissing && (
                    <div className="fw-xpanel__body">
                      <StatementUnavailable />
                    </div>
                  )}
                </Panel>
              )}
              {featureOn('exports', flags) && <ExportActivity accountId={a.id} />}
            </div>
          </div>
          <StatementModal statement={statement} onClose={() => setStatement(null)} />
        </div>
      )}
    </Load>
  );
}

export function AccountsScreen() {
  const { api } = useSession();
  const { id } = useParams();
  const navigate = useNavigate();
  const [n, setN] = useState(0);
  const list = useAsync(() => api.accounts(), [api, n]);
  const fx = useFxFeatures(n);
  const [q, setQ] = useSearchParams();
  const asked = q.get('open');
  const [opening, setOpening] = useState(Boolean(asked));
  // The list is read again once the dialog that opened an account closes, so the dialog stays while it shows details.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opening && opened) {
      setOpened(false);
      setN((x) => x + 1);
    }
  }, [opening, opened]);
  const features = fx.status === 'success' ? fx.data : null;
  // The prototype shows the chosen account under the list at every width; the first one until another is picked.
  const selected = id ?? (list.status === 'success' ? list.data[0]?.id : undefined);
  return (
    <>
      <PageHeader
        title={t('app.accounts.title')}
        subtitle={t('app.accounts.subtitle')}
        actions={
          features && (features.open || features.convert) ? (
            <>
              {features.convert && (
                <Link
                  className="og-btn og-btn--md og-btn--secondary"
                  to="/payments/convert"
                  data-testid="accounts-convert"
                >
                  {t('app.fx.convert.action')}
                </Link>
              )}
              {features.open && (
                <Button data-testid="accounts-open-currency" onClick={() => setOpening(true)}>
                  {t('app.fx.open.action')}
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {features?.open && (
        <OpenCurrencyAccount
          open={opening}
          options={features.options}
          initial={asked}
          onClose={() => {
            setOpening(false);
            if (asked) setQ({}, { replace: true });
          }}
          onOpened={() => setOpened(true)}
        />
      )}
      <Load state={list} label="accounts">
        {(accounts) =>
          accounts.length ? (
            <>
              {
                <ul
                  className="fw-acct__tiles"
                  data-testid="accounts-list"
                  aria-label={t('app.accounts.choose')}
                >
                  {accounts.map((a) => (
                    <li key={a.id}>
                      <button
                        className={`fw-acct__tile${a.id === selected ? ' is-active' : ''}`}
                        data-testid={`account-${a.id}`}
                        aria-current={a.id === selected ? 'true' : undefined}
                        onClick={() => navigate(`/accounts/${a.id}`)}
                      >
                        <span className="fw-acct__tilehead">
                          <strong>{a.name}</strong>
                          <span className="fw-acct__tilenum">
                            <AccountNumber a={a} />
                          </span>
                        </span>
                        <Balance a={a} />
                        {institutionLabel(a) && (
                          <span className="fw-row__sub" data-testid={`account-institution-${a.id}`}>
                            {institutionLabel(a)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              }
              {selected && <AccountDetail id={selected} />}
            </>
          ) : (
            <EmptyState title={t('app.accounts.empty_title')}>{t('app.accounts.empty_text')}</EmptyState>
          )
        }
      </Load>
    </>
  );
}
