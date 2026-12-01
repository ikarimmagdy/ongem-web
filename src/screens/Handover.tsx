import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { OnGemApi } from '../api/client';
import { ApiError } from '../api/errors';
import { readPublicHandover } from '../api/live';
import type { HandoverOpened, PublicHandover } from '../api/types';
import { useAuthSession } from '../auth';
import { Button, Card, Logo, Notice } from '@ongem/design-system';
import { Skeleton } from '../lib/ui';
import { LanguageSwitch, T, t, useChannels, useContent } from '../i18n';
import { clearHandover, keepHandover } from '../lib/handover';
import { useAsync } from '../lib/useAsync';
import { usePageHead } from '../public/seo';
import { REGION } from '../region';
import { API_BASE_URL, useSession } from '../session';

const SIGN_IN = '/sign-in';
const SIGN_UP = '/sign-in?mode=sign-up';
/** The application of the company the handover opens (the Onboarding screen). */
const ONBOARDING = '/onboarding';

const PRIMARY = 'og-btn og-btn--primary og-btn--md';
const SECONDARY = 'og-btn og-btn--secondary og-btn--md';

/**
 * OG-108: the founder handover link (`/start/:ref`). Signed out it is the landing: whose application this is, the
 * email address to use (as the API masks it) and the way to sign up or sign in. Signed in it opens the application.
 * The link itself gives no access: the API opens the application only for the verified email the partner named.
 */
export function HandoverScreen({ handoverRef }: { handoverRef: string | null }) {
  useChannels('web_public', 'web_app');
  useContent();
  const auth = useAuthSession();
  const { mode, regionPending } = useSession();
  usePageHead(
    '/start',
    { title: t('app.handover.page_title'), description: t('app.handover.page_description') },
    [],
    { noindex: true },
  );
  // Signed in or not is not known yet, or the person's region is still being found: neither view may start.
  const waiting = mode === 'none' ? auth.available && !auth.loaded : regionPending;
  return (
    <div className="fw-handover" data-testid="handover-page">
      <header className="fw-handover__top">
        <Logo />
        <LanguageSwitch className="fw-handover__lang" />
      </header>
      <main className="fw-handover__main" id="main">
        <Card>
          {waiting ? (
            <Skeleton label={t('app.handover.loading')} />
          ) : mode === 'none' ? (
            <Landing handoverRef={handoverRef} />
          ) : (
            <Opening handoverRef={handoverRef} />
          )}
        </Card>
      </main>
    </div>
  );
}

/** One state of the page: a heading, its text and the actions under it. */
function State({
  testId,
  title,
  eyebrow,
  children,
  actions,
}: {
  testId: string;
  title: string;
  eyebrow?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="fw-handover__state" data-testid={testId}>
      {eyebrow && <p className="fw-handover__eyebrow">{eyebrow}</p>}
      <h1 className="fw-handover__title" data-testid="handover-title">
        {title}
      </h1>
      {children}
      {actions && <div className="fw-actions">{actions}</div>}
    </div>
  );
}

function SignInLink({ primary = false }: { primary?: boolean }) {
  return (
    <Link to={SIGN_IN} className={primary ? PRIMARY : SECONDARY} data-testid="handover-sign-in">
      {t('app.handover.sign_in')}
    </Link>
  );
}

function NotFound({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <State testId="handover-not-found" title={t('app.handover.not_found.title')} actions={actions}>
      <p>{children}</p>
    </State>
  );
}

/** The masked email address, left to right in Arabic too, and never recorded as text. */
function EmailHint({ hint }: { hint: string }) {
  return (
    <strong className="fw-handover__email" dir="ltr" data-mask data-testid="handover-email">
      {hint}
    </strong>
  );
}

