import { useState } from 'react';
import { Button, Field, Notice, Panel } from '@ongem/design-system';
import { ApiError } from '../api/errors';
import type { Card } from '../api/types';
import { Modal } from '../lib/ui';
import { Select } from '../lib/Select';
import { useAsync } from '../lib/useAsync';
import { formatMinor, minorToDecimal } from '../lib/format';
import { parseAmount } from '../lib/amount';
import { t } from '../i18n';
import { IS_AE, REGION_CONFIG } from '../region';
import { useSession } from '../session';
import { PrefixedInput, amountError, amountHint, currencyPrefix } from '../screens/common';
import { CANCEL_REASONS, CHANGEABLE_LIMITS, uaeOf, type CancelReason, type CardLimit } from './api';
import { useAction } from './common';

/** OG-022 T23: activate a physical card once it reaches the holder (the bank's own activation, step-up first). */
export function ActivateCard({ card, onDone }: { card: Card; onDone(): void }) {
  const { api } = useSession();
  const action = useAction();
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Notice status="success">
        <span role="status" data-testid="card-activated">
          {t('app.cards.activated')}
        </span>
      </Notice>
    );
  return (
    <div className="fw-uae-callout" data-testid="card-activate-box">
      <p className="fw-uae-note">{t('app.cards.activate_text')}</p>
      {action.error && <Notice status="failure">{action.error}</Notice>}
      <Button
        data-testid="card-activate"
        disabled={action.busy}
        onClick={() =>
          void action.run(
            (key) => uaeOf(api).activateCard(card.id, key),
            () => {
              setDone(true);
              onDone();
            },
          )
        }
      >
        {t('app.cards.activate')}
      </Button>
    </div>
  );
}

/** The web never shows a card number: at a bank whose processor shows details in the app only, it says so. */
export function AppOnlyNote({ last4 }: { last4: string }) {
  return (
    <Notice status="info">
      <span data-testid="card-app-only">{t('app.cards.app_only')}</span>{' '}
      <span data-mask="">{t('app.cards.ending', { last4 })}</span>
    </Notice>
  );
}

function LimitRow({ card, limit, onSaved }: { card: Card; limit: CardLimit; onSaved(): void }) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const cur = limit.max?.currency ?? REGION_CONFIG.currency;
  const [value, setValue] = useState(limit.max ? minorToDecimal(limit.max) : '');
  const action = useAction();
  const reading = parseAmount(value, cur);
  const ok = reading.ok && reading.minor > 0;
  const changeable =
    card.state === 'ACTIVE' && (CHANGEABLE_LIMITS as readonly string[]).includes(limit.period);
  const period = t(`app.cards.limit.${limit.period.toLowerCase()}`);
  return (
    <li className="fw-uae-row" data-testid={`card-limit-${limit.period}`}>
      <span className="fw-uae-row__main">
        <span className="fw-uae-row__name">{period}</span>
        <span className="fw-uae-row__sub" data-mask="">
          {limit.max && limit.used
            ? t('app.cards.limit_used', { used: formatMinor(limit.used), max: formatMinor(limit.max) })
            : limit.max
              ? t('app.cards.limit_max', { max: formatMinor(limit.max) })
              : ''}
        </span>
        {limit.max && limit.used && (
          <span className="fw-uae-meter" aria-hidden="true">
            <span
              style={{
                inlineSize: `${Math.min(100, (limit.used.amountMinor / Math.max(1, limit.max.amountMinor)) * 100)}%`,
              }}
            />
          </span>
        )}
      </span>
      {changeable && (
        <span className="fw-uae-row__end">
          <Button
            size="sm"
            variant="secondary"
            data-testid={`card-limit-change-${limit.period}`}
            onClick={() => setOpen(true)}
          >
            {t('app.cards.limit_change')}
          </Button>
        </span>
      )}
      <Modal
        open={open}
        title={t('app.cards.limit_new', { period: period.toLowerCase() })}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={action.busy}>
              {t('app.uae.cancel')}
            </Button>
            <Button
              data-testid="card-limit-save"
              disabled={!ok || action.busy}
              onClick={() =>
                reading.ok &&
                void action.run(
                  (key) => uaeOf(api).setCardLimit(card.id, limit.period, reading.minor, cur, key),
                  () => {
                    setOpen(false);
                    onSaved();
                  },
                )
              }
            >
              {t('app.uae.save')}
            </Button>
          </>
        }
      >
        <Field
          label={t('app.cards.limit_new', { period: period.toLowerCase() })}
          hint={amountHint(value, cur)}
          error={amountError(value, cur, '')}
        >
          <PrefixedInput
            prefix={currencyPrefix()}
            inputMode="decimal"
            data-mask=""
            data-testid="card-limit-amount"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <p className="fw-uae-note">{t('app.uae.step_up_note')}</p>
        {action.error && <Notice status="failure">{action.error}</Notice>}
      </Modal>
    </li>
  );
}

