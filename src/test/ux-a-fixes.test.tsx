import { render, screen, within } from '@testing-library/react';
import { ErrorBoundary } from '../lib/ErrorBoundary';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi, type DemoOptions } from '../api/demo';
import { ApiError, errorText } from '../api/errors';
import { LiveOnGemApi } from '../api/live';
import { setPageTitle } from '../lib/title';
import { LEGAL_PAGES, legalGaps, legalGateMode } from '../../scripts/legal-gate.mjs';
import { orderDevices } from '../screens/Settings';
import type { DeviceView } from '../api/types';
import { renderApp } from './render';

/** Production readiness audit 4 Dec 2026, part A (founder web): one test or more per fixed finding. */

function withLocale(lang: string) {
  const langs = Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages');
  Object.defineProperty(navigator, 'languages', { configurable: true, get: () => [lang] });
  return () => {
    delete (navigator as unknown as Record<string, unknown>).languages;
    if (langs) Object.defineProperty(Navigator.prototype, 'languages', langs);
  };
}

describe('UX-A-02 amount fields (G-163)', () => {
  it('UX_A_02_dot_locale_refuses_a_decimal_comma_and_echoes_what_is_sent', async () => {
    const undo = withLocale('en-US');
    try {
      renderApp('/payments/new');
      const amount = await screen.findByTestId('payment-amount');
      await userEvent.type(amount, '12,50');
      expect(await screen.findByText(/cannot tell which mark starts the decimals/)).toBeInTheDocument();
      expect(screen.queryByTestId('amount-echo')).toBeNull();
      await userEvent.clear(amount);
      await userEvent.type(amount, '1,250.50');
      expect(await screen.findByTestId('amount-echo')).toHaveTextContent('Reads as US$1,250.50');
    } finally {
      undo();
    }
  });

  it('UX_A_02_comma_locale_reads_the_comma_as_decimals', async () => {
    const undo = withLocale('de-DE');
    try {
      renderApp('/payments/new');
      const amount = await screen.findByTestId('payment-amount');
      await userEvent.type(amount, '12,50');
      expect(await screen.findByTestId('amount-echo')).toHaveTextContent('Reads as US$12.50');
    } finally {
      undo();
    }
  });
});

describe('UX-A-30 labelled amount fields (G-278)', () => {
  it('UX_A_30_schedule_amount_has_a_name', async () => {
    renderApp('/payments/schedules');
    const form = await screen.findByTestId('schedule-amount');
    expect(form.id).not.toBe('');
    expect(document.querySelector(`label[for="${form.id}"]`)).not.toBeNull();
    const send = within(document.body);
    expect(send.getByTestId('schedule-amount')).toHaveAccessibleName();
  });
});

describe('UX-A-21 a render error keeps the page (G-269)', () => {
  function Boom(): JSX.Element {
    throw new Error('boom');
  }

  it('UX_A_21_screen_error_shows_reload_and_support_and_resets_on_a_new_path', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { rerender } = render(
        <ErrorBoundary resetKey="/a" support={<a href="/support/new">support</a>}>
          <Boom />
        </ErrorBoundary>,
      );
      expect(screen.getByTestId('screen-error')).toHaveTextContent('This page could not be shown');
      expect(screen.getByTestId('screen-error-reload')).toBeInTheDocument();
      expect(screen.getByText('support')).toBeInTheDocument();
      rerender(
        <ErrorBoundary resetKey="/b">
          <p>fine</p>
        </ErrorBoundary>,
      );
      expect(screen.getByText('fine')).toBeInTheDocument();
    } finally {
      quiet.mockRestore();
    }
  });
});

/** A demo client whose reads fail or know no balance; every client the session makes for a company is the same kind. */
class Broken extends DemoOnGemApi {
  constructor(
    readonly how: { noBalance?: boolean; paymentsFail?: boolean },
    opts: DemoOptions = {},
  ) {
    super(opts);
    const accounts = this.accounts;
    if (how.noBalance)
      this.accounts = async () =>
        (await accounts()).map((a, i) => (i === 0 ? { ...a, balance: undefined } : a));
    if (how.paymentsFail)
      this.payments = () =>
        Promise.reject(new ApiError(500, 'internal', 'NullPointerException at Payments.kt:88'));
  }
  override forCompany(): DemoOnGemApi {
    return this;
  }
}

