import { createContext, useContext, useState, type ReactNode } from 'react';
import { Button, Card, Notice, PageHeader } from '@ongem/design-system';
import type { SignUpConsent } from '../api/types';
import { errorText } from '../api/errors';
import { channelContent, getLocale, has, Md, metaOf, refreshChannel, t, useChannels } from '../i18n';
import { Skeleton } from '../lib/ui';
import { useAsync } from '../lib/useAsync';
import { legalTitle } from '../public/content';
import { useRecordingSettings } from '../recording/privacy';
import { useSession } from '../session';

/** What the founder chose on the consent step, before ongem-core has recorded it. */
export type ConsentChoice = Omit<SignUpConsent, 'acceptedAt' | 'channel'>;

const PENDING_KEY = 'ongem.signUpConsent';
/** ongem-core takes a version of 1 to 64 characters. */
const MAX_VERSION = 64;

/**
 * UX-A-03: the version of a legal page the founder is shown. Its entry's `version` meta when the legal team set one;
 * otherwise the legal channel's own version (a hash of exactly the texts served), so the record names what was read.
 * Empty when the page is not published: then nothing can be accepted.
 */
export function legalVersion(slug: 'terms' | 'privacy'): string {
  if (!has(`legal.${slug}.body`)) return '';
  const m = { ...metaOf(`legal.${slug}.body`), ...metaOf(`legal.${slug}.title`) };
  const own = typeof m.version === 'string' || typeof m.version === 'number' ? String(m.version).trim() : '';
  return (own || channelContent('legal', getLocale())?.version || '').slice(0, MAX_VERSION);
}

/**
 * UX-A-03: whether a legal page shown is a non-production placeholder (ongem-core serves it with `placeholder: true`);
 * the step then says so, and ongem-core records the acceptance as a draft, never an agreement.
 */
export function legalPlaceholder(slug: 'terms' | 'privacy'): boolean {
  return [`legal.${slug}.body`, `legal.${slug}.title`].some((k) => String(metaOf(k).placeholder) === 'true');
}

/** How long a choice made on the sign-up screen waits to be recorded (D5 of the 12 Dec walkthrough: a day). */
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * The choice made on the sign-up screen, kept in this browser until the first signed-in call records it. Founder
 * walkthrough 12 Dec 2026 (D5): kept in localStorage, not this tab's sessionStorage, because sign up can finish in
 * another tab (the email link, the second factor setup, the browser reopened); it holds only the two versions and the
 * recording choice, and is dropped after a day.
 */
export function savePendingConsent(choice: ConsentChoice) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...choice, savedAt: Date.now() }));
  } catch {
    // Private mode without storage: the signed-in step asks again.
  }
}

export function pendingConsent(): ConsentChoice | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<ConsentChoice> & { savedAt?: unknown }) : null;
    const fresh = typeof v?.savedAt === 'number' && Date.now() - v.savedAt < PENDING_TTL_MS;
    return v &&
      fresh &&
      typeof v.termsVersion === 'string' &&
      typeof v.privacyVersion === 'string' &&
      v.termsVersion &&
      v.privacyVersion
      ? {
          termsVersion: v.termsVersion,
          privacyVersion: v.privacyVersion,
          sessionRecording: v.sessionRecording === true,
        }
      : null;
  } catch {
    return null;
  }
}

export function clearPendingConsent() {
  try {
    localStorage.removeItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing kept.
  }
}

/**
 * UX-A-03: the terms of use and the privacy notice as published (never text written here), one box to accept both, and
 * the founder's own choice about screen recording, off until they tick it. The choice shows only while ongem-core
 * records at all; otherwise it is sent as off.
 */