/** The bank's own limits on the card with what is used; daily and monthly can be changed. */
export function CardLimitsPanel({ card }: { card: Card }) {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const [saved, setSaved] = useState(false);
  const limits = useAsync(() => uaeOf(api).cardLimits(card.id), [api, card.id, card.state, n]);
  if (limits.status === 'loading') return null;
  if (limits.status === 'error') {
    const e = limits.error;
    // A bank that keeps no limits says so in the UAE; anything else (an older core, another bank) shows nothing.
    return e instanceof ApiError && e.code === 'limits_unavailable' && IS_AE ? (
      <Panel title={t('app.cards.limits_title')}>
        <p className="fw-uae-note" data-testid="card-limits-unavailable">
          {t('app.cards.limits_unavailable')}
        </p>
      </Panel>
    ) : null;
  }
  return (
    <Panel
      title={t('app.cards.limits_title')}
      padding="flush"
      className="fw-xpanel"
      data-testid="card-limits"
    >
      {saved && (
        <p role="status" className="fw-uae-ok fw-uae-pad">
          {t('app.cards.limit_saved')}
        </p>
      )}
      {!limits.data.items.some((l) => l.active) && (
        <p className="fw-uae-note fw-uae-pad" data-testid="card-limits-none">
          {t('app.cards.limits_none')}
        </p>
      )}
      <ul className="fw-uae-rows">
        {limits.data.items
          .filter((l) => l.active)
          .map((l) => (
            <LimitRow
              key={l.period}
              card={card}
              limit={l}
              onSaved={() => {
                setSaved(true);
                setN((x) => x + 1);
              }}
            />
          ))}
      </ul>
    </Panel>
  );
}

/** Cancel the card for good at the bank, with the reason; a new card can then be issued for the account. */
export function CancelCard({ card, onDone }: { card: Card; onDone(): void }) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<CancelReason>('LOST');
  const action = useAction();
  if (!['ACTIVE', 'FROZEN'].includes(card.state)) return null;
  return (
    <>
      <Button variant="ghost" data-testid="card-cancel" onClick={() => setOpen(true)}>
        {t('app.cards.cancel')}
      </Button>
      <Modal
        open={open}
        title={t('app.cards.cancel_title')}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={action.busy}>
              {t('app.cards.cancel_keep')}
            </Button>
            <Button
              variant="danger"
              data-testid="card-cancel-confirm"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  (key) => uaeOf(api).cancelCard(card.id, reason, key),
                  () => {
                    setOpen(false);
                    onDone();
                  },
                )
              }
            >
              {t('app.cards.cancel')}
            </Button>
          </>
        }
      >
        <p>{t('app.cards.cancel_text')}</p>
        <Field label={t('app.cards.cancel_reason')}>
          <Select
            data-testid="card-cancel-reason"
            value={reason}
            onChange={(v) => setReason(v as CancelReason)}
            options={CANCEL_REASONS.map((r) => ({
              value: r,
              label: t(`app.cards.reason.${r.toLowerCase()}`),
            }))}
          />
        </Field>
        <p className="fw-uae-note">{t('app.uae.step_up_note')}</p>
        {action.error && <Notice status="failure">{action.error}</Notice>}
      </Modal>
    </>
  );
}
