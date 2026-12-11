import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import type { Payment } from '../api/types';
import { t } from '../i18n';
import { SENT_RECHECK_MS } from '../screens/Payments';
import { chooseOption, renderApp } from './render';

// Founder walkthrough of 12 Dec 2026, defects D1, D3 and D4 on the founder web.

async function paymentAs(
  api: DemoOnGemApi,
  states: Partial<Payment>[],
): Promise<{ id: string; reads: () => number }> {
  const first = (await api.payments(null, 10)).items.find((p) => p.state !== 'PENDING_APPROVAL')!;
  let n = 0;
  api.payment = async (id: string) => {
    const s = states[Math.min(n, states.length - 1)];
    n += 1;
    return { ...first, id, failureCode: undefined, ...s } as Payment;
  };
  return { id: first.id, reads: () => n };
}

describe('Walkthrough 12 Dec D1: the confirmation after sending says what the bank did', () => {
  it('wt1212_d1_a_payment_the_bank_refused_is_never_confirmed_as_sent', async () => {
    const api = new DemoOnGemApi();
    const { id } = await paymentAs(api, [{ state: 'FAILED', failureCode: 'bank_rejected' }]);
    renderApp(`/payments/${id}?sent=1`, { api });
    const box = await screen.findByTestId('payment-sent');
    expect(box).toHaveTextContent(t('app.payments.sent.failed_title'));
    expect(box).not.toHaveTextContent(t('app.payments.sent.title'));
    expect(box).toHaveAttribute('data-state', 'failed');
  });

  it('wt1212_d1_a_payment_still_with_the_bank_says_sending_and_is_read_again_until_it_is_settled_either_way', async () => {
    const api = new DemoOnGemApi();
    const { id, reads } = await paymentAs(api, [
      { state: 'PRECHECKED' },
      { state: 'FAILED', failureCode: 'bank_rejected' },
    ]);
    renderApp(`/payments/${id}?sent=1`, { api });
    const box = await screen.findByTestId('payment-sent');
    expect(box).toHaveTextContent(t('app.payments.sent.sending_title'));
    expect(box).not.toHaveTextContent(t('app.payments.sent.title'));
    await waitFor(
      () => expect(screen.getByTestId('payment-sent')).toHaveTextContent(t('app.payments.sent.failed_title')),
      {
        timeout: SENT_RECHECK_MS * 3,
      },
    );
    expect(reads()).toBeGreaterThanOrEqual(2);
  });

  it('wt1212_d1_a_payment_the_bank_took_is_confirmed_as_sent', async () => {
    const api = new DemoOnGemApi();
    const { id } = await paymentAs(api, [{ state: 'SUBMITTED' }]);
    renderApp(`/payments/${id}?sent=1`, { api });
    const box = await screen.findByTestId('payment-sent');
    expect(box).toHaveTextContent(t('app.payments.sent.title'));
    expect(box).toHaveAttribute('data-state', 'sent');
  });
});

describe('Walkthrough 12 Dec D3: Enter in Search or ask asks the assistant', () => {
  it('wt1212_d3_the_top_bar_search_opened_before_the_person_is_known_opens_the_command_search_never_the_screen_only_jump', async () => {
    const api = new DemoOnGemApi();
    const me = api.me;
    let release: () => void = () => undefined;
    const known = new Promise<void>((r) => (release = r));
    api.me = async () => {
      await known;
      return me();
    };
    renderApp('/', { api });
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(t('app.search.open'), 'i') }));
    expect(screen.queryByText(/Jump to a screen/i)).toBeNull();
    release();
    expect(await screen.findByTestId('command-search')).toBeInTheDocument();
    expect(screen.queryByText(/Jump to a screen/i)).toBeNull();
  });

  it('wt1212_d3_enter_on_a_question_with_no_matching_screen_asks_the_assistant', async () => {
    renderApp('/');
    await screen.findByTestId('shell');
    await userEvent.click(await screen.findByRole('button', { name: new RegExp(t('app.search.open'), 'i') }));
    const input = await screen.findByTestId('command-search-input');
    await userEvent.type(input, 'What is my balance?');
    await waitFor(() => expect(screen.getByTestId('search-option-ask')).toBeInTheDocument());
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByTestId('command-search')).toBeNull());
    const panel = await screen.findByTestId('assistant-panel');
    expect(within(panel).getAllByText('What is my balance?').length).toBeGreaterThan(0);
  });
});

