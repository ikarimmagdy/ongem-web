import { planWord } from '../api/errors';
import { formatMinor } from '../lib/format';
import { has, t, tn } from '../i18n';
import type { FitRefusal, TermPrice } from './api';

/** OG-106: the words of a plan's figures. Every amount is the API's, formatted; nothing here computes a price. */
export const money = (amountMinor: number, currency: string) => formatMinor({ amountMinor, currency });

/** A term as a choice: Monthly, Yearly, or the number of months. */
export const termLabel = (months: number): string =>
  months === 1
    ? t('app.plan.term.monthly')
    : months === 12
      ? t('app.plan.term.yearly')
      : tn('app.plan.term.months', months);

/** The price of a term: an amount a month, a year, or for the number of months. */
export const termPriceText = (price: TermPrice, currency: string): string => {
  const amount = money(price.priceMinor, currency);
  if (price.termMonths === 1) return t('app.plan.price.month', { amount });
  if (price.termMonths === 12) return t('app.plan.price.year', { amount });
  return tn('app.plan.price.months', price.termMonths, { amount });
};

/** The saving against paying monthly, as the API computed it: an amount and a percentage. Null when there is none. */
export const savingText = (price: TermPrice, currency: string): string | null => {
  if (price.savingMinor <= 0) return null;
  const vars = { amount: money(price.savingMinor, currency), percent: price.savingPercent };
  return price.termMonths === 12
    ? t('app.plan.saving.year', vars)
    : tn('app.plan.saving.months', price.termMonths, vars);
};

/** Why a plan does not fit what the company uses now, with what to do about it. */
export const fitRefusalText = (r: FitRefusal, plan: string): string => {
  const vars = { used: r.used, limit: r.limit, plan, what: planWord('allowance', r.allowance, r.title) };
  const k = `app.plan.refusal.${r.allowance}`;
  return tn(has(`${k}.other`) ? k : 'app.plan.refusal.any', Math.max(0, r.used - r.limit), vars);
};

/** An API word of the plan pages (an invoice state or kind, a reason): `app.plan.<group>.<word>`, else as sent. */
export const planState = (group: string, word: string): string => {
  const k = `app.plan.${group}.${word.toLowerCase()}`;
  return has(k) ? t(k) : word.charAt(0) + word.slice(1).toLowerCase().replace(/_/g, ' ');
};

/** Why an invoice is due, in plain words; a provider's own code reads as the general sentence. */
export const dueReasonText = (reason: string): string => {
  const k = `app.plan.due_reason.${reason.toLowerCase()}`;
  return has(k) ? t(k) : t('app.plan.due_reason.other');
};
