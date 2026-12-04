import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PAYMENTS_PAGE } from '../screens/Payments';
import type { AuthSession } from '../auth';
import { NO_AUTH } from '../auth';
import { t } from '../i18n';
import { privacyLine, privacyLineOff, recordingSettings } from '../recording/privacy';
import { asPhone, renderApp } from './render';
import { clearPendingConsent, savePendingConsent } from '../screens/SignUpConsent';

/** UI and UX review of 2026-11-07 (ongem-engineering specs OG-030 and OG-032, outputs/review/ui-ux.md). */
describe('UX review 2026-11-07', () => {
  const clerk = (): AuthSession => ({
    ...NO_AUTH,
    available: true,
    loaded: true,
    SignIn: () => <p>sign-in form</p>,
    SignUp: () => <p>sign-up form</p>,
  });

  it('UX_04 sign-in sits in the site frame: header, footer and one form, no card around the form', () => {
    renderApp('/sign-in', { mode: 'none', auth: clerk() });
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to OnGem' })).toBeInTheDocument();
    expect(screen.getByTestId('pub-get-started')).toBeInTheDocument();
    expect(screen.getByTestId('pub-disclosures')).toBeInTheDocument();
    expect(screen.getByTestId('auth-sign-in')).toHaveTextContent('sign-in form');
    expect(document.querySelector('.fw-signin__panel')).toBeNull();
  });

  it('UX_06 Get started shows the sign-up form, not the sign-in form', () => {
    // UX-A-03: once the terms and privacy notice are accepted (here, earlier in this tab).
    savePendingConsent({ termsVersion: 't', privacyVersion: 'p', sessionRecording: false });
    renderApp('/sign-in?mode=sign-up', { mode: 'none', auth: clerk() });
    expect(screen.getByRole('heading', { level: 1, name: 'Create your OnGem account' })).toBeInTheDocument();
    expect(screen.getByTestId('auth-sign-up')).toHaveTextContent('sign-up form');
    clearPendingConsent();
    expect(screen.queryByText('sign-in form')).not.toBeInTheDocument();
  });

  it('UX_05 the privacy line matches the recording switch: while it is off, no screen says it records', async () => {
    expect(recordingSettings().enabled).toBe(false);
    expect(privacyLine()).toBe(privacyLineOff());
    const { unmount } = renderApp('/sign-in', { mode: 'none' });
    expect(screen.getByTestId('privacy-line')).toHaveTextContent('OnGem does not record your screen.');
    expect(screen.getByTestId('privacy-line')).not.toHaveTextContent(/record the screens/i);
    unmount();
    renderApp('/settings');
    expect(await screen.findByTestId('privacy-line')).not.toHaveTextContent(/record the screens/i);
  });

  it('UX_07 the product page lede does not repeat its title', () => {
    renderApp('/product', { mode: 'none' });
    const head = screen.getByRole('heading', {
      level: 1,
      name: t('web.labels.product_title'),
    }).parentElement!;
    const lede = head.querySelector('.pub-lede')!;
    expect(lede.textContent).not.toMatch(new RegExp(`^${t('web.labels.product_title')}`));
  });

  it('UX_08 product screens come as a desktop screen and a phone screen, one shown per width', () => {
    // OG-034: the screens are on the capability pages and the home page now.
    renderApp('/', { mode: 'none' });
    renderApp('/product/accounts', { mode: 'none' });
    renderApp('/product/cards', { mode: 'none' });
    for (const name of ['payments', 'schedules', 'cards', 'notifications', 'support']) {
      const narrow = document.querySelector(`[data-testid="shot-narrow-${name}"]`);
      if (!narrow) continue;
      expect(document.querySelector(`[data-testid="shot-wide-${name}"]`)).not.toBeNull();
      expect(
        within(narrow as HTMLElement)
          .getByRole('img')
          .getAttribute('width'),
      ).toBe('390');
    }
    expect(document.querySelectorAll('[data-testid^="shot-narrow-"]').length).toBeGreaterThan(2);
  });

  it('UX_10 Recipients sits with the other payments sections (now a tab, OG-035 R6)', async () => {
    renderApp('/payments');
    const link = await screen.findByTestId('payments-tab-recipients');
    expect(link).toHaveClass('fw-tabs__tab');
    expect(link.closest('nav')).toBe(screen.getByTestId('payments-tabs'));
  });

  it('UX_11 an owner and the identity form stack instead of sharing a narrow row', async () => {
    renderApp('/onboarding');
    const rows = await screen.findAllByTestId(/^owner-row-/);
    // Prototype match 2026-12-03: each owner is its own card, the identity form below the name (a column).
    for (const r of rows) expect(r).toHaveClass('fw-ob-owner');
  });

  it('UX_12 the top bar on a narrow screen starts with the company switcher (OG-035 R1 replaces the logo there)', async () => {
    const undo = asPhone();
    try {
      renderApp('/');
      await screen.findByTestId('home-total');
      expect(document.querySelector('.og-topbar [data-testid="top-company"]')).toHaveTextContent(
        'Northwind Labs LLC',
      );
    } finally {
      undo();
    }
  });
  it('UX_16 payments come in pages of ten with Newer and Older, not one long list', async () => {
    renderApp('/payments');
    const list = await screen.findByTestId('payments-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(PAYMENTS_PAGE);
    expect(screen.getByTestId('payments-newer')).toBeDisabled();
    await userEvent.click(screen.getByTestId('payments-older'));
    expect(await screen.findByText('Page 2')).toBeInTheDocument();
    expect(screen.getByTestId('payments-newer')).toBeEnabled();
    await userEvent.click(screen.getByTestId('payments-newer'));
    expect(await screen.findByText('Page 1')).toBeInTheDocument();
  });

  it('UX_17 a list screen explains its detail column before anything is picked, and Home uses both columns', async () => {
    // Design v7: Payments opens a side sheet, Accounts and Cards their first item, Support the help centre.
    // Prototype v2 (OG-035, 3 Dec 2026): Accounts and Cards show the first account or card at once, at every width.
    for (const [path, detail] of [
      ['/accounts', 'account-detail'],
      ['/cards', 'card-detail'],
    ] as const) {
      const { unmount } = renderApp(path);
      expect(await screen.findByTestId(detail)).toBeInTheDocument();
      expect(screen.queryByTestId('split-hint')).toBeNull();
      unmount();
    }
    // Prototype match 2026-12-03: Support opens on the help centre (questions, conversations), not an empty detail.
    const help = renderApp('/support');
    expect(await screen.findByTestId('help-questions')).toBeInTheDocument();
    expect(await screen.findByTestId('tickets-list')).toBeInTheDocument();
    help.unmount();
    renderApp('/');
    const grid = await screen.findByTestId('home-grid');
    expect(within(grid).getByTestId('home-recent')).toBeInTheDocument();
    expect(await within(grid).findByTestId('home-needs')).toBeInTheDocument();
  });
});
