import {
  ClerkProvider,
  SignIn,
  SignUp,
  TaskChooseOrganization,
  TaskResetPassword,
  TaskSetupMFA,
  useAuth,
  useClerk,
  useReverification,
  useUser,
} from '@clerk/react';
import { isReverificationCancelledError } from '@clerk/react/errors';
import { arSA } from '@clerk/localizations/ar-SA';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { ReverificationHint } from '../api/reverify';
import { activeTheme, useTheme } from '@ongem/design-system';
import { clerkAppearance } from './appearance';
import { t, useContent } from '../i18n';
import { CLERK_PUBLISHABLE_KEY } from './key';
import { AuthProvider, NO_AUTH, type AuthSession } from './session';

export { CLERK_PUBLISHABLE_KEY };

/** Where each form's switch link goes: the other mode of the same OnGem page, never Clerk's hosted pages. */
const SIGN_IN_URL = '/sign-in';
const SIGN_UP_URL = '/sign-in?mode=sign-up';

/** The page already has its own heading, so Clerk's card shows none of its own: one heading per screen (OG-032 R20). */
function withoutHeader(appearance: ReturnType<typeof clerkAppearance>) {
  return { ...appearance, elements: { ...appearance.elements, header: { display: 'none' } } };
}

function ThemedSignIn() {
  const { theme } = useTheme();
  const appearance = useMemo(() => clerkAppearance(theme, { embedded: true }), [theme]);
  return <SignIn routing="hash" signUpUrl={SIGN_UP_URL} appearance={withoutHeader(appearance)} />;
}

function ThemedSignUp() {
  const { theme } = useTheme();
  const appearance = useMemo(() => clerkAppearance(theme, { embedded: true }), [theme]);
  return <SignUp routing="hash" signInUrl={SIGN_IN_URL} appearance={withoutHeader(appearance)} />;
}

/** Where Clerk sends a pending session: the console itself, which shows the task in place (no hosted page, no loop). */
const TASK_URLS = { 'choose-organization': '/', 'reset-password': '/', 'setup-mfa': '/' } as const;

/** Clerk's form for a pending session's task, themed; after it the console reloads on the page the person was on. */
function ThemedTask({ task }: { task: string }) {
  const { theme } = useTheme();
  const appearance = useMemo(() => clerkAppearance(theme, { embedded: true }), [theme]);
  const done = typeof window === 'undefined' ? '/' : taskReturnUrl(window.location);
  if (task === 'reset-password')
    return <TaskResetPassword redirectUrlComplete={done} appearance={appearance} />;
  if (task === 'setup-mfa') return <TaskSetupMFA redirectUrlComplete={done} appearance={appearance} />;
  return <TaskChooseOrganization redirectUrlComplete={done} appearance={appearance} />;
}

/**
 * Where Clerk returns after a task: this page, as an absolute URL on this origin. A path like `//evil.example` (the SPA
 * serves any path) would otherwise be a protocol-relative redirect off the site.
 */
export function taskReturnUrl(loc: Pick<Location, 'origin' | 'pathname' | 'search'>): string {
  const path = '/' + loc.pathname.replace(/^[/\\]+/, '');
  return new URL(path + loc.search, loc.origin).href;
}

const DEFAULT_HINT: ReverificationHint = { level: 'second_factor', afterMinutes: 10 };
/** D6: a session whose second factor was never verified is asked once; any verified age passes the API's check. */
const SECOND_FACTOR_MINUTES = 10;

/** Reverification as Clerk's hook expects it: the first call answers Clerk's hint, the retry after the dialog answers done. */
async function askOnce(state: { asked: boolean; hint: ReverificationHint }) {
  if (state.asked) return true;
  state.asked = true;
  return {
    clerk_error: {
      type: 'forbidden',
      reason: 'reverification-error',
      metadata: { reverification: state.hint },
    },
  };
}

function Bridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken, signOut } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const pendingTask = clerk.session?.status === 'pending' ? clerk.session.currentTask?.key : undefined;
  // Clerk hands out a new getToken on renders; keep one stable function so the API client is not rebuilt.
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);
  const token = useCallback(
    (opts?: { fresh?: boolean }) => tokenRef.current(opts?.fresh ? { skipCache: true } : undefined),
    [],
  );
  const out = useCallback(() => signOut(), [signOut]);
  const verify = useReverification(askOnce);
  const verifyRef = useRef(verify);
  useEffect(() => {
    verifyRef.current = verify;
  }, [verify]);
  const reverify = useCallback(async (hint?: ReverificationHint) => {
    try {
      await verifyRef.current({ asked: false, hint: hint ?? DEFAULT_HINT });
      return true;
    } catch (e) {
      if (isReverificationCancelledError(e)) return false;
      throw e;
    }
  }, []);
  // D6: one prompt for every call refused with mfa_required while this session's second factor is unverified (Clerk's
  // forced setup leaves the session's second factor age at -1, so the API refuses it until the code is entered).
  const confirming = useRef<Promise<boolean> | null>(null);
  const sessionRef = useRef(clerk.session);
  useEffect(() => {
    sessionRef.current = clerk.session;
  });
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const confirmSecondFactor = useCallback(() => {
    if (!userRef.current?.twoFactorEnabled) return Promise.resolve(false);
    const age = sessionRef.current?.factorVerificationAge;
    if (age && age[1] >= 0) return Promise.resolve(false);
    if (!confirming.current) {
      confirming.current = reverify({ level: 'second_factor', afterMinutes: SECOND_FACTOR_MINUTES })
        .catch(() => false)
        .finally(() => {
          confirming.current = null;
        });
    }
    return confirming.current;
  }, [reverify]);
  // The account modal opens outside the theme tree, so it takes the theme last applied to the page.
  const themed = () => {
    const theme = activeTheme();
    return theme ? { appearance: clerkAppearance(theme) } : {};
  };
  const account = useCallback(() => clerk.openUserProfile(themed()), [clerk]);
  const twoStep = useCallback(
    () => clerk.openUserProfile({ ...themed(), __experimental_startPath: '/security' }),
    [clerk],
  );

  const value = useMemo<AuthSession>(
    () => ({
      available: true,
      loaded: isLoaded,
      signedIn: !!isSignedIn,
      pendingTask,
      Task: ThemedTask,
      reverify,
      confirmSecondFactor,
      user: user
        ? {
            id: user.id,
            name: user.fullName || user.primaryEmailAddress?.emailAddress || user.id,
            email: user.primaryEmailAddress?.emailAddress,
            twoStep: user.twoFactorEnabled,
          }
        : undefined,
      getToken: token,
      signOut: out,
      manageAccount: account,
      setUpTwoStep: twoStep,
      SignIn: ThemedSignIn,
      SignUp: ThemedSignUp,
    }),
    [isLoaded, isSignedIn, pendingTask, user, token, out, account, twoStep, reverify, confirmSecondFactor],
  );
  return <AuthProvider value={value}>{children}</AuthProvider>;
}

/** Clerk's Arabic, with our words where it has none (the field placeholders). */
function arabic() {
  return {
    ...arSA,
    formFieldInputPlaceholder__emailAddress: t('web.auth.placeholder_email'),
    formFieldInputPlaceholder__emailAddress_username: t('web.auth.placeholder_email'),
    formFieldInputPlaceholder__password: t('web.auth.placeholder_password'),
    formFieldInputPlaceholder__signUpPassword: t('web.auth.placeholder_password'),
  };
}

export function ClerkAuth({ children }: { children: ReactNode }) {
  // Clerk's own words (labels, buttons, codes, errors) follow the app's language; English is Clerk's default.
  const locale = useContent();
  if (!CLERK_PUBLISHABLE_KEY) return <AuthProvider value={NO_AUTH}>{children}</AuthProvider>;
  return (
    <ClerkProvider
      publishableKey={CLERK_PUBLISHABLE_KEY}
      afterSignOutUrl="/"
      taskUrls={TASK_URLS}
      localization={locale === 'ar' ? arabic() : undefined}
    >
      <Bridge>{children}</Bridge>
    </ClerkProvider>
  );
}
