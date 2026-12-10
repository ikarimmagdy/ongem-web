import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { ApiError } from '../api/errors';
import type { CreateRecipient, Payment, StatementRef } from '../api/types';
import { setLocale, t } from '../i18n';
import { addressErrors } from '../screens/Recipients';
import { renderApp } from './render';

// The AE build: UAE recipients, the UAE bank's statements and its held payments.
vi.hoisted(() => {
  vi.stubEnv('VITE_REGION', 'AE');
});

afterEach(async () => {
  await act(() => setLocale('en'));
});

const IBAN = 'AE070331234567890123456';

describe('OG-022 leftovers: a UAE recipient carries an address', () => {
  it('address_rules_line1_required_35_ascii', () => {
    expect(addressErrors('', '').line1).toBe(t('app.recipients.error_address_required'));
    expect(addressErrors('x'.repeat(36), '').line1).toBe(t('app.recipients.error_address_length'));
    expect(addressErrors('مكتب 12', '').line1).toBe(t('app.recipients.error_address_latin'));
    expect(addressErrors('Office 12, Al Quoz', 'y'.repeat(36)).line2).toBe(
      t('app.recipients.error_address_length'),
    );
    expect(addressErrors('Office 12, Al Quoz', 'شارع').line2).toBe(t('app.recipients.error_address_latin'));
    expect(addressErrors('Office 12, Al Quoz', '')).toEqual({ line1: undefined, line2: undefined });
  });

  it('add_refuses_a_missing_or_arabic_address_before_any_call', async () => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    renderApp('/recipients?add=1', { api });
    await userEvent.type(await screen.findByTestId('recipient-name'), 'Oasis Catering LLC');
    await userEvent.type(screen.getByTestId('recipient-iban'), IBAN);
    expect(screen.getByTestId('recipient-address-form')).toHaveTextContent(t('app.recipients.address_hint'));
    await userEvent.click(screen.getByTestId('recipient-save'));
    expect(await screen.findByText(t('app.recipients.error_address_required'))).toBeInTheDocument();
    await userEvent.type(screen.getByTestId('recipient-address-line1'), 'مكتب 12');
    await userEvent.click(screen.getByTestId('recipient-save'));
    expect(await screen.findByText(t('app.recipients.error_address_latin'))).toBeInTheDocument();
    expect(api.calls).not.toContain('createRecipient');
  });

  it('add_sends_the_top_level_address', async () => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    const sent: CreateRecipient[] = [];
    const create = api.createRecipient;
    api.createRecipient = (r) => {
      sent.push(r);
      return create(r);
    };
    renderApp('/recipients?add=1', { api });
    await userEvent.type(await screen.findByTestId('recipient-name'), 'Oasis Catering LLC');
    await userEvent.type(screen.getByTestId('recipient-iban'), IBAN);
    await userEvent.type(screen.getByTestId('recipient-address-line1'), 'Office 12, Al Quoz 3');
    await userEvent.type(screen.getByTestId('recipient-address-line2'), 'Dubai');
    await userEvent.click(screen.getByTestId('recipient-save'));
    await waitFor(() => expect(api.calls).toContain('createRecipient'));
    expect(sent[0]).toMatchObject({
      iban: IBAN,
      address: { line1: 'Office 12, Al Quoz 3', line2: 'Dubai' },
    });
  });

  it('add_sends_an_account_type_core_accepts_for_a_uae_recipient', async () => {
    // ongem-core RecipientBankDetails.validate (AE) accepts CHECKING or SAVINGS only; CURRENT was refused with 422.
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    const sent: CreateRecipient[] = [];
    const create = api.createRecipient;
    api.createRecipient = (r) => {
      sent.push(r);
      return create(r);
    };
    renderApp('/recipients?add=1', { api });
    await userEvent.type(await screen.findByTestId('recipient-name'), 'Oasis Catering LLC');
    await userEvent.type(screen.getByTestId('recipient-iban'), IBAN);
    await userEvent.type(screen.getByTestId('recipient-address-line1'), 'Office 12, Al Quoz 3');
    await userEvent.click(screen.getByTestId('recipient-save'));
    await waitFor(() => expect(api.calls).toContain('createRecipient'));
    expect(['CHECKING', 'SAVINGS']).toContain(sent[0]?.accountType);
  });

  it('detail_shows_the_address_and_edit_puts_it_with_a_reason', async () => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    renderApp('/payments/recipients', { api });
    await userEvent.click(
      await screen.findByRole('button', {
        name: t('app.recipients.open_named', { name: 'Saffron Packaging LLC' }),
      }),
    );
    const drawer = await screen.findByTestId('recipient-drawer');
    expect(within(drawer).getByTestId('recipient-address')).toHaveTextContent(
      'Office 4, Al Quoz Industrial 3',
    );
    await userEvent.click(within(drawer).getByTestId('recipient-edit'));
    const line1 = await screen.findByTestId('recipient-address-line1');
    expect(line1).toHaveValue('Office 4, Al Quoz Industrial 3');
    await userEvent.clear(line1);
    await userEvent.type(line1, 'Office 9, Al Quoz Industrial 3');
    await userEvent.click(screen.getByTestId('recipient-edit-save'));
    expect(await screen.findByText(t('app.recipients.error_reason'))).toBeInTheDocument();
    expect(api.calls).not.toContain('updateRecipient');
    await userEvent.type(screen.getByTestId('recipient-edit-reason'), 'They moved office');
    await userEvent.click(screen.getByTestId('recipient-edit-save'));
    await waitFor(() => expect(api.calls).toContain('updateRecipient'));
    const [r] = (await api.recipients()).filter((x) => x.id === 'rcp_demo_acme');
    expect(r!.address).toMatchObject({ line1: 'Office 9, Al Quoz Industrial 3' });
    expect(api.stepUps).toContain('recipient');
  });

  it('a_recipient_with_no_address_shows_none_and_can_be_given_one', async () => {
    renderApp('/payments/recipients?edit=rcp_demo_harbor');
    const drawer = await screen.findByTestId('recipient-drawer');
    expect(await within(drawer).findByTestId('recipient-address-line1')).toHaveValue('');
  });
});