export function ConsentForm({
  onAccept,
  busy = false,
  error = null,
}: {
  onAccept(choice: ConsentChoice): void;
  busy?: boolean;
  error?: string | null;
}) {
  useChannels('legal');
  const recording = useRecordingSettings();
  const [accepted, setAccepted] = useState(false);
  const [record, setRecord] = useState(false);
  const [missing, setMissing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const termsVersion = legalVersion('terms');
  const privacyVersion = legalVersion('privacy');
  const ready = !!termsVersion && !!privacyVersion;
  const placeholder = ready && (legalPlaceholder('terms') || legalPlaceholder('privacy'));
  const retry = async () => {
    setRetrying(true);
    try {
      await refreshChannel('legal');
    } finally {
      setRetrying(false);
    }
  };
  const submit = () => {
    if (!accepted) return setMissing(true);
    onAccept({ termsVersion, privacyVersion, sessionRecording: recording.enabled && record });
  };
  return (
    <div
      className="fw-consent fw-signup-consent"
      data-testid="signup-consent"
      role="group"
      aria-labelledby="signup-consent-title"
    >
      <strong id="signup-consent-title">{t('app.consent.title')}</strong>
      <p>{t('app.consent.intro')}</p>
      {!ready ? (
        <Notice
          status="failure"
          action={
            <Button data-testid="signup-consent-retry" disabled={retrying} onClick={() => void retry()}>
              {t('app.common.try_again')}
            </Button>
          }
        >
          <span data-testid="signup-consent-not-ready">{t('app.consent.not_ready')}</span>
        </Notice>
      ) : (
        <>
          {placeholder && (
            <Notice status="pending">
              <span data-testid="signup-consent-placeholder">{t('app.consent.placeholder')}</span>
            </Notice>
          )}
          {(['terms', 'privacy'] as const).map((slug) => (
            <details key={slug} className="fw-signup-consent__doc" data-testid={`signup-consent-${slug}`}>
              <summary>{legalTitle(slug)}</summary>
              <div className="pub-prose">
                <Md k={`legal.${slug}.body`} />
              </div>
            </details>
          ))}
          <label className="fw-consent__accept">
            <input
              type="checkbox"
              data-testid="signup-consent-accept"
              checked={accepted}
              aria-invalid={missing && !accepted}
              aria-describedby={missing && !accepted ? 'signup-consent-required' : undefined}
              onChange={(e) => {
                setAccepted(e.target.checked);
                setMissing(false);
              }}
            />
            <span>{t('app.consent.accept')}</span>
          </label>
          {missing && !accepted && (
            <p id="signup-consent-required" className="fw-signup-consent__required" role="alert">
              {t('app.consent.required')}
            </p>
          )}
          {recording.enabled && (
            <label className="fw-consent__accept">
              <input
                type="checkbox"
                data-testid="signup-consent-recording"
                checked={record}
                onChange={(e) => setRecord(e.target.checked)}
              />
              <span>{t('app.consent.recording')}</span>
            </label>
          )}
        </>
      )}
      {error && (
        <Notice status="failure">
          <span data-testid="signup-consent-error">{error}</span>
        </Notice>
      )}
      {ready && (
        <div>
          <Button data-testid="signup-consent-continue" disabled={busy} onClick={submit}>
            {t('app.consent.continue')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Whether this person chose screen recording; the demo has no founder of its own and follows the server's switch. */
const RecordingChoice = createContext(true);
export const useRecordingChoice = () => useContext(RecordingChoice);

/**
 * UX-A-03: before the signed-in app, ongem-core must hold what this person accepted. A choice made on the sign-up screen
 * is recorded on the first call; with none, the consent step shows here. When the record cannot be read, the app opens
 * without recording and asks again next time.
 */
export function ConsentGate({ children }: { children: ReactNode }) {
  const { mode, homeApi } = useSession();
  const [n, setN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = mode === 'live';
  const state = useAsync(async (): Promise<SignUpConsent | null> => {
    if (!live) return null;
    const have = await homeApi.signUpConsent();
    if (have) return have;
    const pending = pendingConsent();
    if (!pending) return null;
    const saved = await homeApi.recordSignUpConsent({ ...pending, channel: 'web' });
    clearPendingConsent();
    return saved;
  }, [homeApi, live, n]);
  if (!live) return <RecordingChoice.Provider value>{children}</RecordingChoice.Provider>;
  if (state.status === 'loading') return <Skeleton label={t('app.common.loading.consent')} />;
  if (state.status === 'error')
    return <RecordingChoice.Provider value={false}>{children}</RecordingChoice.Provider>;
  if (state.data)
    return (
      <RecordingChoice.Provider value={state.data.sessionRecording}>{children}</RecordingChoice.Provider>
    );
  const accept = async (choice: ConsentChoice) => {
    setBusy(true);
    setError(null);
    try {
      await homeApi.recordSignUpConsent({ ...choice, channel: 'web' });
      clearPendingConsent();
      setN((x) => x + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="fw-consent-gate" id="main" data-testid="consent-gate">
      <PageHeader title={t('app.consent.title')} />
      <Card>
        <ConsentForm onAccept={(c) => void accept(c)} busy={busy} error={error} />
      </Card>
    </main>
  );
}