describe('Walkthrough 12 Dec D4: a direct link to a payments page opens it', () => {
  it.each([
    ['/payments/send', 'payments-panel-send'],
    ['/payments/scheduled', 'payments-panel-scheduled'],
    ['/payments/add-money', 'payments-panel-add_money'],
  ])('wt1212_d4_%s_opens_its_page_without_reading_a_payment', async (path, testId) => {
    const api = new DemoOnGemApi();
    const read: string[] = [];
    const payment = api.payment;
    api.payment = (id: string) => {
      read.push(id);
      return payment(id);
    };
    renderApp(path, { api });
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    expect(read).toEqual([]);
  });

  it('wt1212_d4_an_unknown_payments_path_goes_to_the_payments_hub_without_reading_a_payment', async () => {
    const api = new DemoOnGemApi();
    const read: string[] = [];
    api.payment = async (id: string) => {
      read.push(id);
      throw new Error('not read');
    };
    renderApp('/payments/whatever', { api });
    expect(await screen.findByTestId('payments-hub')).toBeInTheDocument();
    expect(read).toEqual([]);
  });
});

describe('Walkthrough 12 Dec D2: cards on the US founder web', () => {
  it('wt1212_d2_a_founder_with_card_issue_issues_a_virtual_card_after_the_second_factor', async () => {
    const asked: string[] = [];
    const api = new DemoOnGemApi({ stepUp: (purpose) => (asked.push(purpose), Promise.resolve(true)) });
    const before = (await api.cards()).items.length;
    renderApp('/cards', { api });
    await userEvent.click(await screen.findByTestId('card-issue'));
    const accounts = await api.accounts();
    await chooseOption(await screen.findByTestId('card-issue-account'), accounts[0]!.id);
    await waitFor(() => expect(screen.getByTestId('card-issue-confirm')).toBeEnabled());
    await userEvent.click(screen.getByTestId('card-issue-confirm'));
    await waitFor(() => expect(api.calls).toContain('issueCard'));
    expect(asked).toContain('card');
    expect((await api.cards()).items.length).toBe(before + 1);
  });

  it('wt1212_d2_the_card_detail_shows_the_limits_panel_saying_the_bank_shows_none', async () => {
    renderApp('/cards');
    expect(await screen.findByTestId('card-limits-unavailable')).toHaveTextContent(
      t('app.cards.limits_unavailable'),
    );
  });
});

describe('Walkthrough 12 Dec D7: the application status chip in the hero keeps its own colours', () => {
  it('wt1212_d7_the_hero_white_bold_text_never_reaches_a_status_chip', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(__dirname, '../screens/onboarding.css'), 'utf8');
    // `.fw-ob-stat b` painted the chip's bold label white on the light pending chip (about 1.3 to 1, under AA's 4.5 to 1).
    expect(css).not.toMatch(/\.fw-ob-stat\s+b\s*[{,]/);
    expect(css).toMatch(/\.fw-ob-stat\s*>\s*b\s*\{/);
  });
});

describe('Walkthrough 12 Dec D1: a payee account the bank made inactive', () => {
  it('wt1212_d1_recipient_account_inactive_says_why_and_offers_to_edit_the_recipient', async () => {
    const api = new DemoOnGemApi();
    const { id } = await paymentAs(api, [
      {
        state: 'FAILED',
        failureCode: 'recipient_account_inactive',
        recipientId: (await api.recipients())[0]!.id,
      },
    ]);
    renderApp(`/payments/${id}`, { api });
    const notice = await screen.findByTestId('payment-failure');
    expect(notice).toHaveTextContent(t('app.payments.failure.recipient_account_inactive'));
    expect(within(notice).getByTestId('payment-failure-edit-recipient')).toBeInTheDocument();
  });
});
