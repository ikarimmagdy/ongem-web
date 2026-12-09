import { useRef, useState } from 'react';
import { Button, Notice, PageHeader, Panel } from '@ongem/design-system';
import { ApiError, errorText } from '../api/errors';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { has, t } from '../i18n';
import { useSession } from '../session';
import { Load } from '../screens/common';
import { uaeOf, type SecondBankStart, type SecondBankStatus } from './api';
import './uae.css';

const regionName = (r: string | null | undefined) => {
  const k = `app.second_bank.region.${r ?? ''}`;
  return has(k) ? t(k) : (r ?? '');
};

const LINK_UNKNOWN = 'second_bank_link_unknown';

/**
 * OG-022 T33 (core T31): the company's second bank in the other region. Shown only while ops turned it on for the
 * company. The founder agrees to share the application (a text legal has not approved is marked and recorded as a
 * draft), starts it here, and this browser takes it to the other region; the start answer stays in memory only.
 */
function SecondBankBody({ status, reload }: { status: SecondBankStatus; reload(): void }) {
  const { api } = useSession();
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [done, setDone] = useState(false);
  const start = useRef<SecondBankStart | null>(null);
  const inFlight = useRef(false);
  const region = regionName(status.targetRegion ?? status.link?.targetRegion);
  const run = async (f: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      if (e instanceof ApiError && e.code === LINK_UNKNOWN) setWaiting(true);
      else setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const link = async () => {
    const u = uaeOf(api);
    start.current ??= await u.startSecondBank(crypto.randomUUID());
    // Each attempt in the other region has its own key: a refusal while the link travels is not kept as the answer.
    await u.linkSecondBank(start.current, crypto.randomUUID());
    start.current = null;
    setWaiting(false);
    setDone(true);
    reload();
  };
  const consent = status.consent;
  return (
    <div className="fw-stack">
      <Panel title={t('app.second_bank.title')} data-testid="second-bank">
        <p className="fw-uae-lead">{t('app.second_bank.intro', { region })}</p>
        <p className="fw-uae-note">{t('app.second_bank.shares')}</p>
        {status.link?.role === 'LINKED' && (
          <Notice status="info">
            <span data-testid="second-bank-role-linked">
              {t('app.second_bank.role.linked', { region: regionName(status.link.targetRegion) })}
            </span>
          </Notice>
        )}
      </Panel>
      {!consent ? (
        <Panel title={t('app.second_bank.consent_title')} data-testid="second-bank-consent">
          {!status.consentText.approved && (
            <p className="fw-uae-draft" data-testid="second-bank-draft-text">
              {t('app.consent.placeholder')}
            </p>
          )}
          <p className="fw-uae-consent">{status.consentText.text}</p>
          <label className="fw-uae-check">
            <input
              type="checkbox"
              data-testid="second-bank-accept"
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>{t('app.second_bank.consent_accept')}</span>
          </label>
          {error && <Notice status="failure">{error}</Notice>}
          <div className="fw-uae-actions">
            <Button
              data-testid="second-bank-consent-go"
              disabled={!accepted || busy}
              onClick={() =>
                void run(async () => {
                  await uaeOf(api).consentSecondBank(status.consentText.version);
                  reload();
                })
              }
            >
              {t('app.uae.continue')}
            </Button>
          </div>
        </Panel>
      ) : (
        <Panel title={t('app.second_bank.consent_title')}>
          <p data-testid="second-bank-consent-given">
            {consent.draft
              ? t('app.second_bank.consent_draft', { date: formatDate(consent.acceptedAt) })
              : t('app.second_bank.consent_given', { date: formatDate(consent.acceptedAt) })}
          </p>
          <ul className="fw-uae-tags">
            {consent.categories.map((c) => (
              <li key={c}>{has(`app.second_bank.category.${c}`) ? t(`app.second_bank.category.${c}`) : c}</li>
            ))}
          </ul>
          {done ? (
            <Notice status="success">
              <span role="status" data-testid="second-bank-done">
                {t('app.second_bank.done', { region })}
              </span>
            </Notice>
          ) : status.link?.state === 'LINKED' ? (
            <Notice status="success">
              <span data-testid="second-bank-linked">{t('app.second_bank.state.linked', { region })}</span>
            </Notice>
          ) : waiting ? (
            <Notice
              status="pending"
              action={
                <Button
                  variant="secondary"
                  data-testid="second-bank-retry"
                  disabled={busy}
                  onClick={() => void run(link)}
                >
                  {t('app.uae.try_again')}
                </Button>
              }
            >
              <span data-testid="second-bank-waiting">
                <b>{t('app.second_bank.retry_title')}</b> {t('app.second_bank.retry_text', { region })}
              </span>
            </Notice>
          ) : (
            <>
              {status.link?.state === 'STARTED' && (
                <p className="fw-uae-note" data-testid="second-bank-started">
                  {t('app.second_bank.state.started', { region })}
                </p>
              )}
              {error && <Notice status="failure">{error}</Notice>}
              <div className="fw-uae-actions">
                <Button data-testid="second-bank-start" disabled={busy} onClick={() => void run(link)}>
                  {busy ? t('app.second_bank.starting') : t('app.second_bank.start')}
                </Button>
              </div>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

export function SecondBankScreen() {
  const { api } = useSession();
  const status = useAsync(() => uaeOf(api).secondBank(), [api]);
  return (
    <div className="fw-uae">
      <PageHeader title={t('app.second_bank.title')} />
      <Load state={status} label="second bank">
        {(s) =>
          s.enabled ? (
            <SecondBankBody status={s} reload={status.reload} />
          ) : (
            <Notice status="info">{t('app.errors.second_bank_not_enabled')}</Notice>
          )
        }
      </Load>
    </div>
  );
}

/** Whether the company may hold a second bank: the founder's entry shows only then (and never on an error). */
export function useSecondBankOn(): boolean {
  const { api, can } = useSession();
  const allowed = can('onboarding:manage');
  const status = useAsync(
    () =>
      allowed
        ? uaeOf(api)
            .secondBank()
            .then((s) => s.enabled)
        : Promise.resolve(false),
    [api, allowed],
  );
  return status.status === 'success' && status.data;
}
