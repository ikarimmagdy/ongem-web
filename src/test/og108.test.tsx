import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { NO_AUTH, type AuthSession } from '../auth';
import { handoverRefOf, isHandoverRef } from '../lib/handover';
import { isAppPath, siteRoutes } from '../public/content';
import { renderApp } from './render';

/**
 * OG-108 founder handover in the founder web (contract WS
 * `specs/OG-108-partner-api-launch-readiness/contracts/partner-api.md`, section 2). The link `/start/<ref>` routes
 * only: the landing reads the public call without a token, the ref waits in sessionStorage for the sign-in, and the
 * signed-in founder's `open` call selects the company and leads to its application.
 */

const REF = 'hnd_0123456789abcdef0123456789abcdef';
const KEY = 'ongem.handover';
const PUBLIC = `/api-dev/v1/public/handover/${REF}`;
const OPEN = `/api-dev/v1/onboarding/handover/${REF}/open`;
const HINT = 'f•••@bluefern-studio.example';

afterEach(() => vi.unstubAllGlobals());

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  credentials?: string;
}

/** A recording fetch: [answer] decides the handover calls, every other call gets a plain answer. */
function stubFetch(answer: (url: string, method: string) => Response | Promise<Response> | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({
        url,
        method,
        headers: (init.headers ?? {}) as Record<string, string>,
        credentials: init.credentials,
      });
      const own = answer(url, method);
      if (own) return Promise.resolve(own);
      if (url.endsWith('/v1/whereami'))
        return Promise.resolve(json({ companyId: null, region: null, apiBaseUrl: null }));
      if (url.endsWith('/v1/me'))
        return Promise.resolve(
          json({
            personId: 'prn_founder',
            tenantId: 'tn_dev',
            companyId: 'cmp_handed',
            memberships: [
              {
                id: 'mbr_1',
                companyId: 'cmp_handed',
                companyName: 'Bluefern Studio LLC',
                role: 'OWNER',
                state: 'ACTIVE',
              },
            ],
          }),
        );
      return Promise.resolve(json({ code: 'service_unavailable' }, 503));
    }),
  );
  return calls;
}

/** A build with sign-in, nobody signed in. */
const signedOut: AuthSession = { ...NO_AUTH, available: true };

function signedIn(signOut = vi.fn(() => Promise.resolve())): AuthSession {
  return {
    available: true,
    loaded: true,
    signedIn: true,
    user: { id: 'user_founder', name: 'Farah Founder', email: 'farah@bluefern-studio.example' },
    getToken: () => Promise.resolve('session-token'),
    signOut,
  };
}

const open = {
  companyName: 'Bluefern Studio LLC',
  emailHint: HINT,
  state: 'open',
  partnerName: 'Formation Co',
};

