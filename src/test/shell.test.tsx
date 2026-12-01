import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { recordingSettings } from '../recording/Recorder';
import { renderApp, navLink } from './render';

describe('shell and sign-in (OG-030 R1)', () => {
  it('sign_in_not_configured_and_demo_AC_R1_1', async () => {
    renderApp('/sign-in', { mode: 'none' });
    expect(screen.getByText(/Sign-in opens soon/)).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('explore-demo'));
    expect(await screen.findByTestId('home-total')).toBeInTheDocument();
    expect(screen.getByTestId('env-badge')).toHaveTextContent('Demo');
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    // Design system 1.0.0: the side menu is a tree of links; Support is the help card at its foot.
    for (const label of [
      'Overview',
      'Accounts',
      /^Payments/,
      'Cards',
      'Team',
      'Statements',
      'Recipients',
      'Settings',
    ]) {
      expect(within(nav).getByRole('treeitem', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByTestId('side-help')).toHaveTextContent('Need help?');
  });

  it('OG-073 screen recording is off until ongem-core says on: no session starts and no event is sent', async () => {
    expect(recordingSettings().enabled).toBe(false);
    const api = new DemoOnGemApi();
    renderApp('/', { api });
    await screen.findByTestId('home-total');
    await userEvent.click(navLink('accounts')!);
    await screen.findByTestId('accounts-list');
    await userEvent.click(navLink('settings')!);
    await screen.findByTestId('sign-out');
    expect(screen.queryByTestId('recording-session')).not.toBeInTheDocument();
    expect(api.calls).not.toContain('startRecording');
    expect(api.calls).not.toContain('recordEvents');
    expect(api.recorded).toEqual([]);
  });

  it('leaving demo returns to sign-in', async () => {
    renderApp('/settings');
    await userEvent.click(await screen.findByTestId('sign-out'));
    expect(await screen.findByTestId('explore-demo')).toBeInTheDocument();
  });
});

describe('home (G-157)', () => {
  it('greets the founder by name and shows the company name and the bank identity state G_157', async () => {
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: /^Good (morning|afternoon|evening), Dana$/ }),
    ).toBeInTheDocument();
    // OG-035 R1: the company name is the switcher's; the identity state moved to Settings.
    const company = await screen.findByTestId('side-company');
    expect(company).toHaveTextContent('Northwind Labs LLC');
    expect(company).not.toHaveTextContent(/cmp_/);
    await userEvent.click(navLink('settings')!);
    expect(await screen.findByTestId('home-verification')).toHaveTextContent('Accepted');
  });
});
