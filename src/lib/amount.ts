/**
 * Reading a typed amount (UX-A-02, G-163). One rule, the same as ongem-app's `parseAmountMinor`:
 *
 * - Arabic-Indic and Persian digits become Latin digits; the Arabic decimal separator (U+066B) is a decimal point and
 *   the Arabic thousands separator (U+066C) a comma.
 * - A dot followed by one to `exponent` digits at the end is the decimal point in every locale.
 * - A comma followed by one to `exponent` digits at the end is the decimal point only when the browser's locale writes
 *   decimals with a comma (de-DE, fr-FR); in a dot locale it is refused, never stripped.
 * - A separator before groups of exactly three digits is a thousands separator ("1,250.50", "1.250,50" in a comma
 *   locale, "1 250"). Anything else ("1,2,3", "12 50") is refused.
 *
 * Refusing is safer than guessing: "12,50" read as 1250 sends one hundred times the amount.
 */
import { currencyExponent } from './format';

export type AmountRefusal = 'invalid' | 'ambiguous' | 'too_many_decimals';
export type AmountReading = { ok: true; minor: number } | { ok: false; reason: AmountRefusal } | { ok: null };

const DIGITS: Record<string, string> = {};
for (let i = 0; i < 10; i++) {
  DIGITS[String.fromCharCode(0x0660 + i)] = String(i);
  DIGITS[String.fromCharCode(0x06f0 + i)] = String(i);
}

/** The decimal separator of the browser's locale ("." or ","), read once per call from Intl. */
export function localeDecimalSeparator(locale?: string): '.' | ',' {
  try {
    const loc =
      locale ?? (typeof navigator !== 'undefined' ? navigator.languages?.[0] || navigator.language : 'en-US');
    const sep = new Intl.NumberFormat(loc).formatToParts(1.5).find((p) => p.type === 'decimal')?.value;
    return sep === ',' ? ',' : '.';
  } catch {
    return '.';
  }
}

const grouped = (s: string, sep: string) => new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s);

export function parseAmount(
  text: string,
  currency: string,
  decimalSeparator: '.' | ',' = localeDecimalSeparator(),
): AmountReading {
  let s = text
    .trim()
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => DIGITS[c] ?? c)
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',');
  if (!s) return { ok: null };
  // Spaces (and the no-break spaces locales group with) are thousands separators only between groups of three.
  if (/[\s\u00a0\u202f]/.test(s)) {
    const m = /^(\d{1,3}(?:[\s\u00a0\u202f]\d{3})+)([.,]\d+)?$/.exec(s);
    if (!m) return { ok: false, reason: 'invalid' };
    s = m[1]!.replace(/[\s\u00a0\u202f]/g, '') + (m[2] ?? '');
  }
  if (!/^[\d.,]+$/.test(s) || !/^\d/.test(s)) return { ok: false, reason: 'invalid' };
  const exp = currencyExponent(currency);
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  let whole: string;
  let frac = '';
  if (last < 0) {
    whole = s;
  } else {
    const sep = s[last]!;
    const head = s.slice(0, last);
    const tail = s.slice(last + 1);
    const other = sep === '.' ? ',' : '.';
    const decimalHere = sep === '.' || decimalSeparator === ',';
    if (!tail) return { ok: false, reason: 'invalid' };
    if (grouped(s, sep) && !s.includes(other)) {
      // Every separator sits before three digits.
      // One separator before three digits is this locale's decimal point when it is one ("1.250" in en-US, "1,250"
      // in de-DE), else a thousands separator; a dot that is not the locale's point but could be a three-decimal
      // currency's ("1.250" KWD in de-DE) is refused.
      const once = head.indexOf(sep) < 0;
      if (once && sep === decimalSeparator) {
        whole = head;
        frac = tail;
        if (frac.length > exp) return { ok: false, reason: 'too_many_decimals' };
      } else if (once && sep === '.' && exp >= 3) {
        return { ok: false, reason: 'ambiguous' };
      } else {
        whole = s.replace(new RegExp(`\\${sep}`, 'g'), '');
      }
    } else {
      if (!decimalHere) return { ok: false, reason: 'ambiguous' };
      if (head.includes(sep)) return { ok: false, reason: 'invalid' };
      if (head.includes(other) && !grouped(head, other)) return { ok: false, reason: 'invalid' };
      // A comma locale writes thousands with a dot; a dot as the decimal point there must not follow comma groups.
      if (sep === '.' && head.includes(',') && decimalSeparator === ',')
        return { ok: false, reason: 'ambiguous' };
      whole = head.replace(/[.,]/g, '');
      frac = tail;
      if (exp === 0 || frac.length > exp) return { ok: false, reason: 'too_many_decimals' };
    }
  }
  const n = Number(`${whole}${frac.padEnd(exp, '0')}`);
  return Number.isSafeInteger(n) ? { ok: true, minor: n } : { ok: false, reason: 'invalid' };
}
