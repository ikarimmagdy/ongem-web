import type { Account, Payment, Transaction } from '../api/types';

/**
 * The overview's figures (design system 1.0.0 founder overview), worked out from what the API gives today: there is no
 * balance history or cash flow endpoint, so both come from an account's posted transactions, walked back from its
 * posted balance. Pure functions over bank days (`YYYY-MM-DD`), so they are tested without a clock.
 */

/** How many transactions the overview reads per account (the API's most). */
export const HISTORY_LIMIT = 100;

/** Payment states in which the money has left the available balance but has not settled yet. */
export const ON_THE_WAY = ['SUBMITTED', 'SENT', 'PRECHECKED', 'BANK_REVIEW'];

export type Range = '7d' | '30d' | '90d' | '1y';
export const RANGES: Range[] = ['7d', '30d', '90d', '1y'];
export const RANGE_DAYS: Record<Range, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

/** The bank day of an instant in [timeZone]. */
export function dayIn(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** [day] moved by [n] days. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The day a posted transaction counts on: the bank's effective date, else when it posted. */
export function txnDay(tx: Transaction, timeZone: string): string | null {
  if (tx.effectiveDate) return tx.effectiveDate.slice(0, 10);
  if (tx.postedAt) return dayIn(tx.postedAt, timeZone);
  return null;
}

const posted = (tx: Transaction) => tx.stage.toUpperCase() === 'POSTED';
const signed = (tx: Transaction) =>
  tx.direction.toUpperCase() === 'CREDIT' ? tx.amount.amountMinor : -tx.amount.amountMinor;

export interface AccountHistory {
  account: Account;
  transactions: Transaction[];
}

/** The newest balance time across [accounts]: the day every figure is anchored to. */
export function anchorDay(accounts: Account[], timeZone: string): string | null {
  const times = accounts.map((a) => a.balance?.asOf).filter((x): x is string => !!x);
  if (!times.length) return null;
  const newest = times.reduce((a, b) => (new Date(b) > new Date(a) ? b : a));
  return dayIn(newest, timeZone);
}

/**
 * The first day whose closing balance is known: an account whose read hit the limit is known back to its oldest
 * transaction only; the others are known all the way back. Null when every account is complete.
 */
export function knownFrom(histories: AccountHistory[], timeZone: string): string | null {
  let from: string | null = null;
  for (const h of histories) {
    if (h.transactions.length < HISTORY_LIMIT) continue;
    const days = h.transactions.map((tx) => txnDay(tx, timeZone)).filter((d): d is string => !!d);
    if (!days.length) continue;
    const oldest = days.reduce((a, b) => (b < a ? b : a));
    if (!from || oldest > from) from = oldest;
  }
  return from;
}

export interface BalanceSeries {
  /** One closing balance (minor units) per day, oldest first. */
  points: { day: string; value: number }[];
  /** True when the read limit cut the range short: `points` start later than asked. */
  truncated: boolean;
}

/**
 * The summed posted balance at the close of each day of the [days] up to [anchor]: each account's posted balance less
 * its posted transactions after that day. Starts later than asked when a read limit leaves earlier days unknown.
 */
export function balanceSeries(
  histories: AccountHistory[],
  anchor: string,
  days: number,
  timeZone: string,
): BalanceSeries {
  const wanted = addDays(anchor, -(days - 1));
  const sound = knownFrom(histories, timeZone);
  const start = sound && sound > wanted ? sound : wanted;
  const now = histories.reduce((s, h) => s + (h.account.balance?.posted.amountMinor ?? 0), 0);
  const moves = histories.flatMap((h) =>
    h.transactions
      .filter(posted)
      .map((tx) => ({ day: txnDay(tx, timeZone), amount: signed(tx) }))
      .filter((m): m is { day: string; amount: number } => !!m.day),
  );
  const points: { day: string; value: number }[] = [];
  for (let day = start; day <= anchor; day = addDays(day, 1)) {
    const after = moves.filter((m) => m.day > day).reduce((s, m) => s + m.amount, 0);
    points.push({ day, value: now - after });
  }
  return { points, truncated: start > wanted };
}

/** The change over the series in percent, or null when it cannot be said (cut short, or nothing at the start). */
export function changePercent(series: BalanceSeries): number | null {
  const first = series.points[0];
  const last = series.points[series.points.length - 1];
  if (series.truncated || !first || !last || first.value <= 0) return null;
  return Math.round(((last.value - first.value) / first.value) * 1000) / 10;
}

export interface CashFlow {
  in: number;
  out: number;
  /** Money in and out per day of the period, oldest first. */
  days: { day: string; in: number; out: number }[];
  /** The first day the figures cover, when a read limit starts them after the period's first day. */
  coversFrom: string | null;
}

/** The first day of the month of [day], and of the month before it. */
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
export const previousMonthStart = (day: string) => monthStart(addDays(monthStart(day), -1));

/** Posted money in (credits) and out (debits) by day, from [from] to [to] inclusive. */
export function cashFlow(histories: AccountHistory[], from: string, to: string, timeZone: string): CashFlow {
  const sound = knownFrom(histories, timeZone);
  const start = sound && sound > from ? sound : from;
  const days: CashFlow['days'] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push({ day, in: 0, out: 0 });
  const index = new Map(days.map((d, i) => [d.day, i]));
  for (const h of histories)
    for (const tx of h.transactions) {
      if (!posted(tx)) continue;
      const day = txnDay(tx, timeZone);
      const i = day && day >= start ? index.get(day) : undefined;
      if (i === undefined) continue;
      const slot = days[i]!;
      if (tx.direction.toUpperCase() === 'CREDIT') slot.in += tx.amount.amountMinor;
      else slot.out += tx.amount.amountMinor;
    }
  return {
    in: days.reduce((s, d) => s + d.in, 0),
    out: days.reduce((s, d) => s + d.out, 0),
    days,
    coversFrom: start > from ? start : null,
  };
}

/** Payments whose money is on its way (it has left the available balance, not yet settled). */
export const onTheWay = (payments: Payment[]) =>
  payments.filter((p) => ON_THE_WAY.includes(p.state.toUpperCase())).length;

/** Morning before 12, afternoon before 18, evening after, in the bank's time zone. */
export function partOfDay(now: Date, timeZone: string): 'morning' | 'afternoon' | 'evening' {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now),
  );
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}

/** Indexes of about [count] evenly spaced points, the first and last included. */
export function tickIndexes(length: number, count = 5): number[] {
  if (length <= 1) return length ? [0] : [];
  const n = Math.min(count, length);
  return Array.from(new Set(Array.from({ length: n }, (_, i) => Math.round((i * (length - 1)) / (n - 1)))));
}