describe('UX-A-04 unknown is never zero (G-190)', () => {
  it('UX_A_04_a_balance_the_api_does_not_know_reads_not_known', async () => {
    renderApp('/', { api: new Broken({ noBalance: true }) });
    const total = await screen.findByTestId('home-total');
    expect(total).toHaveTextContent('Not known');
    expect(screen.getByTestId('home-balance')).not.toHaveTextContent('US$0.00');
  });

  it('UX_A_04_failed_payments_show_a_failure_not_zero_or_nothing_upcoming', async () => {
    renderApp('/payments', { api: new Broken({ paymentsFail: true }) });
    const hero = await screen.findByTestId('payments-on-the-way');
    await within(screen.getByTestId('payments-hero')).findByText('Not known');
    expect(hero).not.toHaveTextContent('0.00');
    expect(screen.queryByText(/NullPointerException/)).toBeNull();
  });

  it('UX_A_04_overview_upcoming_says_it_failed', async () => {
    renderApp('/', { api: new Broken({ paymentsFail: true }) });
    const recent = await screen.findByTestId('home-recent');
    await userEvent.click(within(recent).getByRole('tab', { name: /Upcoming/ }));
    expect(await within(recent).findByTestId('home-upcoming-error')).toBeInTheDocument();
    expect(within(recent).queryByText('Nothing upcoming.')).toBeNull();
  });
});

describe('UX-A-11 server prose never reaches the founder (G-197)', () => {
  it('UX_A_11_unknown_code_is_one_sentence_with_the_reference', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ code: 'weird_new_code', detail: 'SQL state 23505 on table payments' }), {
        status: 500,
        headers: { 'Content-Type': 'application/problem+json', 'X-Correlation-Id': 'c0ffee12' },
      })) as unknown as typeof fetch;
    const api = new LiveOnGemApi({
      baseUrl: '/api-dev',
      fetchImpl,
      getToken: () => Promise.resolve('t'),
      reverify: () => Promise.resolve(false),
    });
    const e = await api.accounts().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    const line = errorText(e);
    expect(line).not.toMatch(/SQL|23505/);
    expect(line).toMatch(/c0ffee12/);
    expect(errorText(new ApiError(500, null, 'Stack trace here'))).toBe('Something went wrong. Try again.');
  });
});

describe('UX-A-01 legal release gate (G-162)', () => {
  const snap = (legal: Record<string, string>, approved?: string) => ({
    locales: Object.fromEntries(
      ['en', 'ar'].map((l) => [
        l,
        {
          legal: { entries: legal },
          web_public: { meta: approved ? { 'web.disclosures': { approved } } : {} },
        },
      ]),
    ),
  });
  const all = Object.fromEntries(
    LEGAL_PAGES.flatMap((s) => [
      [`legal.${s}.title`, 'Title'],
      [`legal.${s}.body`, 'Body'],
    ]),
  );

  it('UX_A_01_gate_refuses_holding_text_missing_arabic_and_unapproved_disclosures', () => {
    expect(legalGaps(snap({}))).toContain('legal.terms.body is not published in en');
    expect(legalGaps(snap(all))).toContain('web.disclosures has no approval in ar');
    expect(legalGaps(snap(all, 'true'))).toEqual([]);
    const noArabic = snap(all, 'true');
    (noArabic.locales.ar as { legal: { entries: Record<string, string> } }).legal.entries = {};
    expect(legalGaps(noArabic)).toContain('legal.privacy.title is not published in ar');
  });

  it('UX_A_01_gate_is_strict_for_production_and_warn_elsewhere', () => {
    expect(legalGateMode({ VITE_ENVIRONMENT: 'production' })).toBe('strict');
    expect(legalGateMode({ VITE_ENVIRONMENT: 'dev' })).toBe('warn');
    expect(legalGateMode({ VITE_ENVIRONMENT: 'production', VITE_LEGAL_GATE: 'warn' })).toBe('warn');
  });
});

describe('UX-A-06 the page owns its title (G-192)', () => {
  it('UX_A_06_a_branding_write_does_not_replace_the_page_title', async () => {
    setPageTitle('Pricing | Brand');
    document.title = 'Brand';
    await new Promise((r) => setTimeout(r, 0));
    expect(document.title).toBe('Pricing | Brand');
  });
});

