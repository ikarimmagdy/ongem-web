import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { demoMe } from '../api/demoData';
import { chooseOption, renderApp } from './render';

/** Money flows in the OnGem Web App Prototype's layout (WS specs/OG-035-app-structure-home prototype match v2). */

const steps = () =>
  within(screen.getByTestId('payment-steps'))
    .getAllByRole('listitem')
    .map((li) =>
      li.getAttribute('aria-current') === 'step'
        ? 'current'
        : li.className.includes('--done')
          ? 'done'
          : 'next',
    );

describe('prototype send flow', () => {
  it('PM_send_1 the step track follows what is filled in: recipient, amount, delivery, then the review', async () => {
    renderApp('/payments/new');
    await screen.findByTestId('payment-form');
    expect(screen.getByTestId('payment-steps')).toHaveAccessibleName('Steps of the payment');
    expect(steps()).toEqual(['current', 'next', 'next', 'next']);
    expect(screen.getByRole('heading', { name: 'Who are you paying?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How much?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How it arrives' })).toBeInTheDocument();
    expect(screen.getByTestId('payment-route')).toHaveTextContent('Standard ACH, 1 to 2 business days');

    await chooseOption(screen.getByTestId('payment-recipient'), 'rcp_demo_acme');
    expect(screen.getByTestId('payment-payee')).toHaveTextContent('Acme Supplies LLC');
    expect(steps()).toEqual(['done', 'current', 'next', 'next']);

    await userEvent.type(screen.getByTestId('payment-amount'), '1250');
    await userEvent.type(screen.getByTestId('payment-reference'), 'Invoice 2291');
    expect(steps()).toEqual(['done', 'done', 'current', 'next']);
    expect(screen.getByTestId('payment-summary')).toHaveTextContent('US$1,250.00');

    await userEvent.click(screen.getByTestId('payment-review-button'));
    const review = await screen.findByTestId('payment-review');
    expect(steps()).toEqual(['done', 'done', 'done', 'current']);
    expect(review).toHaveTextContent('Invoice 2291');
    expect(screen.getByTestId('payment-send')).toHaveTextContent('Send US$1,250.00');
    await userEvent.click(within(review).getByRole('button', { name: 'Change' }));
    expect(await screen.findByTestId('payment-form')).toBeInTheDocument();
  });
});

describe('prototype convert', () => {
  it('PM_convert_1 sell and receive legs around a swap that trades the two accounts', async () => {
    const api = new DemoOnGemApi({
      stepUp: () => Promise.resolve(true),
      me: demoMe,
    });
    const eur = await api.openCurrencyAccount({ currency: 'EUR' });
    renderApp(`/payments/convert?from=acc_demo_ops&to=${eur.id}`, { api });
    const swap = await screen.findByTestId('convert-swap');
    expect(swap).toHaveAccessibleName('Swap the two accounts');
    expect(screen.getByTestId('convert-from')).toHaveTextContent('(USD)');
    expect(screen.getByTestId('convert-to')).toHaveTextContent('(EUR)');
    await userEvent.click(swap);
    expect(screen.getByTestId('convert-from')).toHaveTextContent('(EUR)');
    expect(screen.getByTestId('convert-to')).toHaveTextContent('(USD)');
  });

  it('PM_convert_2 one currency only: the panel says why there is nothing to convert', async () => {
    renderApp('/payments/convert');
    expect(await screen.findByTestId('convert-none')).toHaveTextContent(
      'You need accounts in two currencies to convert.',
    );
  });
});
