import type { Account, Transaction } from '../api/types';
import {
  HISTORY_LIMIT,
  addDays,
  anchorDay,
  balanceSeries,
  cashFlow,
  changePercent,
  onTheWay,
  partOfDay,
  previousMonthStart,
  tickIndexes,
} from './overview';

const TZ = 'America/New_York';
const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });
const account = (posted: number, available = posted, asOf = '2026-10-29T14:40:00Z'): Account => ({
  id: 'acc',
  name: 'Operating',
  status: 'ACTIVE',
  currency: 'USD',
  balance: { posted: usd(posted), available: usd(available), asOf },
});
const tx = (day: string, direction: 'CREDIT' | 'DEBIT', amount: number, stage = 'POSTED'): Transaction => ({
  id: `${day}-${direction}-${amount}`,
  stage,
  direction,
  amount: usd(amount),
  origin: 'PROVIDER',
  effectiveDate: day,
});

describe('overview figures from posted transactions (design system 1.0.0 overview)', () => {
  it('DS1_OV_1 the balance walks back from the posted balance; pending lines do not count', () => {
    const h = [
      {
        account: account(10_000),
        transactions: [
          tx('2026-10-29', 'CREDIT', 3_000),
          tx('2026-10-28', 'DEBIT', 1_000),
          tx('2026-10-29', 'DEBIT', 500, 'PENDING'),
        ],
      },
    ];
    const s = balanceSeries(h, '2026-10-29', 3, TZ);
    expect(s.points).toEqual([
      { day: '2026-10-27', value: 8_000 },
      { day: '2026-10-28', value: 7_000 },
      { day: '2026-10-29', value: 10_000 },
    ]);
    expect(s.truncated).toBe(false);
    expect(changePercent(s)).toBe(25);
  });

  it('DS1_OV_2 a read that hit the limit starts the chart at its oldest day and gives no change', () => {
    const many = Array.from({ length: HISTORY_LIMIT }, (_, i) =>
      tx(addDays('2026-10-29', -Math.floor(i / 10)), 'DEBIT', 10),
    );
    const s = balanceSeries([{ account: account(50_000), transactions: many }], '2026-10-29', 30, TZ);
    expect(s.truncated).toBe(true);
    expect(s.points[0]!.day).toBe('2026-10-20');
    expect(changePercent(s)).toBeNull();
  });

  it('DS1_OV_3 cash flow adds credits and debits by day, and says where a cut read starts', () => {
    const f = cashFlow(
      [
        {
          account: account(0),
          transactions: [tx('2026-10-02', 'CREDIT', 700), tx('2026-10-03', 'DEBIT', 200)],
        },
      ],
      '2026-10-01',
      '2026-10-29',
      TZ,
    );
    expect([f.in, f.out]).toEqual([700, 200]);
    expect(f.days).toHaveLength(29);
    expect(f.coversFrom).toBeNull();
    expect(previousMonthStart('2026-10-29')).toBe('2026-09-01');
  });

  it('DS1_OV_4 the anchor is the newest balance time, on the bank day', () => {
    expect(
      anchorDay([account(1, 1, '2026-10-28T23:10:00Z'), account(1, 1, '2026-10-30T02:00:00Z')], TZ),
    ).toBe('2026-10-29');
  });

  it('DS1_OV_5 payments on the way, the part of the day and the axis ticks', () => {
    const p = (state: string) => ({ state }) as never;
    expect(onTheWay([p('SENT'), p('SUBMITTED'), p('SETTLED'), p('BANK_REVIEW')])).toBe(3);
    expect(partOfDay(new Date('2026-12-01T13:00:00Z'), TZ)).toBe('morning');
    expect(partOfDay(new Date('2026-12-01T20:00:00Z'), TZ)).toBe('afternoon');
    expect(partOfDay(new Date('2026-12-02T01:00:00Z'), TZ)).toBe('evening');
    expect(tickIndexes(30)).toEqual([0, 7, 15, 22, 29]);
  });
});
