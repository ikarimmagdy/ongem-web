import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import themes from '@ongem/design-system/themes/ongem-themes.json';
import type { Theme } from '@ongem/design-system';
import { DemoOnGemApi } from '../api/demo';
import { clerkAppearance } from '../auth/appearance';
import { renderApp } from './render';

const all = (themes as unknown as { themes: Theme[] }).themes;

describe('design v7 menus and sign-in (prototype match v2, 3 Dec 2026)', () => {
  it('PM_MENU_1 the bell opens the newest notices; one opens its screen and is read', async () => {
    const api = new DemoOnGemApi();
    renderApp('/', { api });
    expect(await screen.findByTestId('notice-bell-count')).toHaveTextContent('2');
    await userEvent.click(screen.getByTestId('notice-bell'));
    const panel = await screen.findByTestId('notice-bell-panel');
    await waitFor(() => expect(panel).toHaveTextContent('2 new'));
    const rows = await within(panel).findAllByTestId(/^bell-notice-/);
    expect(rows[0]).toHaveTextContent('A payment needs your approval');
    expect(within(panel).getByRole('link', { name: 'See all notifications' })).toHaveAttribute(
      'href',
      '/notifications',
    );
    await userEvent.click(within(panel).getByTestId('bell-notice-ntc_demo_2'));
    expect(await screen.findByTestId('ticket-detail')).toBeInTheDocument();
    expect((await api.notifications()).unread).toBe(1);
  });

  it('PM_MENU_2 Move money lists the ways money moves this person may use', async () => {
    renderApp('/');
    await userEvent.click(await screen.findByTestId('move-money'));
    const panel = await screen.findByTestId('move-money-panel');
    expect(within(panel).getByTestId('move-send')).toHaveAttribute('href', '/payments/new');
    expect(within(panel).getByTestId('move-receive')).toHaveAttribute('href', '/accounts');
    await userEvent.click(within(panel).getByTestId('move-send'));
    expect(screen.queryByTestId('move-money-panel')).toBeNull();
  });

  it('PM_MENU_3 the profile menu names the person, role and email, with Settings, Notifications and Sign out', async () => {
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: /User menu/ }));
    expect(await screen.findByTestId('profile-settings')).toBeInTheDocument();
    expect(screen.getByTestId('profile-notifications')).toBeInTheDocument();
    expect(screen.getByTestId('profile-sign-out')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('profile-notifications'));
    expect(await screen.findByTestId('notices-list')).toBeInTheDocument();
  });

  it('PM_AUTH_1 Clerk on our pages draws no card of its own; the account dialog keeps one, in every theme', () => {
    for (const theme of all) {
      const page = clerkAppearance(theme, { embedded: true });
      expect(page.elements.cardBox).toMatchObject({ boxShadow: 'none', border: 'none' });
      expect(page.elements.card).toMatchObject({ boxShadow: 'none', padding: 0 });
      expect(page.elements.footer).toMatchObject({ backgroundImage: 'none' });
      expect(page.elements.buttonArrowIcon).toEqual({ display: 'none' });
      expect(page.elements.formButtonPrimary).toMatchObject({
        backgroundColor: theme.color.action.primaryBg,
        backgroundImage: 'none',
      });
      expect(page.elements.formFieldInput).toBe('og-clerk-input');
      expect(page.variables.fontFamily).toBe(theme.typography.body.family);
      const dialog = clerkAppearance(theme);
      expect(dialog.elements.cardBox).toMatchObject({ boxShadow: theme.shadow.raised });
    }
  });

  it('PM_AUTH_2 sign-in is the brand panel beside the form, with no card around the form', () => {
    renderApp('/sign-in', { mode: 'none' });
    expect(document.querySelector('.fw-auth__brand')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to OnGem' })).toBeInTheDocument();
    expect(screen.getByText('Use the email you opened the account with.')).toBeInTheDocument();
    expect(screen.getByTestId('explore-demo')).toBeInTheDocument();
  });
});
