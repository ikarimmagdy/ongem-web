import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { ApiError } from '../api/errors';
import { resetContent, setChannel } from '../i18n';
import {
  clearPendingConsent,
  ConsentGate,
  pendingConsent,
  savePendingConsent,
  useRecordingChoice,
} from '../screens/SignUpConsent';

/** UX-A-03 (G-164): the signed-in app waits for what the founder accepted; recording follows their own choice. */
const session = vi.hoisted(() => ({ mode: 'live' as string, homeApi: null as unknown }));
vi.mock('../session', () => ({ useSession: () => session }));

function Probe() {
  return <p data-testid="app">{useRecordingChoice() ? 'records' : 'no recording'}</p>;
}

const legal = () =>
  act(() => {
    for (const l of ['en', 'ar'] as const)
      setChannel(l, 'legal', {
        channel: 'legal',
        locale: l,
        version: 'sha256:legal-v1',
        entries: {
          'legal.terms.title': 'Terms of use',
          'legal.terms.body': 'Published terms.',
          'legal.privacy.title': 'Privacy notice',
          'legal.privacy.body': 'Published notice.',
        },
        meta: { 'legal.terms.body': { version: '2026-11-08' } },
        fallback: [],
      });
  });

const gate = (api: DemoOnGemApi) => {
  session.homeApi = api;
  return render(
    <ConsentGate>
      <Probe />
    </ConsentGate>,
  );
};

afterEach(() => {
  clearPendingConsent();
  resetContent();
  session.mode = 'live';
});

describe('UX-A-03 consent gate', () => {
  it('UX_A_03_first_signed_in_call_records_the_sign_up_choice', async () => {
    savePendingConsent({ termsVersion: '2026-11-08', privacyVersion: '2026-11-08', sessionRecording: false });
    const api = new DemoOnGemApi();
    gate(api);
    expect(await screen.findByTestId('app')).toHaveTextContent('no recording');
    expect(await api.signUpConsent()).toMatchObject({ channel: 'web', sessionRecording: false });
    expect(api.calls).toContain('recordSignUpConsent');
    expect(pendingConsent()).toBeNull();
  });

  it('UX_A_03_without_a_record_the_step_comes_first_and_recording_needs_the_tick', async () => {
    legal();
    const api = new DemoOnGemApi();
    gate(api);
    expect(await screen.findByTestId('consent-gate')).toBeInTheDocument();
    expect(screen.queryByTestId('app')).toBeNull();
    await userEvent.click(screen.getByTestId('signup-consent-accept'));
    await userEvent.click(screen.getByTestId('signup-consent-continue'));
    expect(await screen.findByTestId('app')).toHaveTextContent('no recording');
    expect(await api.signUpConsent()).toMatchObject({
      termsVersion: '2026-11-08',
      privacyVersion: 'sha256:legal-v1',
      channel: 'web',
      sessionRecording: false,
    });
  });

  it('UX_A_03_a_recorded_yes_turns_recording_on', async () => {
    const api = new DemoOnGemApi();
    await api.recordSignUpConsent({
      termsVersion: 'a',
      privacyVersion: 'b',
      channel: 'web',
      sessionRecording: true,
    });
    gate(api);
    expect(await screen.findByTestId('app')).toHaveTextContent('records');
  });

  it('UX_A_03_an_unreadable_record_opens_the_app_without_recording', async () => {
    const api = new DemoOnGemApi();
    api.signUpConsent = () => Promise.reject(new ApiError(503, 'unavailable'));
    gate(api);
    expect(await screen.findByTestId('app')).toHaveTextContent('no recording');
  });

  it('UX_A_03_unloaded_legal_texts_show_an_error_with_retry_not_a_dead_continue', async () => {
    const served = {
      channel: 'legal',
      locale: 'en',
      version: 'sha256:legal-v2',
      entries: {
        'legal.terms.title': 'Terms of use',
        'legal.terms.body': 'Published terms.',
        'legal.privacy.title': 'Privacy notice',
        'legal.privacy.body': 'Published notice.',
      },
      meta: {},
      fallback: [],
    };
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify(served), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      gate(new DemoOnGemApi());
      expect(await screen.findByTestId('signup-consent-not-ready')).toBeInTheDocument();
      expect(screen.queryByTestId('signup-consent-continue')).toBeNull();
      await userEvent.click(screen.getByTestId('signup-consent-retry'));
      expect(await screen.findByTestId('signup-consent-not-ready')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByTestId('signup-consent-retry'));
      expect(await screen.findByTestId('signup-consent-accept')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/v1/public/content/legal?locale=en');
      expect(screen.getByTestId('signup-consent-continue')).toBeEnabled();
      expect(screen.queryByTestId('signup-consent-placeholder')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('UX_A_03_placeholder_legal_texts_are_marked_as_drafts', async () => {
    legal();
    act(() =>
      setChannel('en', 'legal', {
        channel: 'legal',
        locale: 'en',
        version: 'sha256:legal-placeholder',
        entries: {
          'legal.terms.title': 'Terms of use',
          'legal.terms.body': 'Placeholder terms.',
          'legal.privacy.title': 'Privacy notice',
          'legal.privacy.body': 'Placeholder notice.',
        },
        meta: {
          'legal.terms.body': { approved: false, placeholder: true } as unknown as Record<string, string>,
        },
        fallback: [],
      }),
    );
    gate(new DemoOnGemApi());
    expect(await screen.findByTestId('signup-consent-placeholder')).toHaveTextContent(
      'Draft, not approved: placeholder text.',
    );
    expect(screen.getByTestId('signup-consent-continue')).toBeEnabled();
  });

  it('UX_A_03_the_demo_has_no_step', async () => {
    session.mode = 'demo';
    const api = new DemoOnGemApi();
    gate(api);
    await waitFor(() => expect(screen.getByTestId('app')).toHaveTextContent('records'));
    expect(api.calls).not.toContain('signUpConsent');
  });
});
