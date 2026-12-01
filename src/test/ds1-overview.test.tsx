import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import type { ReceivingDetails } from '../api/types';
import { renderApp } from './render';

/** The overview on design system 1.0.0 (founder overview design, 1 Dec 2026): real figures, hidden on request. */
describe('overview on design system 1.0.0', () => {
  it('DS1_HOME_1 the total, available and on hold come from the accounts, and the eye hides every amount', async () => {
    renderApp('/');
    const balance = await screen.findByTestId('home-balance');
    const total = await within(balance).findByTestId('home-total');
    expect(total).toHaveTextContent('US$161,900.16');
    expect(balance).toHaveTextContent('US$159,550.16');
    expect(balance).toHaveTextContent('US$2,350.00');
    await userEvent.click(within(total).getByRole('button', { name: 'Hide amount' }));
    expect(total).not.toHaveTextContent('US$161,900.16');
    expect(balance).not.toHaveTextContent('US$159,550.16');
    expect(screen.getByTestId('home-breakdown')).not.toHaveTextContent('US$126,100.16');
    expect(screen.getByTestId('home-recent')).not.toHaveTextContent('US$4,200.00');
    expect(within(total).getByRole('button', { name: 'Show amount' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('DS1_HOME_2 routing and account number are read only when asked, then copied without the word Copy', async () => {
    const api = new DemoOnGemApi();
    const accounts = api.accounts.bind(api);
    api.accounts = async () =>
      (await accounts()).map((a, i) =>
        i === 0 ? { ...a, receiving: { scheme: 'US_ABA', last4: a.last4 } } : a,
      );
    api.receivingDetails = async (id: string): Promise<ReceivingDetails> => ({
      accountId: id,
      currency: 'USD',
      scheme: 'US_ABA',
      routingNumber: '990000418',
      accountNumber: '300011224821',
    });
    const read = vi.spyOn(api, 'receivingDetails');
    renderApp('/', { api });
    const show = await screen.findByTestId('home-receiving-show');
    expect(read).not.toHaveBeenCalled();
    await userEvent.click(show);
    const routing = await screen.findByTestId('home-receiving-routing');
    expect(routing).toHaveTextContent('990 000 418');
    expect(routing).not.toHaveTextContent('Copy');
    expect(within(routing).getByRole('button', { name: /Copy/ })).toBeInTheDocument();
    expect(screen.getByTestId('home-receiving-account')).not.toHaveTextContent('300011224821');
  });

  it('DS1_HOME_3 cards show the face and virtual cards by state; the team lists invited people', async () => {
    renderApp('/');
    const cards = await screen.findByTestId('home-cards');
    await waitFor(() => expect(cards).toHaveTextContent('1 active, 1 frozen'));
    expect(within(cards).getByTestId('card-face')).toHaveTextContent('Northwind Labs LLC');
    const team = await screen.findByTestId('home-team');
    await waitFor(() => expect(team).toHaveTextContent('Dana Rivera'));
    expect(team).toHaveTextContent('You');
  });

  it('DS1_HOME_4 the chart and cash flow are drawn from posted transactions with their range choice', async () => {
    renderApp('/');
    const chart = await screen.findByTestId('home-chart');
    expect(within(chart).getByRole('radio', { name: '30 days' })).toHaveAttribute('aria-checked', 'true');
    await waitFor(() =>
      expect(within(chart).getByRole('img', { name: /Total USD balance/ })).toBeInTheDocument(),
    );
    const flow = await screen.findByTestId('home-cash-flow');
    await waitFor(() =>
      expect(within(flow).getByTestId('home-net')).toHaveTextContent(/^Net cash flow\+?US\$/),
    );
  });
});