/** Signed out: what the link names, read without a token. */
function Landing({ handoverRef }: { handoverRef: string | null }) {
  const auth = useAuthSession();
  const { homeApi } = useSession();
  // A build with sign-in asks the API; a build without one has only the demo, whose sample link answers.
  const live = auth.available;
  const read = useAsync<PublicHandover | null>(
    () =>
      !handoverRef
        ? Promise.resolve(null)
        : live
          ? readPublicHandover(API_BASE_URL, handoverRef)
          : homeApi.publicHandover(handoverRef),
    [handoverRef, live, homeApi],
  );
  const unknown =
    (read.status === 'success' && !read.data) ||
    (read.status === 'error' && read.error instanceof ApiError && read.error.status === 404);
  const data = read.status === 'success' ? read.data : null;
  // The ref waits for the sign-in only while the link can still lead somewhere.
  useEffect(() => {
    if (unknown || data?.state === 'ended') clearHandover();
    else if (data && handoverRef) keepHandover(handoverRef);
  }, [unknown, data, handoverRef]);

  if (read.status === 'loading') return <Skeleton label={t('app.handover.loading')} />;
  if (unknown) return <NotFound actions={<SignInLink />}>{t('app.handover.not_found.text')}</NotFound>;
  if (!data)
    return (
      <Notice
        status="failure"
        action={
          <Button data-testid="handover-retry" onClick={read.reload}>
            {t('app.common.try_again')}
          </Button>
        }
      >
        <span data-testid="handover-unreachable">{t('app.handover.unreachable')}</span>
      </Notice>
    );
  const email = { email: <EmailHint hint={data.emailHint} /> };
  if (data.state === 'ended')
    return (
      <State testId="handover-ended" title={t('app.handover.ended.title')}>
        <p>{t('app.handover.ended.text')}</p>
      </State>
    );
  if (data.state === 'claimed')
    return (
      <State
        testId="handover-claimed"
        title={t('app.handover.claimed.title')}
        actions={<SignInLink primary />}
      >
        <p>
          <T
            k={data.emailHint ? 'app.handover.claimed.text' : 'app.handover.claimed.text_plain'}
            vars={email}
          />
        </p>
      </State>
    );
  return (
    <State
      testId="handover-open"
      eyebrow={t('app.handover.eyebrow')}
      title={data.companyName}
      actions={
        <>
          <Link to={SIGN_UP} className={PRIMARY} data-testid="handover-create-login">
            {t('app.handover.create_login')}
          </Link>
          <SignInLink />
        </>
      }
    >
      <p data-testid="handover-details">
        {data.partnerName
          ? t('app.handover.details_from_partner', { partner: data.partnerName })
          : t('app.handover.details')}
      </p>
      <p data-testid="handover-instruction">
        <T k={data.emailHint ? 'app.handover.instruction' : 'app.handover.instruction_plain'} vars={email} />
      </p>
    </State>
  );
}

type Refusal = 'mismatch' | 'not_found' | 'ended' | 'failed';

function refusalOf(e: unknown): Refusal {
  if (e instanceof ApiError) {
    if (e.code === 'handover_email_mismatch') return 'mismatch';
    if (e.code === 'handover_ended') return 'ended';
    if (e.status === 404) return 'not_found';
  }
  return 'failed';
}

/** Signed in: asks the API to open the application, then moves to its company and the Onboarding screen. */
function Opening({ handoverRef }: { handoverRef: string | null }) {
  const session = useSession();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [refusal, setRefusal] = useState<Refusal | null>(handoverRef ? null : 'not_found');
  // The link belongs to this build's region, so the application is opened on that region's API.
  const home = session.homeApi;
  // One call per client, link and attempt, also when React runs the effect twice in development.
  const asked = useRef<{ api: OnGemApi; key: string; answer: Promise<HandoverOpened> } | null>(null);
  const latest = useRef({ session, navigate });
  latest.current = { session, navigate };

  useEffect(() => {
    if (!handoverRef) {
      clearHandover();
      return;
    }
    let alive = true;
    setRefusal(null);
    const api = home.region === REGION ? home : (home.forRegion(REGION) ?? home);
    const key = `${handoverRef} ${attempt}`;
    if (asked.current?.api !== home || asked.current.key !== key)
      asked.current = { api: home, key, answer: api.openHandover(handoverRef) };
    asked.current.answer.then(
      (opened) => {
        if (!alive) return;
        clearHandover();
        // The same selection as the company switcher: every later call carries this company as X-Company-Id.
        latest.current.session.switchCompany(opened.companyId, api.region);
        latest.current.navigate(ONBOARDING, { replace: true });
      },
      (e: unknown) => {
        if (!alive) return;
        const why = refusalOf(e);
        // A link that leads nowhere is forgotten; after a mismatch it waits for the sign-in with the right address.
        if (why === 'not_found' || why === 'ended') clearHandover();
        setRefusal(why);
      },
    );
    return () => {
      alive = false;
    };
  }, [home, handoverRef, attempt]);

  const toApp = (
    <Button
      variant="secondary"
      data-testid="handover-continue"
      onClick={() => {
        clearHandover();
        navigate('/', { replace: true });
      }}
    >
      {t('app.handover.continue')}
    </Button>
  );
  if (refusal === 'mismatch')
    return (
      <State
        testId="handover-mismatch"
        title={t('app.handover.mismatch.title')}
        actions={
          <>
            <Button data-testid="handover-sign-out" onClick={session.leave}>
              {t('app.common.sign_out')}
            </Button>
            {toApp}
          </>
        }
      >
        <p>{t('app.handover.mismatch.text')}</p>
      </State>
    );
  if (refusal === 'not_found')
    return <NotFound actions={toApp}>{t('app.handover.not_found.signed_in_text')}</NotFound>;
  if (refusal === 'ended')
    return (
      <State testId="handover-ended" title={t('app.handover.ended.title')} actions={toApp}>
        <p>{t('app.handover.ended.text')}</p>
      </State>
    );
  if (refusal === 'failed')
    return (
      <>
        <Notice
          status="failure"
          action={
            <Button data-testid="handover-retry" onClick={() => setAttempt((n) => n + 1)}>
              {t('app.common.try_again')}
            </Button>
          }
        >
          <span data-testid="handover-open-failed">{t('app.handover.open_failed')}</span>
        </Notice>
      </>
    );
  return <Skeleton label={t('app.handover.opening')} />;
}
