import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Skeleton as DsSkeleton, Table as DsTable, type Column } from '@ongem/design-system';
import { t } from '../i18n/store';

/**
 * What the founder web needs from three design system components that @ongem/design-system 1.0.0 does not offer yet:
 * a dialog with a hidden title and a close button that leaves the page behind it inert (FA-027, FA-033, OG-050), a table
 * whose caption is for screen readers only and whose rows stack on a phone (FA-011, OG-050), and the loading and empty
 * words in the reader's language. The look is the design system's own classes.
 */
interface ModalProps {
  open: boolean;
  title: ReactNode;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  /** The title names the dialog for screen readers only (a search box that speaks for itself, FA-027). */
  hideTitle?: boolean;
  /** OG-050: a close button in the dialog's corner, named by this label; for dialogs with no footer action. */
  closeLabel?: string;
}

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'; // content-check: ignore (CSS selector)

export function Modal({ open, title, onClose, children, footer, hideTitle = false, closeLabel }: ModalProps) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);

  // FA-033: while a dialog is open the page behind it is inert, so no shortcut, floating button or panel can take focus
  // or open over it; a dialog opened from another dialog leaves only the newest one live.
  useEffect(() => {
    if (!open) return;
    const own = backdrop.current;
    const made: Element[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el === own || el.hasAttribute('inert') || el.tagName === 'SCRIPT') continue;
      el.setAttribute('inert', '');
      made.push(el);
    }
    return () => made.forEach((el) => el.removeAttribute('inert'));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && node) {
        const list = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => !el.hasAttribute('disabled'),
        );
        if (list.length === 0) return;
        const firstEl = list[0];
        const lastEl = list[list.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl?.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      trigger?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      ref={backdrop}
      className="og-modal__backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className="og-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className={closeLabel ? 'fw-modal__head' : undefined}>
          <h2 id={titleId} className={hideTitle ? 'og-visually-hidden' : 'og-modal__title'}>
            {title}
          </h2>
          {closeLabel && (
            <button type="button" className="fw-modal__close" aria-label={closeLabel} onClick={onClose}>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          )}
        </div>
        <div className="og-modal__body">{children}</div>
        {footer && <div className="og-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Table<T>({
  hideCaption = false,
  stack = false,
  empty,
  ...rest
}: {
  caption: ReactNode;
  columns: Column<T>[];
  rows: T[];
  rowKey(row: T): string;
  empty?: ReactNode;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
  onRowClick?(row: T): void;
  /** The caption is read by screen readers but not shown, where the card's title already names the table (FA-011). */
  hideCaption?: boolean;
  /** OG-050: on a phone each row becomes two columns (the cells stacked, the amount at the end). */
  stack?: boolean;
}) {
  const cls = ['fw-table', hideCaption && 'fw-table--nocap', stack && 'fw-table--stack']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls}>
      <DsTable {...rest} empty={empty ?? t('app.ds.nothing_to_show')} />
    </div>
  );
}

export function Skeleton({ lines, label }: { lines?: number; label?: string }) {
  return <DsSkeleton lines={lines} label={label ?? t('app.ds.loading')} />;
}
