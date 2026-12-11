import { ApiError } from '../api/errors';
import { LiveOnGemApi } from '../api/live';
import { clearPendingConsent, pendingConsent, savePendingConsent } from '../screens/SignUpConsent';

// Founder walkthrough of 12 Dec 2026 (UAE): D5 and D6.

type Sent = { url: string; headers: Record<string, string> };

function fake(...answers: Array<[number, unknown]>) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string> });
    const [status, body] = answers.shift() ?? [200, {}];
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { sent, fetchImpl };
}

describe('D6: a session without a verified second factor after the forced setup', () => {
  it('wt1212_d6_mfa_required_confirms_the_second_factor_once_and_retries_with_a_fresh_token', async () => {
    const { sent, fetchImpl } = fake([401, { code: 'mfa_required' }], [200, []]);
    let asked = 0;
    const api = new LiveOnGemApi({
      baseUrl: '',
      fetchImpl,
      getToken: (o) => Promise.resolve(o?.fresh ? 'fresh' : 'stale'),
      reverify: () => Promise.resolve(true),
      confirmSecondFactor: () => {
        asked += 1;
        return Promise.resolve(true);
      },
    });
    expect(await api.accounts()).toEqual([]);
    expect(asked).toBe(1);
    expect(sent.map((s) => s.headers.Authorization)).toEqual(['Bearer stale', 'Bearer fresh']);
  });

  it('wt1212_d6_mfa_required_stays_refused_when_the_founder_does_not_confirm', async () => {
    const { sent, fetchImpl } = fake([401, { code: 'mfa_required' }]);
    const api = new LiveOnGemApi({
      baseUrl: '',
      fetchImpl,
      getToken: () => Promise.resolve('t'),
      reverify: () => Promise.resolve(true),
      confirmSecondFactor: () => Promise.resolve(false),
    });
    await expect(api.accounts()).rejects.toMatchObject({ status: 401, code: 'mfa_required' });
    expect(sent).toHaveLength(1);
  });

  it('wt1212_d6_a_second_mfa_required_after_confirming_is_not_asked_again', async () => {
    const { sent, fetchImpl } = fake([401, { code: 'mfa_required' }], [401, { code: 'mfa_required' }]);
    let asked = 0;
    const api = new LiveOnGemApi({
      baseUrl: '',
      fetchImpl,
      getToken: () => Promise.resolve('t'),
      reverify: () => Promise.resolve(true),
      confirmSecondFactor: () => {
        asked += 1;
        return Promise.resolve(true);
      },
    });
    await expect(api.accounts()).rejects.toBeInstanceOf(ApiError);
    expect(asked).toBe(1);
    expect(sent).toHaveLength(2);
  });
});

describe('D5: the terms accepted on the sign up page survive into the first signed-in tab', () => {
  const choice = { termsVersion: 't1', privacyVersion: 'p1', sessionRecording: false };
  afterEach(() => {
    clearPendingConsent();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('wt1212_d5_pending_consent_is_read_in_another_tab_of_the_same_browser', () => {
    savePendingConsent(choice);
    // A new tab (the email link, a second factor setup that reloads, or the browser reopened) has its own sessionStorage.
    sessionStorage.clear();
    expect(pendingConsent()).toEqual(choice);
  });

  it('wt1212_d5_pending_consent_expires_after_a_day', () => {
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now);
    savePendingConsent(choice);
    spy.mockReturnValue(now + 25 * 60 * 60 * 1000);
    expect(pendingConsent()).toBeNull();
    spy.mockRestore();
  });

  it('wt1212_d5_cleared_once_recorded', () => {
    savePendingConsent(choice);
    clearPendingConsent();
    expect(pendingConsent()).toBeNull();
  });
});