describe('UX-A-09 one price list (G-195)', () => {
  it('UX_A_09_public_plans_show_the_overage_fee_and_list_cards_once', async () => {
    const catalogue = new DemoOnGemApi().plans.publicCatalogue();
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          String(url).includes('/v1/public/brand/plans')
            ? new Response(JSON.stringify(catalogue), { status: 200 })
            : new Response('{}', { status: 404 }),
        ),
      ),
    );
    renderApp('/pricing', { mode: 'none' });
    const pro = await screen.findByTestId('pub-plan-pro');
    expect(pro.textContent).toMatch(/US\$0\.50/);
    expect(within(pro).getAllByText(/^Cards/)).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('UX_A_09_a_production_build_keeps_the_price_list_off_until_approved', async () => {
    vi.stubEnv('VITE_ENVIRONMENT', 'production');
    try {
      renderApp('/pricing', { mode: 'none' });
      await screen.findByTestId('public-pricing');
      expect(screen.queryByTestId('pub-plans')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('UX-A-32 the demo on sign-in is configuration (G-359)', () => {
  it('UX_A_32_sign_in_demo_off_by_configuration', () => {
    vi.stubEnv('VITE_SIGN_IN_DEMO', 'false');
    try {
      renderApp('/sign-in', { mode: 'none' });
      expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
      expect(screen.queryByTestId('explore-demo')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('UX-A-28 no internal words for a real founder (G-276)', () => {
  it('UX_A_28_live_mode_has_no_live_badge_and_cards_say_how_to_get_one', async () => {
    const api = new Broken({});
    api.cards = () => Promise.resolve({ items: [], next: null });
    renderApp('/cards', { api });
    expect(await screen.findByText(/To ask for one, send us a support request/)).toBeInTheDocument();
    expect(screen.getByTestId('cards-ask')).toHaveAttribute('href', '/support/new');
    expect(screen.queryByText(/ops/)).toBeNull();
  });
});

describe('UX-A-23 Settings in sections, devices bounded (G-271)', () => {
  const device = (id: string, over: Partial<DeviceView> = {}): DeviceView => ({
    id,
    platform: 'web',
    name: `Device ${id}`,
    model: null,
    createdAt: '2026-11-01T10:00:00Z',
    lastSeenAt: null,
    revokedAt: null,
    current: false,
    ...over,
  });

  it('UX_A_23_sections_have_their_own_addresses', async () => {
    renderApp('/settings');
    const nav = await screen.findByTestId('settings-nav');
    expect(nav).toHaveAccessibleName('Settings sections');
    expect(screen.getByTestId('settings-nav-general')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('settings-security')).toBeNull();
    await userEvent.click(screen.getByTestId('settings-nav-security'));
    expect(await screen.findByTestId('settings-security')).toBeInTheDocument();
    expect(screen.getByTestId('settings-nav-security')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByTestId('settings-language')).toBeNull();
  });

  it('UX_A_23_devices_this_one_first_then_newest_and_a_few_until_show_all', async () => {
    const list = [
      device('old', { lastSeenAt: '2026-11-02T10:00:00Z' }),
      device('out', { revokedAt: '2026-12-03T10:00:00Z' }),
      device('here', { current: true, lastSeenAt: '2026-11-01T10:00:00Z' }),
      ...[3, 4, 5, 6, 7].map((d) => device(`d${d}`, { lastSeenAt: `2026-11-2${d}T10:00:00Z` })),
    ];
    expect(orderDevices(list).map((d) => d.id)).toEqual(['here', 'd7', 'd6', 'd5', 'd4', 'd3', 'old', 'out']);
    const api = new Broken({});
    api.devices = () => Promise.resolve(list);
    renderApp('/settings/security', { api });
    const shown = await screen.findByTestId('device-list');
    expect(within(shown).getAllByRole('listitem')).toHaveLength(5);
    expect(within(shown).getAllByRole('listitem')[0]).toHaveTextContent('This device');
    const all = screen.getByTestId('device-show-all');
    expect(all).toHaveTextContent('Show all 8 devices');
    expect(all).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(all);
    expect(within(screen.getByTestId('device-list')).getAllByRole('listitem')).toHaveLength(8);
    expect(all).toHaveTextContent('Show fewer');
  });
});
