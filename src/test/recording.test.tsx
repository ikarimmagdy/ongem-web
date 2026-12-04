import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { snapshot } from 'rrweb-snapshot';
import { DemoOnGemApi } from '../api/demo';
import { maskAll, maskNodeText, maskText } from '../recording/mask';
import { EventQueue, privacyLine, RRWEB_OPTIONS } from '../recording/Recorder';
import {
  loadRecordingSettings,
  parseRecordingSettings,
  privacyLineOff,
  privacyLineRecording,
  RECORDING_OFF,
  recordingSettings,
  setRecordingSettings,
} from '../recording/privacy';
import { renderApp, navLink } from './render';

// Recording is on when ongem-core says so (OG-073); these tests cover the recorder itself, so they turn it on the way
// the server's answer does (the shell loads the recorder lazily, OG-055).
beforeEach(() => setRecordingSettings({ enabled: true, maskDigitRun: 3 }));
afterEach(() => setRecordingSettings(RECORDING_OFF));

describe('OG-073 recording settings and the three-digit mask', () => {
  it('masks any run of three or more digits: a last four and a three-digit code, not "2 items"', () => {
    expect(maskText('Card ending 1234')).toBe('Card ending [digits]');
    expect(maskText('Code 246')).toBe('Code [digits]');
    expect(maskText('Account •••• 4821, 2 items')).toBe('Account •••• [digits], 2 items');
    expect(maskText('2 items, page 12')).toBe('2 items, page 12');
    expect(maskText('Routing 021 000 021')).toBe('Routing [digits]');
    expect(maskNodeText('Sent to 987', null)).toBe('Sent to [digits]');
  });

  it('keeps amounts, ids and ISO dates as before', () => {
    expect(maskText('Pay US$1,250.00 now')).toBe('Pay [amount] now');
    expect(maskText('acc_9f12345 on 2026-11-26')).toBe('acc_9f12345 on 2026-11-26');
    expect(maskNodeText('1,250.00', null)).toBe('[amount]');
  });

  it('the digit-run length is configuration', () => {
    setRecordingSettings({ enabled: true, maskDigitRun: 5 });
    expect(maskText('Code 246 and 12345')).toBe('Code 246 and [digits]');
    expect(maskText('Code 246', 3)).toBe('Code [digits]');
  });

  it('reads on or off from ongem-core, and stays off when it cannot', async () => {
    const answer = (body: unknown, ok = true) =>
      (() => Promise.resolve({ ok, json: () => Promise.resolve(body) })) as unknown as typeof fetch;
    const urls: string[] = [];
    const on = ((url: string) => {
      urls.push(url);
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ enabled: true, maskDigitRun: 4 }) });
    }) as unknown as typeof fetch;
    expect(await loadRecordingSettings('https://api.test/', on)).toEqual({ enabled: true, maskDigitRun: 4 });
    expect(urls).toEqual(['https://api.test/v1/public/recording']);
    expect(privacyLine()).toBe(privacyLineRecording());
    expect(await loadRecordingSettings('https://api.test', answer({ enabled: true }, false))).toEqual(
      RECORDING_OFF,
    );
    expect(await loadRecordingSettings('https://api.test', () => Promise.reject(new Error('down')))).toEqual(
      RECORDING_OFF,
    );
    expect(recordingSettings()).toEqual(RECORDING_OFF);
    expect(privacyLine()).toBe(privacyLineOff());
    expect(parseRecordingSettings({ enabled: 'true', maskDigitRun: 9 })).toEqual(RECORDING_OFF);
  });
});

describe('recording (OG-031 R5, R6, R8)', () => {
  it('screen_and_action_events_AC_R5_2', async () => {
    const api = new DemoOnGemApi();
    renderApp('/', { api });
    await screen.findByTestId('home-total');
    // The recorder mounts once the recording settings have been read; under load that can follow the first screen.
    await waitFor(() => expect(api.calls).toContain('startRecording'));
    await userEvent.click(navLink('accounts')!);
    await screen.findByTestId('accounts-list');
    await userEvent.click(screen.getByTestId('account-acc_demo_ops'));
    await screen.findByTestId('account-detail');
    await userEvent.click(navLink('settings')!);
    await screen.findByTestId('sign-out');
    await userEvent.click(screen.getByTestId('sign-out'));
    await waitFor(() => expect(api.recorded.length).toBeGreaterThan(4));
    const screens = api.recorded.filter((e) => e.type === 'SCREEN').map((e) => e.name);
    expect(screens).toEqual(
      expect.arrayContaining(['/', '/accounts', '/accounts/acc_demo_ops', '/settings']),
    );
    const actions = api.recorded.filter((e) => e.type === 'ACTION').map((e) => e.name);
    // The side menu links carry their test id (design system 1.0.1), which names their action like any other.
    expect(actions).toEqual(expect.arrayContaining(['nav-accounts', 'account-acc_demo_ops', 'sign-out']));
    expect(api.calls).toContain('startRecording');
  });

  it('masks props and names when the event is created AC_R6_1', async () => {
    const sent: unknown[] = [];
    const q = new EventQueue(
      { recordEvents: (_id, e) => (sent.push(...e), Promise.resolve({ stored: e.length })) },
      () => 'rss_1',
    );
    q.action('Pay US$1,250.00 to 123456789', {
      accountNumber: '000123456789',
      label: 'Balance $40.00',
      screen: '/payments',
    });
    q.screen('/accounts/acc_demo_ops');
    expect(q.pending[0]).toMatchObject({
      name: 'Pay [amount] to [digits]',
      props: { accountNumber: '[masked]', label: 'Balance [amount]', screen: '/payments' },
    });
    await q.flush();
    expect(JSON.stringify(sent)).not.toMatch(/1,250|123456789|40\.00/);
    expect(sent).toHaveLength(2);
  });

  it('rrweb_snapshot_masked_at_capture_AC_R6_1', async () => {
    renderApp('/accounts/acc_demo_ops', { api: new DemoOnGemApi() });
    await screen.findByTestId('account-detail');
    expect(document.body.textContent).toContain('US$126,100.16');
    const node = snapshot(document, {
      maskAllInputs: RRWEB_OPTIONS.maskAllInputs,
      maskTextSelector: RRWEB_OPTIONS.maskTextSelector,
      maskTextFn: RRWEB_OPTIONS.maskTextFn,
      maskInputFn: RRWEB_OPTIONS.maskInputFn,
    });
    const text = JSON.stringify(node);
    for (const secret of ['126,100.16', '128,450.16', '4821', '9034', 'US$'])
      expect(text).not.toContain(secret);
    expect(text).toContain('Operating');
    expect(maskAll('US$1.00')).toBe('*******');
  });

  it('privacy_line_on_sign_in_and_settings_AC_R8_1', async () => {
    const { unmount } = renderApp('/sign-in', { mode: 'none' });
    expect(screen.getByTestId('privacy-line')).toHaveTextContent(privacyLine());
    unmount();
    renderApp('/settings');
    expect(await screen.findByTestId('privacy-line')).toHaveTextContent(privacyLine());
  });
});
