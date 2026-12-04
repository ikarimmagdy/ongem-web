import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { StatusPill, type PillTone } from '@ongem/design-system';
import { t } from '../i18n';
import { useWide } from '../lib/useWide';
import { statusDef, statusTone, statusWords, type StatusDomain } from './catalog';
import './status.css';

export interface StatusBadgeProps {
  domain: StatusDomain;
  state: string;
  /** The screen's own label when it says more than the catalog ("In transit"); else the catalog's. */
  label?: ReactNode;
  /** The screen's own tone; else the catalog's. */
  tone?: PillTone;
  /** Where the next action goes when it depends on the record (a ticket, a movement). */
  actionTo?: string;
  /** False inside a link or a clickable row: the mark would nest a button in it, so the record's own page explains. */
  explain?: boolean;
  testId?: string;
}

/**
 * A status that explains itself: the label, a mark for its kind (a soft pulse while it waits on someone, an accent
 * and "Next: <action>" when the founder must act) and an info button that opens what it means, who it waits on, what
 * happens next and the founder's next action. A bottom sheet on phone width. Escape and an outside click close it
 * and focus returns to the mark.
 */
export function StatusBadge({
  domain,
  state,
  label,
  tone,
  actionTo,
  explain = true,
  testId,
}: StatusBadgeProps) {
  const def = statusDef(domain, state);
  const words = statusWords(domain, state);
  if (!def || !words) {
    return (
      <span className="fw-status" data-testid={testId}>
        <StatusPill tone={tone ?? 'neutral'}>{label ?? state}</StatusPill>
      </span>
    );
  }
  const to = actionTo ?? def.action?.to;
  return (
    <span
      className={`fw-status fw-status--${def.kind}`}
      data-status-kind={def.kind}
      data-status={`${domain}.${state.toUpperCase()}`}
      data-testid={testId}
    >
      <StatusPill tone={tone ?? statusTone(def)}>{label ?? words.label}</StatusPill>
      {explain && <StatusInfo words={words} to={to} />}
      {def.kind === 'action' && words.action && (
        <span className="fw-status__next">{t('app.status.next_label', { action: words.action })}</span>
      )}
    </span>
  );
}

type Words = NonNullable<ReturnType<typeof statusWords>>;

function StatusInfo({ words, to }: { words: Words; to?: string }) {
  const [open, setOpen] = useState(false);
  const mark = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback((focus = true) => {
    setOpen(false);
    if (focus) mark.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={mark}
        type="button"
        className="fw-status__info"
        aria-label={t('app.status.info_button')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        data-testid="status-info"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (open) close();
          else setOpen(true);
        }}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="8" cy="5" r="0.9" fill="currentColor" />
          <path d="M8 7.2v4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      {open && <StatusExplainer id={id} words={words} to={to} anchor={mark} onClose={close} />}
    </>
  );
}

function StatusExplainer({
  id,
  words,
  to,
  anchor,
  onClose,
}: {
  id: string;
  words: Words;
  to?: string;
  anchor: RefObject<HTMLButtonElement | null>;
  onClose(focus?: boolean): void;
}) {
  const wide = useWide();
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});
  const titleId = `${id}-title`;

  useLayoutEffect(() => {
    if (!wide || !anchor.current) return;
    const r = anchor.current.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const width = Math.min(320, window.innerWidth - 16);
    const startEdge = rtl ? r.right - width : r.left;
    const left = Math.max(8, Math.min(startEdge, window.innerWidth - width - 8));
    setPos({ top: r.bottom + 6, left, width });
  }, [wide, anchor]);

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose(false);
    };
    const onScroll = () => wide && onClose(false);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [onClose, anchor, wide]);

  const body = (
    <div
      ref={panel}
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={wide ? 'fw-explainer fw-explainer--popover' : 'fw-explainer fw-explainer--sheet'}
      style={wide ? pos : undefined}
      data-testid="status-explainer"
      onClick={(e) => e.stopPropagation()}
    >
      <h2 id={titleId} className="fw-explainer__h">
        {t('app.status.heading.meaning')}
      </h2>
      <p className="fw-explainer__p">{words.meaning}</p>
      {words.waitingOn && (
        <>
          <h3 className="fw-explainer__h">{t('app.status.heading.waiting_on')}</h3>
          <p className="fw-explainer__p" data-testid="status-waiting-on">
            {words.waitingOn}
          </p>
        </>
      )}
      <h3 className="fw-explainer__h">{t('app.status.heading.next')}</h3>
      <p className="fw-explainer__p">{words.next}</p>
      {words.action && (
        <>
          <h3 className="fw-explainer__h">{t('app.status.heading.next_action')}</h3>
          {to ? (
            <Link
              className="og-btn og-btn--primary og-btn--sm fw-explainer__action"
              to={to}
              data-testid="status-action"
              onClick={() => onClose(false)}
            >
              {words.action}
            </Link>
          ) : (
            <p className="fw-explainer__p">{words.action}</p>
          )}
        </>
      )}
      <button
        type="button"
        className="fw-explainer__close"
        onClick={() => onClose()}
        aria-label={t('app.status.close')}
        data-testid="status-close"
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
  return createPortal(
    wide ? (
      body
    ) : (
      <div className="fw-explainer-backdrop" data-testid="status-sheet">
        {body}
      </div>
    ),
    document.body,
  );
}
