import { localeDecimalSeparator, parseAmount } from './amount';
import { decimalToMinor } from './format';

const minor = (text: string, sep: '.' | ',', currency = 'USD') => {
  const r = parseAmount(text, currency, sep);
  return r.ok ? r.minor : r.ok === null ? 'empty' : r.reason;
};

describe('UX-A-02 amounts in comma and dot locales (G-163)', () => {
  it('UX_A_02_comma_is_never_stripped_in_a_dot_locale', () => {
    expect(minor('12,50', '.')).toBe('ambiguous');
    expect(minor('1,25', '.')).toBe('ambiguous');
    expect(decimalToMinor('12,50', 'USD', '.')).toBeNull();
  });

  it('UX_A_02_comma_is_the_decimal_point_in_a_comma_locale', () => {
    expect(minor('12,50', ',')).toBe(1250);
    expect(minor('1,25', ',')).toBe(125);
    expect(minor('1.250,50', ',')).toBe(125050);
    expect(minor('1.250', ',')).toBe(125000);
    expect(minor('1,250', ',')).toBe('too_many_decimals');
    expect(minor('1,250.50', ',')).toBe('ambiguous');
  });

  it('UX_A_02_dot_locale_reads_grouping_and_decimals', () => {
    expect(minor('1,250.50', '.')).toBe(125050);
    expect(minor('1,250', '.')).toBe(125000);
    expect(minor('1,250,000', '.')).toBe(125000000);
    expect(minor('12.5', '.')).toBe(1250);
    expect(minor('12.5', ',')).toBe(1250);
    expect(minor('0.07', '.')).toBe(7);
    expect(minor('1.250,50', '.')).toBe('ambiguous');
    expect(minor('1.005', '.')).toBe('too_many_decimals');
    expect(minor('12.505', ',')).toBe(1250500);
    expect(minor('12.5055', '.')).toBe('too_many_decimals');
    expect(minor('12,505', ',')).toBe('too_many_decimals');
  });

  it('UX_A_02_arabic_digits_and_separators', () => {
    expect(minor('١٢٫٥٠', '.')).toBe(1250);
    expect(minor('١٢٫٥٠', ',')).toBe(1250);
    expect(minor('۱۲۵', '.')).toBe(12500);
    expect(minor('١٬٢٥٠', '.')).toBe(125000);
  });

  it('UX_A_02_refuses_what_it_cannot_read', () => {
    expect(minor('1,2,3', '.')).not.toEqual(expect.any(Number));
    expect(minor('1,2,3', ',')).not.toEqual(expect.any(Number));
    expect(minor('12 50', '.')).toBe('invalid');
    expect(minor('abc', '.')).toBe('invalid');
    expect(minor('-5', '.')).toBe('invalid');
    expect(minor('5.', '.')).toBe('invalid');
    expect(minor('  ', '.')).toBe('empty');
    expect(minor(' 1 250,50 ', ',')).toBe(125050);
    expect(minor(' 12.50 ', '.')).toBe(1250);
  });

  it('UX_A_02_follows_the_currency_exponent', () => {
    expect(minor('1,000', '.', 'JPY')).toBe(1000);
    expect(minor('12.5', '.', 'JPY')).toBe('too_many_decimals');
    expect(minor('1.234', '.', 'BHD')).toBe(1234);
    expect(minor('1.250', ',', 'KWD')).toBe('ambiguous');
    expect(minor('1,250', ',', 'KWD')).toBe(1250);
    expect(minor('0.125', '.', 'BHD')).toBe(125);
    expect(minor('1,5', ',', 'BHD')).toBe(1500);
  });

  it('UX_A_02_reads_the_locale_separator', () => {
    expect(localeDecimalSeparator('de-DE')).toBe(',');
    expect(localeDecimalSeparator('fr-FR')).toBe(',');
    expect(localeDecimalSeparator('en-US')).toBe('.');
    expect(localeDecimalSeparator('en-AE')).toBe('.');
  });
});
