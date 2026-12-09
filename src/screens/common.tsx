import { useEffect, useId, useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './drawer.css';
import './hero.css';
import { LINE_ICONS } from './lineIcons';
import { ApiError, errorText, PLAN_UPGRADE_REQUIRED } from '../api/errors';
import { UpgradePanel } from '../plans/UpgradePrompt';
import type { Amount, StatementRef } from '../api/types';
import {
  Button,
  DatePicker,
  Icon,
  Input,
  Notice,
  type DatePickerProps,
  type Status,
} from '@ongem/design-system';
import { Skeleton } from '../lib/ui';
import { formatMinor } from '../lib/format';
import { parseAmount } from '../lib/amount';
import { dateLocale, has, t } from '../i18n';
import { IS_AE, REGION_CONFIG } from '../region';
import { formatDay, today } from '../lib/schedule';
import type { AsyncState } from '../lib/useAsync';

/** Loading, error and success states for one read (every screen has them, the console's rule). */
export function Load<T>({
  state,
  label,
  children,
}: {
  state: AsyncState<T> & { reload(): void };
  /** What is loading, such as `accounts`: the skeleton reads `app.common.loading.<label>`. */
  label: string;
  children(data: T): ReactNode;
}) {
  if (state.status === 'loading') {
    const k = `app.common.loading.${label.replace(/ /g, '_')}`;
    return <Skeleton label={has(k) ? t(k) : t('app.common.loading.other', { what: label })} />;
  }
  if (state.status === 'error') {
    // OG-106: a read the plan refuses shows the upgrade prompt in its place, not a general error.
    if (state.error instanceof ApiError && state.error.code === PLAN_UPGRADE_REQUIRED)
      return <UpgradePanel refusal={state.error.plan} />;
    return (
      <Notice
        status="failure"
        action={
          <Button variant="secondary" onClick={state.reload}>
            {t('app.common.try_again')}
          </Button>
        }
      >
        {errorText(state.error)}
      </Notice>
    );
  }
  return <>{children(state.data)}</>;
}

/** Money from minor units; masked in recordings at capture (data-mask, OG-031 R6). */
export function Amt({ value }: { value: Amount }) {
  return (
    <span className="og-money" data-mask="">
      {formatMinor(value)}
    </span>
  );
}

/** An account or card number's last four, masked in recordings. */
export function Last4({ value }: { value?: string | null }) {
  return value ? <span data-mask="">•••• {value}</span> : null;
}

/** A bank account's last four (an IBAN's in the AE build, OG-022 R18), masked in recordings. */
export function AcctLast4({ value }: { value?: string | null }) {
  return value ? <span data-mask="">{REGION_CONFIG.accountMask(value)}</span> : null;
}

/**
 * One tone per state across the app (FA-007, Brand V2): blue while money is on its way (sending, sent, the bank
 * reviewing), green when it is done (settled, active), amber when it waits for someone (approval, a step to finish), red
 * when it failed or came back, slate when it is paused (frozen).
 */
const PROCESSING = [
  'SUBMITTED',
  'SENT',
  'SENDING',
  'PRECHECKED',
  'BANK_REVIEW',
  'PROCESSING',
  'QUEUED',
  'RUNNING',
];

export function stateStatus(state: string): Status {
  const s = state.toUpperCase();
  if (PROCESSING.includes(s)) return 'info';
  if (
    ['SETTLED', 'ACTIVE', 'OPEN', 'CLEAR', 'RESOLVED', 'APPROVED', 'CONFIRMED', 'ACCEPTED', 'DONE'].includes(
      s,
    )
  )
    return 'success';
  if (['RETURNED', 'FAILED', 'REFUSED', 'BLOCKED', 'CLOSED', 'REJECTED', 'CANCELLED'].includes(s))
    return 'failure';
  if (['FROZEN', 'SUSPENDED', 'ARCHIVED', 'PAUSED'].includes(s)) return 'neutral';
  return 'pending';
}

/** An API word (a role, a status, a category) in the reader's language: `app.state.word.<word>`, else as written. */
export const human = (s: string) => {
  const k = `app.state.word.${s.toLowerCase()}`;
  return has(k) ? t(k) : s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
};

/** OG-040: a compact filter above a list or table, one choice at a time (pressed buttons, so a screen reader hears it). */
export function FilterChips({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  onChange(id: string): void;
  testId: string;
}) {
  return (
    <div className="fw-filters" role="group" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className={`fw-filter${o.id === value ? ' is-active' : ''}`}
          aria-pressed={o.id === value}
          data-testid={`${testId}-${o.id}`}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** OG-050: a calendar day field (YYYY-MM-DD) on the design-system date picker, in the app's words and date style. */
export function DateInput(
  props: Omit<DatePickerProps, 'format' | 'labels' | 'locale' | 'weekStart' | 'today'>,
) {
  return (
    <DatePicker
      {...props}
      format={formatDay}
      labels={{
        choose: t('app.common.date.choose'),
        previousMonth: t('app.common.date.previous_month'),
        nextMonth: t('app.common.date.next_month'),
      }}
      locale={dateLocale()}
      weekStart={IS_AE ? 1 : 0}
      today={today()}
    />
  );
}

/**
 * The amount field with the currency in front of it (FA-036), forwarding the field's id and aria to the input, so the
 * Field's label names the input itself (UX-A-30). `large` is the flow screens' big amount.
 */
export function PrefixedInput({
  prefix,
  large,
  ...rest
}: { prefix: string; large?: boolean } & ComponentProps<typeof Input>) {
  const field = (
    <span className="fw-prefixed">
      <span className="fw-prefixed__prefix" aria-hidden="true">
        {prefix}
      </span>
      <Input {...rest} />
    </span>
  );
  return large ? <span className="fw-amount-in">{field}</span> : field;
}

/**
 * UX-A-02: the amount as it will be sent, under every amount field, so a misread separator shows before Review
 * ("Reads as US$12.50"). Nothing while the field is empty or refused.
 */
export function amountHint(text: string, currency: string): ReactNode {
  const r = parseAmount(text, currency);
  if (!r.ok) return undefined;
  return (
    <span className="fw-amount-echo" data-testid="amount-echo" aria-live="polite">
      {t('app.amount.reads_as', { amount: formatMinor({ amountMinor: r.minor, currency }) })}
    </span>
  );
}

/** UX-A-02: why a typed amount is refused, in words; `fallback` is the screen's own sentence for anything else. */
export function amountError(text: string, currency: string, fallback: string): string | undefined {
  const r = parseAmount(text, currency);
  if (r.ok !== false) return undefined;
  if (r.reason === 'ambiguous') return t('app.amount.refused.ambiguous');
  if (r.reason === 'too_many_decimals')
    return fallback || t('app.amount.refused.too_many_decimals', { currency });
  return fallback;
}

/** US$ or AED, as the amounts are written (from the money format, never typed in). */
export const currencyPrefix = () =>
  formatMinor({ amountMinor: 0, currency: REGION_CONFIG.currency })
    .replace(/[\d.,\s\u00a0]/g, '')
    .trim();

/**
 * A side sheet over the page (the prototype's drawer): a modal dialog from the inline end, with its title, a close
 * button, a body and an optional footer. Escape and the backdrop close it; Tab stays inside; focus returns on close.
 */
export function Drawer({
  title,
  onClose,
  children,
  footer,
  testId,
}: {
  title: ReactNode;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('.fw-drawer__close')?.focus();
    return () => before?.focus?.();
  }, []);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const items = [
      ...panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return createPortal(
    <div className="fw-drawer-layer">
      <div className="fw-drawer__scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panel}
        className="fw-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        onKeyDown={keys}
      >
        <div className="fw-drawer__head">
          <h2 id={titleId} className="fw-drawer__title">
            {title}
          </h2>
          <button
            type="button"
            className="og-iconbutton fw-drawer__close"
            aria-label={t('app.common.close')}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="fw-drawer__body">{children}</div>
        {footer && <div className="fw-drawer__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* Prototype v2 (OG-035, 3 Dec 2026): the hero band, settings rows and the ring the prototype's inner screens share. */

export type LineIconName = keyof typeof LINE_ICONS;

/** A decorative line icon (the words beside it name it). */
export function LineIcon({ name, size = 18 }: { name: LineIconName; size?: number }) {
  return (
    <svg
      className="fw-lineicon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {(LINE_ICONS[name] ?? []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** The tile tones: the theme's category colours, so light and dark each keep their contrast. */
export type TileTone = 'violet' | 'mint' | 'blue' | 'amber' | 'neutral';

export function Tile({ icon, tone = 'violet' }: { icon: LineIconName; tone?: TileTone }) {
  return (
    <span className={`fw-tile fw-tile--${tone}`} aria-hidden="true">
      <LineIcon name={icon} />
    </span>
  );
}

/** A count on the hero band with its state: a dot (or an icon) and the words, never colour alone. */
export function HeroStat({
  tone,
  icon,
  count,
  children,
  testId,
}: {
  tone?: 'success' | 'info' | 'pending' | 'neutral';
  icon?: LineIconName;
  count?: ReactNode;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <span className="fw-herostat" data-testid={testId}>
      {icon ? <LineIcon name={icon} size={14} /> : tone && <i className={`fw-herostat__dot is-${tone}`} />}
      {count !== undefined && <b>{count}</b>}
      <span>{children}</span>
    </span>
  );
}

/** The prototype's hero band: the deep brand gradient with a label, a large figure, a line under it, counts and an aside. */
export function HeroBand({
  title,
  label,
  figure,
  meta,
  stats,
  aside,
  lead,
  children,
  className,
  testId,
  labelledBy,
}: {
  /** A name line above the label (an account's name and number). */
  title?: ReactNode;
  label?: ReactNode;
  figure?: ReactNode;
  meta?: ReactNode;
  stats?: ReactNode;
  aside?: ReactNode;
  /** A mark before the words (a ring, a badge). */
  lead?: ReactNode;
  children?: ReactNode;
  className?: string;
  testId?: string;
  labelledBy?: string;
}) {
  return (
    <section
      className={`fw-heroband${className ? ` ${className}` : ''}`}
      data-testid={testId}
      aria-labelledby={labelledBy}
    >
      {lead && <div className="fw-heroband__lead">{lead}</div>}
      <div className="fw-heroband__copy">
        {title && <div className="fw-heroband__title">{title}</div>}
        {label && <p className="fw-heroband__label">{label}</p>}
        {figure !== undefined && <div className="fw-heroband__figure">{figure}</div>}
        {meta && <p className="fw-heroband__meta">{meta}</p>}
        {children}
        {stats && <div className="fw-heroband__stats">{stats}</div>}
      </div>
      {aside && <div className="fw-heroband__aside">{aside}</div>}
    </section>
  );
}

/** One row of a settings-style panel: a tile, a name with a line under it, and a control or value at the end. */
export function SetRow({
  icon,
  tone,
  title,
  sub,
  end,
  testId,
  children,
}: {
  icon?: LineIconName;
  tone?: TileTone;
  title: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div className="fw-setrow" data-testid={testId}>
      <div className="fw-setrow__start">
        {icon && <Tile icon={icon} tone={tone} />}
        <div className="fw-setrow__text">
          <div className="fw-setrow__name">{title}</div>
          {sub && <div className="fw-setrow__sub">{sub}</div>}
          {children}
        </div>
      </div>
      {end !== undefined && <div className="fw-setrow__end">{end}</div>}
    </div>
  );
}

/** A progress ring (0 to 1) with its words in the middle; the words carry the value. */
export function Ring({
  value,
  size = 120,
  children,
}: {
  value: number;
  size?: number;
  children?: ReactNode;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <span className="fw-ring" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true" focusable="false">
        <circle className="fw-ring__track" cx="50" cy="50" r={r} fill="none" strokeWidth="9" />
        <circle
          className="fw-ring__value"
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${(v * c).toFixed(2)} ${c.toFixed(2)}`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <span className="fw-ring__center">{children}</span>
    </span>
  );
}

/** OG-022: a listed statement the bank does not provide to OnGem yet; it has no page to open. */
export const statementAvailable = (s: StatementRef) => s.available !== false;

/** OG-022: 409 `statement_not_available`, met when a statement is opened: the calm sentence, not a failure. */
export const statementNotAvailable = (e: unknown) =>
  e instanceof ApiError && e.code === 'statement_not_available';

/** What a founder reads for a statement the bank does not provide yet. */
export function StatementUnavailable({ testId = 'statement-unavailable' }: { testId?: string }) {
  return (
    <div data-testid={testId}>
      <Notice status="info">{t('app.statements.unavailable_text')}</Notice>
    </div>
  );
}
