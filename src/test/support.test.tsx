import { vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { chooseOption, renderApp } from './render';

describe('support (OG-030 R7)', () => {
  it('open_reply_attach_AC_R7_1', async () => {
    renderApp('/support');
    await userEvent.click(await screen.findByTestId('ticket-new'));
    await userEvent.type(await screen.findByTestId('ticket-subject'), 'ACH not received');
    await userEvent.type(screen.getByTestId('ticket-body'), 'Acme says the payment has not arrived.');
    await userEvent.click(screen.getByTestId('ticket-send'));
    const thread = await screen.findByTestId('ticket-thread');
    expect(within(thread).getByText('Acme says the payment has not arrived.')).toBeInTheDocument();
    await userEvent.type(screen.getByTestId('ticket-reply'), 'It was invoice 1042.');
    await userEvent.click(screen.getByTestId('ticket-reply-send'));
    expect(
      await within(await screen.findByTestId('ticket-thread')).findByText('It was invoice 1042.'),
    ).toBeInTheDocument();
    await userEvent.upload(
      screen.getByTestId('ticket-file'),
      new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByTestId('ticket-attachment')).toHaveTextContent('invoice.pdf');
  });
});

describe('founder ticket triage (OG-114)', () => {
  it('AC_R1_2 a drafted ticket keeps its journey and payment, and the founder can remove the reference', async () => {
    const api = new DemoOnGemApi();
    const open = vi.spyOn(api, 'openTicket');
    renderApp(
      '/support/new?subject=Payment%20failed&category=PAYMENT&journey=founder-payments-out&body=It%20failed&payment=pay_123&account=acc_9',
      { api },
    );
    expect(await screen.findByTestId('ticket-subject')).toHaveValue('Payment failed');
    expect(await screen.findByTestId('ticket-journey')).toHaveTextContent('Sending a payment');
    const refs = screen.getByTestId('ticket-refs');
    expect(refs).toHaveTextContent('About payment pay_123');
    const [, removeAccount] = within(refs).getAllByRole('button', { name: 'Remove' });
    await userEvent.click(removeAccount!);
    await userEvent.click(screen.getByTestId('ticket-send'));
    await screen.findByTestId('ticket-thread');
    expect(open).toHaveBeenCalledWith({
      subject: 'Payment failed',
      category: 'PAYMENT',
      body: 'It failed',
      journey: 'founder-payments-out',
      paymentId: 'pay_123',
      source: 'FORM',
    });
  });

  it('AC_R2_3 the founder picks a journey, and a reference that is not an id is ignored', async () => {
    const api = new DemoOnGemApi();
    const open = vi.spyOn(api, 'openTicket');
    renderApp('/support/new?payment=pay%3B%20drop', { api });
    await userEvent.type(await screen.findByTestId('ticket-subject'), 'Card declined');
    await userEvent.type(screen.getByTestId('ticket-body'), 'At the shop.');
    await chooseOption(await screen.findByTestId('ticket-journey'), 'founder-cards');
    expect(screen.queryByTestId('ticket-refs')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('ticket-send'));
    await screen.findByTestId('ticket-thread');
    const sent = open.mock.calls[0]?.[0];
    expect(sent).toMatchObject({ journey: 'founder-cards', source: 'FORM' });
    expect(sent).not.toHaveProperty('paymentId');
  });
});
