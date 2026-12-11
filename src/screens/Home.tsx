import { useMemo, useState, type ReactNode } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { Link } from 'react-router-dom';
import {
  AreaChart,
  Avatar,
  BarChart,
  Button,
  CardFace,
  ChangeBadge,
  CopyText,
  EmptyState,
  Icon,
  IconTile,
  List,
  ListRow,
  Notice,
  PageHeader,
  Panel,
  PanelLink,
  SegmentedControl,
  StatBlock,
  StatusPill,
  type StatBlockProps,
  Tabs,
  type PillTone,
} from '@ongem/design-system';
import { Permission } from '../api/client';
import type { Account, AccountsTotal, Amount, Payment, ReceivingDetails } from '../api/types';
import { ApiError, errorText } from '../api/errors';
import { ACCEPTANCE_ENABLED } from '../acceptance/api';
import { currencyExponent, formatDate, formatMinor, minorToDecimal } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { featureOn, useFeatures } from '../lib/features';
import { planAllows, usePlan } from '../plans/state';
import { needsItems } from '../lib/needs';
import { paymentLabel } from '../lib/states';
import { institutionLabel } from '../lib/fx';
import {
  HISTORY_LIMIT,
  RANGES,
  RANGE_DAYS,
  anchorDay,
  balanceSeries,
  cashFlow,
  changePercent,
  monthStart,
  onTheWay,
  partOfDay,
  previousMonthStart,
  tickIndexes,
  addDays,
  type AccountHistory,
  type Range,
} from '../lib/overview';
import { Select } from '../lib/Select';
import { Skeleton } from '../lib/ui';
import { useSession } from '../session';
import { useWide } from '../lib/useWide';
import { dateLocale, t, tn } from '../i18n';
import { REGION_CONFIG } from '../region';
import { ApplicationSteps } from './ApplicationSteps';
import { NeedsYou } from './NeedsYou';
import { noticeRoute } from './Notifications';
import { payeeName } from './Payments';
import { useFxFeatures } from './fxCommon';
import { AcctLast4, human, Load, stateStatus } from './common';

/** Payments read once for recent activity, the approvals in Needs you and the payments on the way (OG-035 R3, R4). */
export const HOME_PAYMENTS = 20;
const RECENT = 5;

const NO_TOTAL: AccountsTotal = { indicative: null };

/** A read the role may not make counts as nothing waiting, not as a failure. */
const orNone =
  <T,>(none: T) =>
  (e: unknown): T => {
    if (e instanceof ApiError && e.status === 403) return none;
    throw e;
  };

const TONE: Record<string, PillTone> = {
  info: 'info',
  success: 'success',
  failure: 'danger',
  neutral: 'neutral',
  pending: 'warning',
};
const pillTone = (state: string): PillTone => TONE[stateStatus(state)] ?? 'neutral';

/** The design system's money figure takes a decimal amount, with the currency's minor units from the API's table. */
const decimal = (a: Amount) => ({
  amount: minorToDecimal(a),
  currency: a.currency,
  exponent: currencyExponent(a.currency),
});

/** An amount in the app's own format (the currency's minor units), masked in recordings and by the eye toggle. */
function Figure({
  value,
  signed = false,
  inTone = true,
  hidden,
}: {
  value: Amount;
  signed?: boolean;
  /** With `signed`, money in is green; false keeps the money colour (a net total). */
  inTone?: boolean;
  hidden: boolean;
}) {
  if (hidden)
    return (
      <span className="og-money og-money--hidden">
        <span aria-hidden="true">{'••••••'}</span>
        <span className="og-visually-hidden">{t('app.home.amount_hidden')}</span>
      </span>
    );
  const text = formatMinor(value);
  const plus = signed && value.amountMinor > 0;
  return (
    <span className={`og-money${plus && inTone ? ' og-money--in' : ''}`} data-mask="">
      <bdi dir="ltr">{plus ? `+${text}` : text}</bdi>
    </span>
  );
}

/** A short day for a chart axis: 29 Oct (Arabic month names in Arabic, Latin digits). */
const shortDay = (day: string) =>
  new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** An axis figure: US$280K. */
const compact = (currency: string) => (minor: number) => {
  const prefix = formatMinor({ amountMinor: 0, currency }).replace(/[\d.,\s\u00a0]/g, '');
  const n = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
    minor / 100,
  );
  return currency === 'USD' || prefix.length <= 3 ? `${prefix}${n}` : `${prefix} ${n}`;
};

/**
 * Home, the overview (OG-035, design system 1.0.0 founder overview): the greeting and the main actions, the balance with
 * its history, accounts, cards and cash flow, recent and upcoming activity, what needs this person and the team. Every
 * figure is the API's or worked out from it (`lib/overview.ts`); the eye hides every amount on the page.
 */