describe('OG-108 the handover link landing, signed out', () => {
  it('OG108_landing_open shows the company, that its details are with us, the email hint and both actions', async () => {
    const calls = stubFetch((url) => (url === PUBLIC ? json(open) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    const state = await screen.findByTestId('handover-open');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent('Bluefern Studio LLC');
    expect(screen.getByTestId('handover-details')).toHaveTextContent(
      "Formation Co has already sent us your company's details, so you do not need to enter them again.",
    );
    expect(screen.getByTestId('handover-instruction')).toHaveTextContent(
      `create your login or sign in with this email address: ${HINT}.`,
    );
    expect(screen.getByTestId('handover-email')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('link', { name: 'Create your login' })).toHaveAttribute(
      'href',
      '/sign-in?mode=sign-up',
    );
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(document.title).toContain('Continue your application');
    // The public read carries no token and no cookies; only the routing ref waits for the sign-in.
    const read = calls.find((c) => c.url === PUBLIC)!;
    expect(read.headers.Authorization).toBeUndefined();
    expect(read.credentials).toBe('omit');
    expect(sessionStorage.getItem(KEY)).toBe(REF);
    expect(sessionStorage.length).toBe(1);
    expect(localStorage.length).toBe(0);
  });

  it('OG108_landing_open without a partner name or a hint says the same in general words', async () => {
    stubFetch((url) =>
      url === PUBLIC ? json({ companyName: 'Bluefern Studio LLC', state: 'open' }) : undefined,
    );
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    await screen.findByTestId('handover-open');
    expect(screen.getByTestId('handover-details')).toHaveTextContent(
      "We already have your company's details, so you do not need to enter them again.",
    );
    expect(screen.getByTestId('handover-instruction')).toHaveTextContent(
      'sign in with the email address your invitation was sent to',
    );
    expect(screen.queryByTestId('handover-email')).toBeNull();
  });

  it('OG108_landing_loading shows a loading state until the API answers', async () => {
    let answer: (r: Response) => void = () => undefined;
    stubFetch((url) => (url === PUBLIC ? new Promise<Response>((ok) => (answer = ok)) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    expect(await screen.findByRole('status', { name: 'Loading your application' })).toBeInTheDocument();
    expect(screen.queryByTestId('handover-open')).toBeNull();
    answer(json(open));
    expect(await screen.findByTestId('handover-open')).toBeInTheDocument();
  });

  it('OG108_landing_not_found says the link is not valid, offers Sign in and keeps nothing', async () => {
    stubFetch((url) => (url === PUBLIC ? json({ code: 'not_found' }, 404) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    const state = await screen.findByTestId('handover-not-found');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent('This link is not valid');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByTestId('handover-create-login')).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('OG108_landing_not_found a path that is not a ref never reaches the API', async () => {
    const calls = stubFetch(() => undefined);
    renderApp('/start/not-a-ref', { mode: 'none', auth: signedOut });
    expect(await screen.findByTestId('handover-not-found')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/handover/'))).toEqual([]);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('OG108_landing_claimed says the application was already opened and offers Sign in', async () => {
    stubFetch((url) => (url === PUBLIC ? json({ ...open, state: 'claimed' }) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    const state = await screen.findByTestId('handover-claimed');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent(
      'This application has already been opened',
    );
    expect(state).toHaveTextContent(`Sign in with this email address to continue it: ${HINT}`);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByTestId('handover-create-login')).toBeNull();
    // The founder who opened it signs in again and is led back to it.
    expect(sessionStorage.getItem(KEY)).toBe(REF);
  });

  it('OG108_landing_ended says the application is no longer open and keeps nothing', async () => {
    stubFetch((url) => (url === PUBLIC ? json({ ...open, state: 'ended' }) : undefined));
    sessionStorage.setItem(KEY, REF);
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    const state = await screen.findByTestId('handover-ended');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent(
      'This application is no longer open',
    );
    expect(screen.queryByTestId('handover-create-login')).toBeNull();
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
  });

  it('OG108_landing_unreachable offers Try again, which reads the link again', async () => {
    let down = true;
    stubFetch((url) => {
      if (url !== PUBLIC) return undefined;
      return down ? Promise.reject(new TypeError('network')) : json(open);
    });
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    expect(await screen.findByTestId('handover-unreachable')).toHaveTextContent(
      'We could not load your application. Check your connection and try again.',
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('handover-open')).toBeInTheDocument();
  });

  it('OG108_landing_keyboard the actions are reached with the keyboard in order', async () => {
    stubFetch((url) => (url === PUBLIC ? json(open) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    await screen.findByTestId('handover-open');
    const create = screen.getByTestId('handover-create-login');
    for (let i = 0; i < 6 && document.activeElement !== create; i += 1) await userEvent.tab();
    expect(create).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByTestId('handover-sign-in')).toHaveFocus();
  });

  it('OG108_landing_arabic the page reads in Arabic and the email hint stays left to right', async () => {
    stubFetch((url) => (url === PUBLIC ? json(open) : undefined));
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedOut });
    await screen.findByTestId('handover-open');
    await userEvent.click(screen.getByTestId('language-switch'));
    expect(await screen.findByRole('link', { name: 'إنشاء بيانات الدخول' })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(screen.getByTestId('handover-email')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByTestId('handover-email')).toHaveTextContent(HINT);
  });

  it('OG108_demo the sample link renders from the demo data, with no API', async () => {
    const calls = stubFetch(() => undefined);
    renderApp('/start/hnd_demo_sample', { mode: 'none' });
    const state = await screen.findByTestId('handover-open');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent('Northwind Labs LLC');
    expect(screen.getByTestId('handover-email')).toHaveTextContent('d•••@example.com');
    expect(screen.getByRole('link', { name: 'Create your login' })).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/handover/'))).toEqual([]);
  });

  it('OG108_demo the sample link has its claimed, ended and unknown states', async () => {
    const one = renderApp('/start/hnd_demo_claimed', { mode: 'none' });
    expect(await screen.findByTestId('handover-claimed')).toBeInTheDocument();
    one.unmount();
    const two = renderApp('/start/hnd_demo_ended', { mode: 'none' });
    expect(await screen.findByTestId('handover-ended')).toBeInTheDocument();
    two.unmount();
    renderApp('/start/hnd_0000000000000000000000000000dead', { mode: 'none' });
    expect(await screen.findByTestId('handover-not-found')).toBeInTheDocument();
  });

  it('OG108_route the link is an app path at the edge and a ref has one shape', () => {
    expect(isAppPath(`/start/${REF}`)).toBe(true);
    expect(siteRoutes().app).toContain('start');
    expect(isHandoverRef(REF)).toBe(true);
    expect(isHandoverRef('hnd_')).toBe(false);
    expect(isHandoverRef('pco_0123456789abcdef')).toBe(false);
    expect(handoverRefOf(`/start/${REF}`)).toBe(REF);
    expect(handoverRefOf(`/start/${REF}/more`)).toBeNull();
    expect(handoverRefOf('/start/%E0%A4%A')).toBeNull();
  });
});

describe('OG-108 after sign-in', () => {
  it('OG108_open_success the waiting ref is opened, its company is selected and the application shows', async () => {
    const calls = stubFetch((url, method) =>
      url === OPEN && method === 'POST'
        ? json({ companyId: 'cmp_handed', applicationId: 'app_1', state: 'claimed' })
        : undefined,
    );
    sessionStorage.setItem(KEY, REF);
    // Where sign-in leaves the founder: the ref is picked up from there.
    renderApp('/sign-in', { mode: 'none', auth: signedIn() });
    await waitFor(() =>
      expect(calls.some((c) => c.url === '/api-dev/v1/onboarding/applications')).toBe(true),
    );
    const opened = calls.filter((c) => c.url === OPEN);
    expect(opened).toHaveLength(1);
    expect(opened[0]!.method).toBe('POST');
    expect(opened[0]!.headers.Authorization).toBe('Bearer session-token');
    // Opened in the founder's default context, never under a company picked earlier.
    expect(opened[0]!.headers['X-Company-Id']).toBeUndefined();
    // Every call of the application screen runs in the company the API answered.
    const application = calls.find((c) => c.url === '/api-dev/v1/onboarding/applications')!;
    expect(application.headers['X-Company-Id']).toBe('cmp_handed');
    expect(calls.indexOf(application)).toBeGreaterThan(calls.indexOf(opened[0]!));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(screen.queryByTestId('handover-page')).toBeNull();
    // No token is ever kept in the browser.
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('session-token');
  });

  it('OG108_open_success a signed-in founder who opens the link is taken straight to the application', async () => {
    const calls = stubFetch((url) =>
      url === OPEN ? json({ companyId: 'cmp_handed', applicationId: 'app_1', state: 'claimed' }) : undefined,
    );
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedIn() });
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.url === '/api-dev/v1/onboarding/applications' && c.headers['X-Company-Id'] === 'cmp_handed',
        ),
      ).toBe(true),
    );
    // Signed in, the public read is not needed.
    expect(calls.some((c) => c.url === PUBLIC)).toBe(false);
  });

  it('OG108_open_mismatch says the application went to another address, shows none and offers Sign out', async () => {
    const signOut = vi.fn(() => Promise.resolve());
    stubFetch((url) => (url === OPEN ? json({ code: 'handover_email_mismatch' }, 409) : undefined));
    sessionStorage.setItem(KEY, REF);
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedIn(signOut) });
    const state = await screen.findByTestId('handover-mismatch');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent(
      'This application was sent to another email address',
    );
    expect(state).toHaveTextContent(
      'Sign out, then sign in with the email address your invitation was sent to.',
    );
    expect(state.textContent).not.toContain('@');
    // The ref waits for the sign-in with the right address.
    expect(sessionStorage.getItem(KEY)).toBe(REF);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('OG108_open_mismatch Continue to the app leaves the link behind', async () => {
    const calls = stubFetch((url) =>
      url === OPEN ? json({ code: 'handover_email_mismatch' }, 409) : undefined,
    );
    sessionStorage.setItem(KEY, REF);
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedIn() });
    await screen.findByTestId('handover-mismatch');
    await userEvent.click(screen.getByRole('button', { name: 'Continue to the app' }));
    await waitFor(() => expect(screen.queryByTestId('handover-page')).toBeNull());
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(calls.filter((c) => c.url === OPEN)).toHaveLength(1);
  });

  it('OG108_open_not_found forgets the ref, says the link is not valid and leads on to the app', async () => {
    const calls = stubFetch((url) => (url === OPEN ? json({ code: 'not_found' }, 404) : undefined));
    sessionStorage.setItem(KEY, REF);
    renderApp('/', { mode: 'none', auth: signedIn() });
    const state = await screen.findByTestId('handover-not-found');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent('This link is not valid');
    expect(sessionStorage.getItem(KEY)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Continue to the app' }));
    await waitFor(() => expect(screen.queryByTestId('handover-page')).toBeNull());
    expect(calls.filter((c) => c.url === OPEN)).toHaveLength(1);
  });

  it('OG108_open_ended forgets the ref and says the application is no longer open', async () => {
    stubFetch((url) => (url === OPEN ? json({ code: 'handover_ended' }, 409) : undefined));
    sessionStorage.setItem(KEY, REF);
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedIn() });
    const state = await screen.findByTestId('handover-ended');
    expect(within(state).getByRole('heading', { level: 1 })).toHaveTextContent(
      'This application is no longer open',
    );
    expect(screen.getByRole('button', { name: 'Continue to the app' })).toBeInTheDocument();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('OG108_open_failed an API that does not answer keeps the ref and offers Try again', async () => {
    let down = true;
    const calls = stubFetch((url) => {
      if (url !== OPEN) return undefined;
      return down
        ? json({ code: 'service_unavailable' }, 503)
        : json({ companyId: 'cmp_handed', applicationId: 'app_1', state: 'claimed' });
    });
    sessionStorage.setItem(KEY, REF);
    renderApp(`/start/${REF}`, { mode: 'none', auth: signedIn() });
    expect(await screen.findByTestId('handover-open-failed')).toHaveTextContent(
      'We could not open your application. Try again.',
    );
    expect(sessionStorage.getItem(KEY)).toBe(REF);
    down = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(sessionStorage.getItem(KEY)).toBeNull());
    expect(calls.filter((c) => c.url === OPEN)).toHaveLength(2);
  });

  it('OG108_demo in the demo the sample link opens the sample application', async () => {
    const api = new DemoOnGemApi();
    sessionStorage.setItem(KEY, 'hnd_demo_sample');
    renderApp('/sign-in', { api });
    expect(await screen.findByRole('heading', { name: 'Account application' })).toBeInTheDocument();
    expect(api.calls).toContain('openHandover');
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('OG108_demo the sample mismatch link shows the other address screen', async () => {
    renderApp('/start/hnd_demo_mismatch');
    expect(await screen.findByTestId('handover-mismatch')).toBeInTheDocument();
  });
});
