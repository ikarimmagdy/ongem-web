import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuthSession } from './auth';
import { getLocale, Md, t, tList, useChannels, useContent } from './i18n';
import {
  Button,
  configureFormat,
  Icon,
  LocaleProvider,
  Notice,
  ThemeProvider,
  ToastProvider,
  useLocale,
} from '@ongem/design-system';
import { IS_AE, REGION_CONFIG } from './region';
import { Skeleton } from './lib/ui';
import { useBrandConfig } from './lib/brand';
import { brandThemes, THEME_STORAGE_PREFIX } from './lib/appearance';
import { HANDOVER_PATH, handoverPath, handoverRefOf, pendingHandover } from './lib/handover';
import { HandoverScreen } from './screens/Handover';
import { SessionProvider, useSession, type Mode } from './session';
import { privacyLine, useRecordingSettings } from './recording/privacy';
import { ACCEPTANCE_ENABLED, PAY_LINK_PATH } from './acceptance/flag';
import { isAppPath, isPublicPath } from './public/content';
import { Footer, Header, PublicSite } from './public/PublicSite';
import { usePageHead } from './public/seo';
import './web.css';
import './motion.css';
import { ErrorBoundary } from './lib/ErrorBoundary';
import { signInDemoOn } from './public/site';
import { ConsentForm, pendingConsent, savePendingConsent } from './screens/SignUpConsent';

export { NAV } from './nav';

// The design system's figures (StatBlock, Money) in the region's money style: US$ in the US build, AED 1,250.00 in AE.
configureFormat({
  timeZone: REGION_CONFIG.timeZone,
  timeZoneLabel: REGION_CONFIG.zoneLabel,
  currencySymbols: IS_AE ? {} : { USD: 'US$' },
});

// The signed-in shell and its screens are a separate chunk, so the first screen loads only what sign-in needs (OG-030-N3).
const loadSignedIn = () => import('./SignedIn');
const SignedIn = lazy(loadSignedIn);
// OG-058: the buyer's pay link page is its own chunk; Stripe.js loads from it only when the card form shows.
const PayLinkPage = lazy(() => import('./acceptance/PayLinkPage').then((m) => ({ default: m.PayLinkPage })));

