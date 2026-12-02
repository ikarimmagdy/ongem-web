import { screen, within } from '@testing-library/react';
import { renderApp } from './render';

/** Prototype match v2 (OG-035, 3 Dec 2026): Cards, Team, Settings and Accounts take the prototype's layout. */
describe('prototype v2: cards, team, settings, accounts', () => {
  it('PM2_cards the hero counts the cards by state and the chosen card opens under the row of faces', async () => {
    renderApp('/cards');
    const hero = await screen.findByTestId('cards-hero');
    expect(within(hero).getByTestId('cards-count')).toHaveTextContent('2');
    expect(hero).toHaveTextContent('Active');
    expect(hero).toHaveTextContent('Frozen');
    expect(hero).toHaveTextContent('Not activated');
    expect(screen.getByTestId('cards-list')).toHaveAccessibleName('Choose a card');
    expect(screen.getByTestId('card-crd_demo_dana')).toHaveAttribute('aria-current', 'true');
    const detail = await screen.findByTestId('card-detail');
    expect(detail).toHaveTextContent('Ending 5521');
    expect(await screen.findByText('Operating •• 4821')).toBeInTheDocument();
    expect(screen.getByText('One card per vendor')).toBeInTheDocument();
  });

  it('PM2_team the hero counts the people, each has a card with a role, and the roles are listed', async () => {
    renderApp('/team');
    const hero = await screen.findByTestId('team-hero');
    expect(within(hero).getByTestId('team-count')).toHaveTextContent('1');
    expect(screen.getByTestId('team-you')).toHaveTextContent('Owner');
    expect(screen.getByTestId('team-you')).toHaveTextContent('Active');
    const roles = screen.getByTestId('team-roles');
    for (const r of ['Owner', 'Admin', 'Approver', 'Member', 'Viewer']) expect(roles).toHaveTextContent(r);
    expect(roles).toHaveTextContent('View only');
    expect(screen.getByRole('button', { name: /Invite a teammate/ })).toBeInTheDocument();
  });

  it('PM2_settings the security hero shows the steps done as a ring, with two-step and the devices', async () => {
    renderApp('/settings');
    const hero = await screen.findByTestId('settings-hero');
    expect(await within(hero).findByTestId('settings-steps')).toHaveTextContent('2 of 2');
    expect(hero).toHaveTextContent('Your account is protected.');
    expect(await within(hero).findByText('Two-step on')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Help' })).toHaveAttribute('href', '/support');
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/documents');
  });

  it('PM2_accounts the chosen account is the hero with its available balance; the others are tiles', async () => {
    renderApp('/accounts');
    const hero = await screen.findByTestId('account-hero');
    expect(hero).toHaveTextContent('Operating');
    expect(hero).toHaveTextContent('US$126,100.16');
    expect(hero).toHaveTextContent('Posted');
    expect(screen.getByTestId('account-acc_demo_ops')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('accounts-list')).toHaveAccessibleName('Choose an account');
  });
});