export function HomeScreen() {
  const { api, can, companyState, mode, currentCompanyId } = useSession();
  const flags = useFeatures();
  const [hidden, setHidden] = useState(false);
  const accounts = useAsync(() => api.accounts(), [api]);
  const apps = useAsync(() => api.applications(), [api]);
  const me = useAsync(() => api.me(), [api]);
  const payments = useAsync(() => api.payments(null, HOME_PAYMENTS), [api]);
  const recipients = useAsync(() => api.recipients().catch(orNone([])), [api]);
  const cardsOn = featureOn('cards', flags);
  const cards = useAsync(
    () => (cardsOn ? api.cards().catch(orNone(null)) : Promise.resolve(null)),
    [api, cardsOn],
  );
  const notices = useAsync(() => api.notifications({ unread: true, limit: 3 }).catch(orNone(null)), [api]);
  // D9: not asked for when the plan leaves scheduled payments out.
  const plan = usePlan();
  const schedulesOn =
    featureOn('scheduled_payments', flags) &&
    planAllows('scheduled_payments', plan) &&
    can(Permission.PAYMENT_VIEW);
  const schedules = useAsync(
    () => (schedulesOn ? api.schedules().catch(orNone([])) : Promise.resolve([])),
    [api, schedulesOn],
  );
  const inviter = can(Permission.MEMBER_INVITE);
  const invites = useAsync(
    () =>
      inviter && currentCompanyId ? api.invites(currentCompanyId).catch(orNone([])) : Promise.resolve([]),
    [api, inviter, currentCompanyId],
  );
  const fx = useFxFeatures();
  const person = me.status === 'success' ? me.data : null;
  const membership = person?.memberships.find((m) => m.companyId === (person.companyId ?? currentCompanyId));
  const accData = accounts.status === 'success' ? accounts.data : null;
  const accs = useMemo(() => accData ?? [], [accData]);
  // OG-049: one currency adds up here; across currencies only the API's indicative total is shown, when it gives one.
  const mixed = new Set(accs.map((a) => a.currency)).size > 1;
  const across = useAsync(
    () => (mixed ? api.accountsTotal().catch(() => NO_TOTAL) : Promise.resolve(NO_TOTAL)),
    [api, mixed],
  );
  const indicative = mixed && across.status === 'success' ? across.data.indicative : null;
  // The chart and the cash flow follow one currency: the only one, or the region's own when there are several.
  const currency = mixed ? REGION_CONFIG.currency : (accs[0]?.currency ?? REGION_CONFIG.currency);
  const inCurrency = useMemo(() => accs.filter((a) => a.currency === currency), [accs, currency]);
  const history = useAsync<AccountHistory[]>(
    () =>
      Promise.all(
        inCurrency.map((account) =>
          api.transactions(account.id, HISTORY_LIMIT).then((transactions) => ({ account, transactions })),
        ),
      ),
    [api, inCurrency],
  );
  const recs = recipients.status === 'success' ? recipients.data : [];
  const app = apps.status === 'success' ? apps.data[0] : undefined;
  const reads = [payments, apps, cards, notices];
  const items = needsItems({
    payments: payments.status === 'success' ? payments.data.items : [],
    canApprove: can(Permission.PAYMENT_APPROVE),
    payee: (p) => payeeName(p, accs, recs),
    applicationState: app?.state,
    applicationId: app?.id,
    cards: cards.status === 'success' && cards.data ? cards.data.items : [],
    notices: notices.status === 'success' && notices.data ? notices.data.items : [],
    noticeTo: noticeRoute,
  });
  const active = companyState === 'ACTIVE';
  const canPay = can(Permission.PAYMENT_CREATE);
  const canAddMoney = canPay && active && featureOn('add_money', flags);
  const canExchange = canPay && active && fx.status === 'success' && fx.data.convert;
  const canGetPaid = ACCEPTANCE_ENABLED && featureOn('get_paid', flags);
  const helpOn = featureOn('support', flags);
  const part = partOfDay(new Date(), REGION_CONFIG.timeZone);
  return (
    <div className="fw-ov">
      <PageHeader
        size="lg"
        title={
          person?.legalFirstName
            ? t(`app.home.greeting.${part}`, { name: person.legalFirstName })
            : t('app.home.hello')
        }
        subtitle={t('app.home.subtitle')}
        actions={
          <div className="fw-home-actions" data-testid="home-actions">
            {canPay && (
              <Link
                className="og-btn og-btn--primary og-btn--lg"
                to="/payments/new"
                data-testid="home-new-payment"
              >
                <Icon name="send" />
                {t('app.home.send_money')}
              </Link>
            )}
            {canExchange && (
              <Link
                className="og-btn og-btn--secondary og-btn--lg"
                to="/payments/convert"
                data-testid="home-exchange"
              >
                <Icon name="exchange" />
                {t('app.home.exchange')}
              </Link>
            )}
            {canGetPaid && (
              <Link
                className="og-btn og-btn--secondary og-btn--lg"
                to="/get-paid"
                data-testid="home-get-paid"
              >
                <Icon name="download" />
                {t('app.nav.get_paid')}
              </Link>
            )}
            {canAddMoney && (
              <Link
                className="og-btn og-btn--secondary og-btn--lg"
                to="/payments/top-up"
                data-testid="home-add-money"
              >
                {t('app.home.add_money')}
              </Link>
            )}
          </div>
        }
      />
      {app && app.state !== 'ACTIVE' && <ApplicationSteps state={app.state} />}
      <div className="fw-ov__grid" data-testid="home-grid">
        <Panel
          className="fw-ov__hero"
          padding="flush"
          aria-label={t('app.home.balance_label')}
          data-testid="home-balance"
        >
          <div className="fw-ov__balance">
            <Load state={accounts} label="accounts">
              {(list) => (
                <BalanceFigures
                  list={list}
                  mixed={mixed}
                  indicative={indicative}
                  payments={payments.status === 'success' ? payments.data.items : []}
                  hidden={hidden}
                  onHidden={setHidden}
                  change={
                    history.status === 'success' && inCurrency.length === list.length
                      ? (r) => {
                          const anchor = anchorDay(inCurrency, REGION_CONFIG.timeZone);
                          return anchor
                            ? changePercent(
                                balanceSeries(history.data, anchor, RANGE_DAYS[r], REGION_CONFIG.timeZone),
                              )
                            : null;
                        }
                      : undefined
                  }
                />
              )}
            </Load>
          </div>
          <BalanceChart
            sample={
              mode === 'demo' ? (
                // FA-057: the same "Sample data" mark as the app's balance card.
                <span className="fw-ov__sample" data-testid="home-sample">
                  <StatusPill tone="neutral">{t('app.home.sample_data')}</StatusPill>
                </span>
              ) : null
            }
            accounts={inCurrency}
            history={history}
            currency={currency}
            mixed={mixed}
            hidden={hidden}
          />
        </Panel>
        <div className="fw-ov__three">
          <AccountsPanel
            accounts={accounts}
            mixed={mixed}
            currency={currency}
            hidden={hidden}
            offer={
              fx.status === 'success' && fx.data.open && can(Permission.ACCOUNT_OPEN)
                ? fx.data.options.items
                    .filter((o) => !o.open && !accs.some((a) => a.currency === o.currency))
                    .map((o) => o.currency)
                : []
            }
          />
          {cardsOn && cards.status !== 'error' && (cards.status === 'loading' || cards.data) && (
            <CardsPanel
              cards={cards.status === 'success' && cards.data ? cards.data.items : null}
              company={membership?.companyName ?? ''}
            />
          )}
          <CashFlowPanel
            history={history}
            accounts={inCurrency}
            currency={currency}
            mixed={mixed}
            hidden={hidden}
          />
        </div>
        <div className="fw-ov__two">
          <ActivityPanel
            payments={payments}
            upcoming={[
              ...(schedules.status === 'success' && Array.isArray(schedules.data)
                ? schedules.data
                    .filter((s) => s.state.toUpperCase() === 'ACTIVE' && s.nextRunOn)
                    .map((s) => ({
                      id: s.id,
                      payee:
                        recs.find((r) => r.id === s.recipientId)?.name ?? t('app.payments.tabs.scheduled'),
                      rail: s.rail,
                      day: s.nextRunOn!,
                      amount: s.amount,
                      state: 'SCHEDULED',
                      to: '/payments/schedules',
                    }))
                : []),
              ...(payments.status === 'success'
                ? payments.data.items
                    .filter((p) => p.state === 'PENDING_APPROVAL')
                    .map((p) => ({
                      id: p.id,
                      payee: payeeName(p, accs, recs),
                      rail: p.rail,
                      day: p.createdAt ?? '',
                      amount: p.amount,
                      state: p.state,
                      to: `/payments/${p.id}`,
                    }))
                : []),
            ]}
            payee={(p) => payeeName(p, accs, recs)}
            hidden={hidden}
            upcomingFailed={
              schedules.status === 'error' || payments.status === 'error'
                ? () => [schedules, payments].filter((r) => r.status === 'error').forEach((r) => r.reload())
                : undefined
            }
          />
          <div className="fw-ov__side">
            <NeedsYou
              items={items}
              loading={reads.some((r) => r.status === 'loading')}
              failed={reads.some((r) => r.status === 'error')}
              onRetry={() => reads.filter((r) => r.status === 'error').forEach((r) => r.reload())}
              headerAction={
                helpOn ? (
                  <Link className="og-panel__link" to="/support/new" data-testid="home-help">
                    {t('app.home.ask_for_help')}
                  </Link>
                ) : undefined
              }
            />
            <TeamPanel
              name={
                [person?.legalFirstName, person?.legalLastName].filter(Boolean).join(' ') ||
                person?.email ||
                ''
              }
              role={membership?.role ?? null}
              invites={invites.status === 'success' && Array.isArray(invites.data) ? invites.data : []}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The figures at the start of the balance panel: the total, its change, what is available and what is on hold. */
function BalanceFigures({
  list,
  mixed,
  indicative,
  payments,
  hidden,
  onHidden,
  change,
}: {
  list: Account[];
  mixed: boolean;
  indicative: AccountsTotal['indicative'];
  payments: Payment[];
  hidden: boolean;
  onHidden(h: boolean): void;
  change?: (r: Range) => number | null;
}) {
  // UX-A-04: a total over an account whose balance is not known is not known, never a zero.
  const sum = (pick: (a: Account) => number | undefined): number | null =>
    list.reduce<number | null>((s, a) => {
      const v = pick(a);
      return s === null || v === undefined ? null : s + v;
    }, 0);
  const cur = list[0]?.currency ?? REGION_CONFIG.currency;
  const posted = sum((a) => a.balance?.posted.amountMinor);
  const available = sum((a) => a.balance?.available.amountMinor);
  const hold = posted === null || available === null ? null : Math.max(0, posted - available);
  const shown = (minor: number | null) =>
    minor === null ? null : decimal({ amountMinor: minor, currency: cur });
  const moving = onTheWay(payments);
  const pct = change?.('30d') ?? null;
  if (mixed && !indicative)
    return (
      <div className="fw-ov__figures">
        <h2 className="fw-ov__mixed-title">{t('app.accounts.title')}</h2>
        <p className="fw-row__sub">{t('app.home.mixed_note')}</p>
      </div>
    );
  if (mixed && indicative)
    return (
      <div className="fw-ov__figures fw-indicative" data-testid="home-indicative">
        <div className="fw-total" data-testid="home-total" data-mask="">
          <StatBlock
            label={t('app.home.indicative_total', { currency: indicative.amount.currency })}
            size="xl"
            hideable
            hidden={hidden}
            onHiddenChange={onHidden}
            value={decimal(indicative.amount)}
          />
        </div>
        <p className="fw-indicative__note">{t('app.home.indicative_note')}</p>
      </div>
    );
  return (
    <div className="fw-ov__figures">
      <div className="fw-total" data-testid="home-total" data-mask="">
        <KnownStat
          label={t('app.home.total', { currency: cur })}
          size="xl"
          hint={t('app.home.total_hint', { currency: cur })}
          hideable
          hidden={hidden}
          onHiddenChange={onHidden}
          value={shown(posted)}
          meta={
            pct !== null ? (
              <>
                <ChangeBadge value={pct} />
                <span>{t('app.home.change.30d')}</span>
              </>
            ) : undefined
          }
        />
      </div>
      <div className="fw-ov__split" data-mask="">
        <KnownStat
          label={t('app.home.available_label')}
          size="md"
          hidden={hidden}
          value={shown(available)}
          meta={t('app.home.available_meta')}
        />
        <KnownStat
          label={t('app.home.on_hold')}
          size="md"
          hidden={hidden}
          value={shown(hold)}
          meta={
            moving > 0 ? (
              <Link className="fw-ov__inline" to="/payments" data-testid="home-on-the-way">
                {tn('app.home.on_the_way', moving, { count: moving })}
                <Icon name="chevronRight" size="sm" />
              </Link>
            ) : (
              t('app.home.on_hold_meta')
            )
          }
        />
      </div>
    </div>
  );
}

/** UX-A-04: a StatBlock whose figure may be not known; then the same block says so instead of a zero. */
function KnownStat({
  value,
  ...rest
}: Omit<StatBlockProps, 'value'> & { value: StatBlockProps['value'] | null }) {
  if (value !== null) return <StatBlock value={value} {...rest} />;
  return (
    <div className={`og-stat-block og-stat-block--${rest.size ?? 'lg'}`} data-unknown="">
      <div className="og-stat-block__label">
        <span>{rest.label}</span>
      </div>
      <div className="og-stat-block__value fw-unknown">{t('app.accounts.not_known')}</div>
      {rest.meta && <div className="og-stat-block__meta">{rest.meta}</div>}
    </div>
  );
}

/** The balance over 7, 30 or 90 days or a year, rebuilt from posted transactions (no history endpoint yet). */
function BalanceChart({
  sample,
  accounts,
  history,
  currency,
  mixed,
  hidden,
}: {
  sample: ReactNode;
  accounts: Account[];
  history: ReturnType<typeof useAsync<AccountHistory[]>>;
  currency: string;
  mixed: boolean;
  hidden: boolean;
}) {
  const [range, setRange] = useState<Range>('30d');
  const wide = useWide();
  const anchor = anchorDay(accounts, REGION_CONFIG.timeZone);
  const series =
    history.status === 'success' && anchor
      ? balanceSeries(history.data, anchor, RANGE_DAYS[range], REGION_CONFIG.timeZone)
      : null;
  const fmt = hidden ? () => '•••' : compact(currency);
  return (
    <div className="fw-ov__chart" data-testid="home-chart">
      <div className="fw-ov__chart-head">
        {sample}
        <SegmentedControl
          label={t('app.home.range_label')}
          value={range}
          onChange={setRange}
          options={RANGES.map((r) => ({
            value: r,
            label: t(`app.home.range.${r}`),
            ariaLabel: t(`app.home.range_long.${r}`),
          }))}
        />
      </div>
      {history.status === 'loading' ? (
        <Skeleton label={t('app.home.chart_loading')} />
      ) : history.status === 'error' ? (
        <p className="fw-row__sub" data-testid="home-chart-error">
          {t('app.home.chart_error', { error: errorText(history.error) })}{' '}
          <button type="button" className="og-panel__link" onClick={history.reload}>
            {t('app.common.try_again')}
          </button>
        </p>
      ) : !series || series.points.length < 2 ? (
        <EmptyState title={t('app.home.chart_empty')} />
      ) : (
        <>
          <div data-mask="">
            <AreaChart
              label={t('app.home.chart_label', { range: t(`app.home.range_long.${range}`), currency })}
              data={series.points.map((p) => ({ label: shortDay(p.day), value: p.value }))}
              format={fmt}
              ticks={tickIndexes(series.points.length, wide ? 5 : 3)}
            />
          </div>
          {(series.truncated || mixed) && (
            <p className="fw-row__sub" data-testid="home-chart-note">
              {series.truncated &&
                t('app.home.covers_from', { date: formatDate(`${series.points[0]!.day}T12:00:00Z`) })}
              {series.truncated && mixed && ' '}
              {mixed && t('app.home.only_currency', { currency })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Accounts: each with its masked last four and available balance, the local details on request, other currencies. */
function AccountsPanel({
  accounts,
  mixed,
  currency,
  hidden,
  offer,
}: {
  accounts: ReturnType<typeof useAsync<Account[]>>;
  mixed: boolean;
  currency: string;
  hidden: boolean;
  offer: string[];
}) {
  return (
    <Panel
      title={t('app.accounts.title')}
      headerEnd={<PanelLink label={t('app.home.view_all')} to="/accounts" />}
    >
      <Load state={accounts} label="accounts">
        {(list) => {
          if (!list.length) return <EmptyState title={t('app.home.no_accounts')} />;
          // OG-049: more than three accounts read as one list; otherwise the region's currency first, others in a row.
          const many = list.length > 3;
          const main = many ? list : list.filter((a) => a.currency === currency);
          const others = many ? [] : list.filter((a) => a.currency !== currency);
          const first = main.find((a) => a.receiving) ?? null;
          return (
            <div data-testid="home-breakdown" className={many ? 'fw-breakdown--list' : undefined}>
              <List label={t('app.accounts.title')}>
                {main.map((a) => (
                  <ListRow
                    key={a.id}
                    to={`/accounts/${a.id}`}
                    leading={
                      <Avatar name={a.currency} initials={a.currency} size="md">
                        <span className="fw-ov__ccy">{a.currency}</span>
                      </Avatar>
                    }
                    title={a.name}
                    subtitle={
                      <>
                        <AcctLast4 value={a.last4} />
                        {institutionLabel(a) && (
                          <span className="fw-ov__institution" data-testid={`home-institution-${a.id}`}>
                            {institutionLabel(a)}
                          </span>
                        )}
                      </>
                    }
                    value={a.balance ? <Figure value={a.balance.available} hidden={hidden} /> : undefined}
                  />
                ))}
                {first && <ReceivingRows account={first} />}
                {others.length > 0 && (
                  <ListRow
                    to="/accounts"
                    leading={<IconTile icon="globe" />}
                    title={t('app.home.other_balances', {
                      currencies: Array.from(new Set(others.map((a) => a.currency))).join(', '),
                    })}
                    subtitle={tn('app.home.other_accounts', others.length, { count: others.length })}
                  />
                )}
                {!mixed && others.length === 0 && offer.length > 0 && (
                  <ListRow
                    to="/accounts"
                    leading={<IconTile icon="globe" />}
                    title={t('app.home.open_currency', { currencies: offer.join(', ') })}
                    subtitle={t('app.home.open_currency_sub')}
                  />
                )}
              </List>
            </div>
          );
        }}
      </Load>
    </Panel>
  );
}

/**
 * The account's local details for a payer (routing and account number, or IBAN), read from the API only when asked and
 * kept on this screen only; until then the masked last four is all that shows.
 */
function ReceivingRows({ account }: { account: Account }) {
  const { api } = useSession();
  const [details, setDetails] = useState<ReceivingDetails | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const show = async () => {
    setState('loading');
    try {
      setDetails(await api.receivingDetails(account.id));
      setState('idle');
    } catch {
      setState('error');
    }
  };
  if (!details)
    return (
      <ListRow
        leading={<IconTile icon="lock" />}
        title={t('app.home.receiving_title')}
        subtitle={state === 'error' ? t('app.home.receiving_error') : t('app.home.receiving_sub')}
        value={
          <button
            type="button"
            className="og-panel__link"
            onClick={() => void show()}
            disabled={state === 'loading'}
            data-testid="home-receiving-show"
          >
            {t('app.fx.receiving.show')}
          </button>
        }
      />
    );
  const rows: {
    key: string;
    label: string;
    sub?: string;
    value: string;
    display?: string;
    masked?: boolean;
  }[] = [];
  if (details.routingNumber)
    rows.push({
      key: 'routing',
      label: t('app.fx.receiving.routing_number'),
      sub: t('app.home.routing_sub'),
      value: details.routingNumber,
      display: details.routingNumber.replace(/(\d{3})(?=\d)/g, '$1 '),
    });
  if (details.accountNumber)
    rows.push({
      key: 'account',
      label: t('app.fx.receiving.account_number'),
      sub: account.name,
      value: details.accountNumber,
      masked: true,
    });
  if (details.iban)
    rows.push({ key: 'iban', label: t('app.fx.receiving.iban'), value: details.iban, masked: true });
  return (
    <>
      {rows.map((r) => (
        <ListRow
          key={r.key}
          leading={<IconTile icon={r.key === 'routing' ? 'bank' : 'lock'} />}
          title={r.label}
          subtitle={r.sub}
          value={
            <span data-mask="" data-testid={`home-receiving-${r.key}`}>
              <CopyText value={r.value} display={r.display} masked={r.masked} label={r.label} />
            </span>
          }
        />
      ))}
    </>
  );
}

/** Cards: the face of the first card, then the physical card waiting for activation and the virtual cards by state. */
function CardsPanel({
  cards,
  company,
}: {
  cards: { id: string; form: string; state: string; last4: string }[] | null;
  company: string;
}) {
  return (
    <Panel
      title={t('app.cards.title')}
      headerEnd={<PanelLink label={t('app.home.manage')} to="/cards" />}
      data-testid="home-cards"
    >
      {!cards ? (
        <Skeleton label={t('app.common.loading.cards')} />
      ) : !cards.length ? (
        <EmptyState title={t('app.home.no_cards')} />
      ) : (
        (() => {
          const face = cards.find((c) => c.state === 'ACTIVE') ?? cards[0]!;
          const physicalPending = cards.filter((c) => c.form === 'PHYSICAL' && c.state === 'PENDING');
          const virtual = cards.filter((c) => c.form !== 'PHYSICAL');
          const activeV = virtual.filter((c) => c.state === 'ACTIVE').length;
          const frozenV = virtual.filter((c) => c.state === 'FROZEN').length;
          const parts = [
            activeV ? tn('app.home.cards_active', activeV, { count: activeV }) : null,
            frozenV ? tn('app.home.cards_frozen', frozenV, { count: frozenV }) : null,
          ].filter(Boolean);
          return (
            <>
              <div className="fw-ov__cardslot" data-mask="">
                <CardFace
                  holder={company}
                  kind={human(face.form)}
                  last4={face.last4}
                  base={face.form === 'PHYSICAL' ? 'white' : 'brand'}
                  stacked={cards.length > 1}
                  frozen={face.state === 'FROZEN'}
                  frozenLabel={human('FROZEN')}
                />
              </div>
              {(physicalPending.length > 0 || parts.length > 0) && (
                <List label={t('app.cards.title')}>
                  {physicalPending.length > 0 && (
                    <ListRow
                      to={`/cards/${physicalPending[0]!.id}`}
                      leading={<Icon name="cards" />}
                      title={t('app.home.physical_card')}
                      status={<StatusPill tone="warning">{t('app.home.not_activated')}</StatusPill>}
                    />
                  )}
                  {parts.length > 0 && (
                    <ListRow
                      to="/cards"
                      leading={<Icon name="cards" />}
                      title={t('app.home.virtual_cards')}
                      value={<span className="fw-row__sub">{parts.join(t('app.home.list_separator'))}</span>}
                    />
                  )}
                </List>
              )}
            </>
          );
        })()
      )}
    </Panel>
  );
}

/** Money in and out by day this month or last, from posted transactions (no cash flow endpoint yet). */
function CashFlowPanel({
  history,
  accounts,
  currency,
  mixed,
  hidden,
}: {
  history: ReturnType<typeof useAsync<AccountHistory[]>>;
  accounts: Account[];
  currency: string;
  mixed: boolean;
  hidden: boolean;
}) {
  const [period, setPeriod] = useState('this');
  const wide = useWide();
  const anchor = anchorDay(accounts, REGION_CONFIG.timeZone);
  const from = anchor ? (period === 'this' ? monthStart(anchor) : previousMonthStart(anchor)) : null;
  const to = anchor && from ? (period === 'this' ? anchor : addDays(monthStart(anchor), -1)) : null;
  const flow =
    history.status === 'success' && from && to
      ? cashFlow(history.data, from, to, REGION_CONFIG.timeZone)
      : null;
  const amount = (minor: number) => ({ amountMinor: minor, currency });
  return (
    <Panel
      title={t('app.home.cash_flow')}
      data-testid="home-cash-flow"
      headerEnd={
        <Select
          aria-label={t('app.home.cash_flow_period')}
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'this', label: t('app.home.this_month') },
            { value: 'last', label: t('app.home.last_month') },
          ]}
        />
      }
    >
      {history.status === 'loading' ? (
        <Skeleton label={t('app.home.chart_loading')} />
      ) : history.status === 'error' ? (
        <p className="fw-row__sub">{t('app.home.chart_error', { error: errorText(history.error) })}</p>
      ) : !flow ? (
        <EmptyState title={t('app.home.chart_empty')} />
      ) : (
        <>
          <div className="fw-ov__flowtotal" data-mask="" data-testid="home-net">
            <span className="og-visually-hidden">{t('app.home.net')}</span>
            <Figure value={amount(flow.in - flow.out)} signed inTone={false} hidden={hidden} />
          </div>
          <div className="fw-ov__flow" data-mask="">
            <StatBlock
              label={t('app.home.money_in')}
              marker="series2"
              size="md"
              hidden={hidden}
              value={decimal(amount(flow.in))}
            />
            <StatBlock
              label={t('app.home.money_out')}
              marker="series1"
              size="md"
              hidden={hidden}
              value={decimal(amount(flow.out))}
            />
          </div>
          <div data-mask="">
            <BarChart
              label={t('app.home.cash_flow_label', {
                period: period === 'this' ? t('app.home.this_month') : t('app.home.last_month'),
              })}
              series={[t('app.home.money_in'), t('app.home.money_out')]}
              data={flow.days.map((d) => ({ label: shortDay(d.day), values: [d.in, d.out] }))}
              ticks={tickIndexes(flow.days.length, wide ? 5 : 3)}
              format={hidden ? () => '•••' : (v) => formatMinor(amount(v))}
              height="sm"
            />
          </div>
          {(flow.coversFrom || mixed) && (
            <p className="fw-row__sub" data-testid="home-flow-note">
              {flow.coversFrom &&
                t('app.home.covers_from', { date: formatDate(`${flow.coversFrom}T12:00:00Z`) })}
              {flow.coversFrom && mixed && ' '}
              {mixed && t('app.home.only_currency', { currency })}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

interface Upcoming {
  id: string;
  payee: string;
  rail: string;
  day: string;
  amount: Amount;
  state: string;
  to: string;
}

const railWord = (rail: string) => REGION_CONFIG.railNames[rail] ?? human(rail);
const isIn = (p: Payment) => !!p.fundingSourceId;

/** Recent payments by payee and what is coming: scheduled payments and payments waiting for approval. */
function ActivityPanel({
  payments,
  upcoming,
  payee,
  hidden,
  upcomingFailed,
}: {
  payments: ReturnType<typeof useAsync<{ items: Payment[] }>>;
  upcoming: Upcoming[];
  payee(p: Payment): string;
  hidden: boolean;
  /** UX-A-04: a read behind the upcoming list failed; its retry. Never "nothing upcoming" then. */
  upcomingFailed?: () => void;
}) {
  const [tab, setTab] = useState('recent');
  const row = (
    key: string,
    testId: string,
    inbound: boolean,
    title: string,
    rail: string,
    day: string,
    state: string,
    label: ReactNode,
    amount: Amount,
    to: string,
  ) => (
    <ListRow
      key={key}
      to={to}
      leading={
        <IconTile icon={inbound ? 'arrowDownLeft' : 'arrowUpRight'} tone={inbound ? 'success' : 'primary'} />
      }
      title={
        <span className="fw-row__payee" data-testid={testId}>
          {title}
        </span>
      }
      subtitle={t(inbound ? 'app.accounts.txn_in' : 'app.accounts.txn_out', { rail: railWord(rail) })}
      meta={day ? formatDate(day) : undefined}
      status={
        <StatusBadge domain="payment" state={state} tone={pillTone(state)} label={label} explain={false} />
      }
      value={
        <Figure
          value={inbound ? amount : { ...amount, amountMinor: -Math.abs(amount.amountMinor) }}
          signed={inbound}
          hidden={hidden}
        />
      }
    />
  );
  return (
    <Panel className="fw-ov__activity" data-testid="home-recent" aria-label={t('app.home.recent_activity')}>
      <Tabs
        label={t('app.home.activity')}
        value={tab}
        onChange={setTab}
        end={<PanelLink label={t('app.home.view_all')} to="/payments" />}
        items={[
          {
            id: 'recent',
            label: t('app.home.recent_activity'),
            content: (
              <Load state={payments} label="payments">
                {(page) =>
                  page.items.length ? (
                    <div data-testid="recent-list">
                      <List label={t('app.home.recent_activity')}>
                        {page.items
                          .slice(0, RECENT)
                          .map((p) =>
                            row(
                              p.id,
                              `recent-${p.id}`,
                              isIn(p),
                              payee(p),
                              p.rail,
                              p.createdAt ?? '',
                              p.state,
                              paymentLabel(p.state),
                              p.amount,
                              `/payments/${p.id}`,
                            ),
                          )}
                      </List>
                    </div>
                  ) : (
                    <EmptyState title={t('app.home.no_payments')} />
                  )
                }
              </Load>
            ),
          },
          {
            id: 'upcoming',
            label: upcoming.length
              ? t('app.home.upcoming_count', { count: upcoming.length })
              : t('app.home.upcoming'),
            content: upcoming.length ? (
              <List label={t('app.home.upcoming')}>
                {upcoming.map((u) =>
                  row(
                    u.id,
                    `upcoming-${u.id}`,
                    false,
                    u.payee,
                    u.rail,
                    u.day,
                    u.state,
                    u.state === 'SCHEDULED' ? t('app.payments.tabs.scheduled') : paymentLabel(u.state),
                    u.amount,
                    u.to,
                  ),
                )}
              </List>
            ) : upcomingFailed ? (
              <Notice
                status="failure"
                action={
                  <Button variant="secondary" onClick={upcomingFailed}>
                    {t('app.common.try_again')}
                  </Button>
                }
              >
                <span data-testid="home-upcoming-error">{t('app.home.upcoming_error')}</span>
              </Notice>
            ) : (
              <EmptyState title={t('app.home.no_upcoming')} />
            ),
          },
        ]}
      />
    </Panel>
  );
}

/** Team: this person and, for those who may invite, the people who joined and those invited (emails, no names yet). */
function TeamPanel({
  name,
  role,
  invites,
}: {
  name: string;
  role: string | null;
  invites: { id: string; email: string; role: string; state: string }[];
}) {
  const joined = invites.filter((i) => i.state === 'ACCEPTED');
  const waiting = invites.filter((i) => i.state === 'PENDING');
  return (
    <Panel
      title={t('app.team.title')}
      headerEnd={<PanelLink label={t('app.home.manage')} to="/team" />}
      data-testid="home-team"
    >
      {!name ? (
        <Skeleton label={t('app.common.loading.other', { what: t('app.team.title') })} />
      ) : (
        <List label={t('app.team.title')}>
          <ListRow
            to="/team"
            leading={<Avatar name={name} />}
            title={name}
            subtitle={[role ? human(role) : null, t('app.team.you')]
              .filter(Boolean)
              .join(t('app.home.list_separator'))}
          />
          {joined.map((i) => (
            <ListRow
              key={i.id}
              to="/team"
              leading={<Avatar name={i.email} />}
              title={i.email}
              subtitle={human(i.role)}
            />
          ))}
          {waiting.map((i) => (
            <ListRow
              key={i.id}
              to="/team"
              leading={<Avatar name={i.email} />}
              title={i.email}
              subtitle={human(i.role)}
              status={
                <StatusBadge
                  domain="invitation"
                  state="PENDING"
                  label={t('app.home.invited')}
                  explain={false}
                />
              }
            />
          ))}
        </List>
      )}
    </Panel>
  );
}