/** Loads [load] once the page has loaded and a short pause has passed, so it never competes with the first screen. */
function prefetchAfterLoad(load: () => Promise<unknown>, delayMs = 1500): () => void {
  let timer: number | undefined;
  const start = () => {
    timer = window.setTimeout(() => void load(), delayMs);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
  return () => {
    window.removeEventListener('load', start);
    window.clearTimeout(timer);
  };
}

/** The brand panel's marks, one per promise (decorative; the words carry the meaning). */
const AUTH_POINT_ICONS = ['lock', 'team', 'eyeOff'] as const;

/**
 * Sign-in and sign-up with the Clerk customer instance, under the public site's header and above its footer (UX-04):
 * the design v7 brand panel beside the form, the form on the page itself with no card around it and none from Clerk
 * (`clerkAppearance` embedded). With no key the build says so and offers demo mode (OG-030 R1); `?mode=sign-up` shows
 * the sign-up form (OG-032 R5).
 */
export function SignInScreen() {
  const auth = useAuthSession();
  const { enterDemo } = useSession();
  const signUp = new URLSearchParams(useLocation().search).get('mode') === 'sign-up';
  // Fetch the shell while the founder reads the sign-in screen, so entering stays instant; after the page has loaded, so
  // it does not compete with the first screen for bandwidth (OG-030-N3).
  useEffect(() => prefetchAfterLoad(loadSignedIn), []);
  useChannels('web_public', 'legal');
  const recordingSettings = useRecordingSettings();
  // Its own title and description, out of search (PS-035); the missing key is a note for developers only (PS-009).
  const page = signUp ? 'sign_up' : 'sign_in';
  usePageHead(
    '/sign-in',
    { title: t(`web.page.${page}.title`), description: t(`web.page.${page}.description`) },
    [],
    { noindex: true },
  );
  useEffect(() => {
    if (!auth.available) console.info('sign-in: this build has no VITE_CLERK_PUBLISHABLE_KEY; demo only');
  }, [auth.available]);
  const Form = signUp ? (auth.SignUp ?? auth.SignIn) : auth.SignIn;
  const [consented, setConsented] = useState(() => pendingConsent() !== null);
  return (
    <div className="pub fw-auth">
      <Header />
      <main className="fw-auth__main" id="main">
        <div className="fw-auth__split">
          {/* The brand panel (design v7 sign-in): words only, the form beside it is the page's one task. */}
          <div className="fw-auth__brand">
            <div className="fw-auth__brand-copy">
              <p className="fw-auth__eyebrow">{t('web.auth.eyebrow')}</p>
              <p className="fw-auth__brand-title">{t('web.auth.brand_title')}</p>
              <p className="fw-auth__brand-lede">
                {signUp ? t('web.auth.sign_up_lede') : t('web.auth.sign_in_intro')}
              </p>
            </div>
            <ul className="fw-auth__points">
              {tList('web.auth.promises').map((p, i) => (
                <li key={p}>
                  <span className="fw-auth__point-icon" aria-hidden="true">
                    <Icon name={AUTH_POINT_ICONS[i % AUTH_POINT_ICONS.length] ?? 'check'} />
                  </span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>
          <section className="fw-auth__form" aria-labelledby="auth-title">
            <div className="fw-auth__card">
              <div className="fw-auth__head">
                <h1 id="auth-title" className="fw-auth__title">
                  {signUp ? t('web.auth.sign_up_title') : t('web.auth.sign_in_title')}
                </h1>
                <p className="fw-auth__sub">
                  {signUp ? t('web.auth.sign_up_sub') : t('web.auth.sign_in_sub')}
                </p>
              </div>
              {auth.pendingTask && auth.Task ? (
                <auth.Task task={auth.pendingTask} />
              ) : !auth.available ? (
                <Notice status="info">
                  <Md k="web.auth.not_configured" />
                </Notice>
              ) : !auth.loaded || !Form ? (
                <Skeleton label={t('web.auth.loading')} />
              ) : signUp && !consented ? (
                // UX-A-03: the terms, the privacy notice and the recording choice come first; the first signed-in call
                // records them (screens/SignUpConsent.tsx).
                <ConsentForm
                  onAccept={(choice) => {
                    savePendingConsent(choice);
                    setConsented(true);
                  }}
                />
              ) : (
                <div data-testid={signUp ? 'auth-sign-up' : 'auth-sign-in'}>
                  <Form />
                </div>
              )}
              {/* UX-A-32 (G-359): the demo on the sign-in screen is configuration (VITE_SIGN_IN_DEMO, default on). */}
              {signInDemoOn() && (
                <div className="fw-auth__demo">
                  <Button
                    data-testid="explore-demo"
                    variant={auth.available ? 'secondary' : 'primary'}
                    onClick={enterDemo}
                  >
                    {t('web.auth.demo')}
                  </Button>
                  <p className="fw-auth__hint">{t('web.auth.demo_hint')}</p>
                </div>
              )}
              <p className="fw-privacy" data-testid="privacy-line">
                {privacyLine(recordingSettings)}
              </p>
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export function Routed() {
  // Every text is read by key; a new language or a newer text from the API renders the page again (OG-033).
  useContent();
  const { mode, regionPending } = useSession();
  const { pendingTask, available: signInAvailable } = useAuthSession();
  const { pathname } = useLocation();
  // OG-058: a pay link is for a buyer, signed in or not; it never shows sign-in or the founder's shell.
  if (ACCEPTANCE_ENABLED && PAY_LINK_PATH.test(pathname))
    return (
      <Suspense fallback={<Skeleton label={t('app.get_paid.pay_page.loading')} />}>
        <Routes>
          <Route path="/pay/:token" element={<PayLinkPage />} />
        </Routes>
      </Suspense>
    );
  // OG-108: a founder handover link answers signed out (the landing) and signed in (it opens the application). A
  // sign-in that still has a task to finish shows sign-in first, as everywhere.
  if (HANDOVER_PATH.test(pathname) && !pendingTask)
    return <HandoverScreen handoverRef={handoverRefOf(pathname)} />;
  // Signed out, the public site answers its own paths (OG-032 R1, R5); every other path is sign-in, as before. A
  // sign-in that still has a task to finish (WEB-COR-07) always shows sign-in, so the task form is never hidden.
  // A path that is neither public nor the app's is the public not-found page, never sign-in (PS-008).
  if (mode === 'none')
    return (isPublicPath(pathname) || !isAppPath(pathname)) && !pendingTask ? (
      <PublicSite path={pathname} />
    ) : (
      <SignInScreen />
    );
  // OG-022 R25: no screen calls the API until the person's region is known.
  if (regionPending) return <Skeleton label={t('app.shell.loading_company')} />;
  // OG-108: the founder came from a handover link and has now signed in: back to the link, which opens the
  // application. The demo stands in for sign-in only in a build that has none.
  const handover = mode === 'live' || !signInAvailable ? pendingHandover() : null;
  if (handover) return <Navigate to={handoverPath(handover)} replace />;
  return (
    <Suspense fallback={<Skeleton label={t('app.shell.loading_company')} />}>
      <SignedIn />
    </Suspense>
  );
}

/** The design system's chrome words (Copy, Show amount, Notifications) follow the app's language (src/i18n). */
function ChromeLocale() {
  useContent();
  const locale = getLocale();
  const { locale: chrome, setLocale } = useLocale();
  useLayoutEffect(() => {
    if (chrome !== locale) setLocale(locale);
  }, [chrome, locale, setLocale]);
  return null;
}

export function App({ initialMode }: { initialMode?: Mode } = {}) {
  const brand = useBrandConfig();
  const themes = useMemo(() => brandThemes(brand), [brand]);
  return (
    <ThemeProvider storagePrefix={THEME_STORAGE_PREFIX} brandThemes={themes}>
      <LocaleProvider storagePrefix={THEME_STORAGE_PREFIX}>
        <ChromeLocale />
        <ToastProvider>
          <SessionProvider initialMode={initialMode}>
            <ErrorBoundary root>
              <Routed />
            </ErrorBoundary>
          </SessionProvider>
        </ToastProvider>
      </LocaleProvider>
    </ThemeProvider>
  );
}