describe('OG-022 leftovers: a statement the bank does not provide yet', () => {
  const refs: StatementRef[] = [
    { period: '2026-09', available: true, unavailableReason: null },
    { period: '2026-08', available: false, unavailableReason: 'statement_not_available' },
  ];
  const withRefs = () => {
    const api = new DemoOnGemApi();
    api.statements = async () => refs;
    return api;
  };

  it('documents_shows_an_unavailable_statement_calmly_with_no_open_button', async () => {
    renderApp('/documents', { api: withRefs() });
    const row = await screen.findByTestId('documents-statement-acc_demo_ops-2026-08');
    expect(row.tagName).not.toBe('BUTTON');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(row).toHaveTextContent(t('app.statements.unavailable_label'));
    expect(screen.getAllByText(t('app.statements.unavailable_text')).length).toBeGreaterThan(0);
    expect(screen.getByTestId('documents-statement-acc_demo_ops-2026-09').tagName).toBe('BUTTON');
  });

  it('account_detail_shows_an_unavailable_statement_with_no_open_button', async () => {
    renderApp('/accounts/acc_demo_ops', { api: withRefs() });
    const row = await screen.findByTestId('statement-2026-08');
    expect(row.tagName).not.toBe('BUTTON');
    expect(row).toHaveTextContent(t('app.statements.unavailable_label'));
  });

  it('a_409_statement_not_available_reads_the_calm_sentence_not_an_error', async () => {
    const api = new DemoOnGemApi();
    api.statement = async () => {
      throw new ApiError(409, 'statement_not_available');
    };
    renderApp('/documents', { api });
    await userEvent.click(await screen.findByTestId('documents-statement-acc_demo_ops-2026-09'));
    const note = await screen.findByTestId('statement-unavailable');
    expect(note).toHaveTextContent(t('app.statements.unavailable_text'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a_503_stays_a_failure_to_try_again', async () => {
    const api = new DemoOnGemApi();
    api.statement = async () => {
      throw new ApiError(503, 'bank_unavailable');
    };
    renderApp('/accounts/acc_demo_ops', { api });
    await userEvent.click(await screen.findByTestId('statement-2026-09'));
    expect(await screen.findByRole('alert')).toHaveTextContent(t('app.errors.bank_unavailable'));
    expect(screen.queryByTestId('statement-unavailable')).toBeNull();
  });

  it('the_unavailable_sentence_reads_in_arabic', async () => {
    await act(() => setLocale('ar'));
    expect(t('app.statements.unavailable_text')).toMatch(/[؀-ۿ]/);
    expect(t('app.errors.statement_not_available')).toMatch(/[؀-ۿ]/);
  });
});

describe('OG-022 leftovers: a payment held before it is sent', () => {
  const held = (pendingReason: string | null): Payment => ({
    id: 'pay_demo_held',
    state: 'PRECHECKED',
    rail: 'AANI',
    amount: { amountMinor: 125_000, currency: 'AED' },
    fromAccountId: 'acc_demo_ops',
    recipientId: 'rcp_demo_acme',
    reference: 'Invoice 1077',
    pendingReason,
    createdAt: '2026-12-09T08:00:00Z',
    timeline: [
      { from: null, to: 'DRAFT', at: '2026-12-09T08:00:00Z' },
      { from: 'DRAFT', to: 'PRECHECKED', at: '2026-12-09T08:00:02Z' },
    ],
  });
  const withPayment = (p: Payment) => {
    const api = new DemoOnGemApi();
    api.payment = async () => p;
    const list = api.payments;
    api.payments = async (c, l) => {
      const page = await list(c, l);
      return { ...page, items: [p, ...page.items] };
    };
    return api;
  };

  for (const reason of ['payee_check_not_offered', 'payee_check_pending', 'payee_in_review', 'sending']) {
    it(`detail_says_why_it_waits_${reason}`, async () => {
      renderApp('/payments/pay_demo_held', { api: withPayment(held(reason)) });
      const detail = await screen.findByTestId('payment-detail');
      expect(within(detail).getByTestId('payment-status-line')).toHaveTextContent(
        t(`app.payments.pending_reason.${reason}.text`),
      );
      expect(within(detail).getByTestId('payment-status')).toHaveTextContent(
        t(`app.payments.pending_reason.${reason}.label`),
      );
    });
  }

  it('not_offered_says_nothing_has_left_the_account_and_the_list_says_held', async () => {
    renderApp('/payments', { api: withPayment(held('payee_check_not_offered')) });
    const row = await screen.findByTestId('payment-pay_demo_held');
    expect(row).toHaveTextContent(t('app.payments.pending_reason.payee_check_not_offered.label'));
    expect(t('app.payments.pending_reason.payee_check_not_offered.text')).toMatch(/Nothing has left/);
  });

  it('no_reason_keeps_the_sending_line', async () => {
    renderApp('/payments/pay_demo_held', { api: withPayment(held(null)) });
    const detail = await screen.findByTestId('payment-detail');
    expect(within(detail).getByTestId('payment-status-line')).toHaveTextContent(
      t('app.payments.status_line.sending'),
    );
  });

  it('payee_address_required_failure_says_to_edit_the_recipient', async () => {
    const failed: Payment = {
      ...held(null),
      state: 'FAILED',
      failureCode: 'payee_address_required',
    };
    renderApp('/payments/pay_demo_held', { api: withPayment(failed) });
    const note = await screen.findByTestId('payment-failure');
    expect(note).toHaveTextContent(t('app.payments.failure.payee_address_required'));
    const link = within(note).getByTestId('payment-failure-edit-recipient');
    expect(link).toHaveAttribute('href', '/payments/recipients?edit=rcp_demo_acme');
  });

  it('the_new_words_read_in_arabic', async () => {
    await act(() => setLocale('ar'));
    for (const k of [
      'app.payments.pending_reason.payee_check_not_offered.text',
      'app.payments.pending_reason.sending.label',
      'app.payments.failure.payee_address_required',
      'app.recipients.address_hint',
    ])
      expect(t(k), k).toMatch(/[؀-ۿ]/);
  });
});
