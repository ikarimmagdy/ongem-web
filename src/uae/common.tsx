import { useRef, useState } from 'react';
import { Field, StatusPill } from '@ongem/design-system';
import type { Account } from '../api/types';
import { errorText } from '../api/errors';
import { formatMinor } from '../lib/format';
import { Select } from '../lib/Select';
import { t, tn } from '../i18n';
import { stateStatus } from '../screens/common';
import './uae.css';

/**
 * One action at a time with its own Idempotency-Key: a double click never sends twice, and a retry after an error
 * keeps the key until the action succeeds, so the API answers the first result.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const key = useRef<string | null>(null);
  const run = async <T,>(
    f: (key: string) => Promise<T>,
    done?: (v: T) => void,
    fail?: (e: unknown) => boolean,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    key.current ??= crypto.randomUUID();
    try {
      const v = await f(key.current);
      key.current = null;
      done?.(v);
    } catch (e) {
      if (!fail?.(e)) setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, run, reset: () => (key.current = null) };
}

/** A state in words on its tone; [prefix] names the content keys (`app.deposits.state.<state>`). */
export function StateBadge({ prefix, state, testId }: { prefix: string; state: string; testId?: string }) {
  const k = `${prefix}.${state.toLowerCase()}`;
  return (
    <span data-testid={testId}>
      <StatusPill tone={state === 'UNKNOWN' ? 'pending' : stateStatus(state)}>{t(k)}</StatusPill>
    </span>
  );
}

/** An account in a picker: its name and the balance available, masked in recordings by the field. */
export const accountLabel = (a: Account): string =>
  a.balance
    ? t('app.uae.account_option', { name: a.name, balance: formatMinor(a.balance.available) })
    : a.name;

export function AccountSelect({
  accounts,
  value,
  onChange,
  label,
  testId,
}: {
  accounts: Account[];
  value: string;
  onChange(id: string): void;
  label: string;
  testId: string;
}) {
  return (
    <Field label={label}>
      <span data-mask="">
        <Select
          data-testid={testId}
          value={value}
          onChange={onChange}
          options={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))}
        />
      </span>
    </Field>
  );
}

/** Accounts money can move from: active ones. */
export const activeAccounts = (list: Account[]) => list.filter((a) => a.status.toUpperCase() === 'ACTIVE');

/** A term as the bank writes it (a number and D or M) in words; anything else as written. */
export function termLabel(term: string | null | undefined): string {
  const m = /^(\d+)([DM])$/.exec(term ?? '');
  if (!m) return term ?? '';
  return tn(m[2] === 'M' ? 'app.deposits.term_m' : 'app.deposits.term_d', Number(m[1]));
}

/** The expected profit rate as the bank states it (decimal text, percent a year). */
export const rateText = (rate: string | null | undefined): string | null =>
  rate ? t('app.deposits.expected_rate', { rate }) : null;

const COUNTRY = /^[A-Z]{2}$/;

/** A two-letter country code, upper case; null when it is not one. */
export const countryOf = (text: string): string | null => {
  const c = text.trim().toUpperCase();
  return COUNTRY.test(c) ? c : null;
};

/** Countries typed as codes separated by commas; null when one is not a code. */
export function countriesOf(text: string): string[] | null {
  const parts = text
    .split(/[,\s،]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out = parts.map(countryOf);
  return out.every((c): c is string => c !== null) ? [...new Set(out)] : null;
}
