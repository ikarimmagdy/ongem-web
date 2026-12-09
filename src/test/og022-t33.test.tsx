import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { setLocale } from '../i18n';
import { setFeatures } from '../lib/features';
import { findNav, renderApp } from './render';

vi.hoisted(() => {
  vi.stubEnv('VITE_REGION', 'AE');
});

afterEach(async () => {
  setFeatures({});
  await act(() => setLocale('en'));
});

describe('OG-022 T33: feature flags for the UAE bank', () => {
  it('T33_feature_on_shows_deposits_and_bills_in_the_menu', async () => {
    renderApp('/');
    expect(await findNav('deposits')).toBeInTheDocument();
    expect(await findNav('bills')).toBeInTheDocument();
  });

  it('T33_feature_off_hides_deposits_and_bills_and_their_paths', async () => {
    setFeatures({ term_deposits: false, bill_payments: false });
    for (const path of ['/deposits', '/deposits/new', '/bills', '/bills/pay']) {
      const view = renderApp(path);
      expect(await screen.findByTestId('home-total')).toBeInTheDocument();
      expect(screen.queryByTestId('deposits-list')).toBeNull();
      expect(screen.queryByTestId('bill-categories')).toBeNull();
      view.unmount();
    }
    renderApp('/');
    await screen.findByTestId('home-total');
    expect(document.querySelector('[data-nav="deposits"], a[href="/deposits"]')).toBeNull();
    expect(document.querySelector('a[href="/bills"]')).toBeNull();
  });
});

describe('OG-022 T33: company record', () => {
  it('T33_record_shows_party_checks_in_the_readers_words', async () => {
    renderApp('/onboarding/record');
    const checks = await screen.findByTestId('record-checks');
    expect(within(checks).getByTestId('record-check-document_expired')).toHaveTextContent(
      /identity document has expired/,
    );
    expect(screen.getByTestId('record-licence')).toBeInTheDocument();
  });

  it('T33_record_keeps_two_ids_per_owner_and_shows_last_four_only', async () => {
    renderApp('/onboarding/record');
    const owner = await screen.findByTestId('record-owner-own_demo_dana');
    expect(within(owner).getByTestId('owner-doc-0')).toBeInTheDocument();
    expect(within(owner).getByTestId('owner-doc-1')).toBeInTheDocument();
    expect(owner.textContent).not.toMatch(/784\d{12}/);
  });

  it('T33_record_tax_self_certification_is_the_draft_placeholder', async () => {
    renderApp('/onboarding/record');
    const owner = await screen.findByTestId('record-owner-own_demo_dana');
    expect(within(owner).getByTestId('owner-selfcert-draft')).toBeInTheDocument();
  });

  it('T33_record_in_arabic_reads_the_checks_in_arabic', async () => {
    await act(() => setLocale('ar'));
    renderApp('/onboarding/record');
    const check = await screen.findByTestId('record-check-document_expired');
    expect(check.textContent).toMatch(/[؀-ۿ]/);
    expect(check.textContent).not.toMatch(/identity document/);
  });
});

describe('OG-022 T33: term deposits', () => {
  it('T33_deposits_book_with_review_then_detail', async () => {
    const api = new DemoOnGemApi();
    renderApp('/deposits/new', { api });
    await userEvent.click(await screen.findByTestId('deposit-product-tdp_demo_wakala'));
    await userEvent.type(screen.getByTestId('deposit-amount'), '20000');
    await userEvent.click(screen.getByTestId('deposit-review-go'));
    expect(await screen.findByTestId('deposit-review')).toBeInTheDocument();
    expect(screen.getByTestId('deposit-not-guaranteed')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('deposit-book'));
    expect(await screen.findByTestId('deposit-booked')).toBeInTheDocument();
    expect(api.calls).toContain('bookDeposit');
    expect(api.stepUps.length).toBeGreaterThan(0);
  });

  it('T33_deposits_early_closure_shows_the_quote_first', async () => {
    const api = new DemoOnGemApi();
    renderApp('/deposits/tdp_demo_1', { api });
    await userEvent.click(await screen.findByTestId('deposit-close-early'));
    expect(await screen.findByTestId('deposit-quote')).toBeInTheDocument();
    expect(api.calls).not.toContain('closeDeposit');
  });

  it('T33_deposits_unknown_state_says_the_bank_has_not_answered', async () => {
    renderApp('/deposits/tdp_demo_2');
    expect(await screen.findByTestId('deposit-unknown')).toBeInTheDocument();
  });
});

describe('OG-022 T33: bill payments', () => {
  it('T33_bills_inquiry_then_review_and_pay', async () => {
    const api = new DemoOnGemApi();
    renderApp('/bills/pay', { api });
    await userEvent.click(await screen.findByTestId('bill-category-UTILITIES'));
    await userEvent.click(await screen.findByTestId('biller-blr_demo_power'));
    await userEvent.type(await screen.findByTestId('bill-field-accountNumber'), '1234567890');
    await userEvent.click(screen.getByTestId('bill-inquire'));
    expect(await screen.findByTestId('bill-due')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('bill-review-go'));
    expect(await screen.findByTestId('bill-review')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('bill-pay'));
    await waitFor(() => expect(api.calls).toContain('payBill'));
  });

  it('T33_bills_field_pattern_blocks_inquiry', async () => {
    const api = new DemoOnGemApi();
    renderApp('/bills/pay', { api });
    await userEvent.click(await screen.findByTestId('bill-category-UTILITIES'));
    await userEvent.click(await screen.findByTestId('biller-blr_demo_power'));
    await userEvent.type(await screen.findByTestId('bill-field-accountNumber'), '12');
    await userEvent.click(screen.getByTestId('bill-inquire'));
    expect(api.calls).not.toContain('inquireBill');
    expect(screen.queryByTestId('bill-due')).toBeNull();
  });

  it('T33_bills_history_lists_payments_and_an_unknown_one', async () => {
    renderApp('/bills');
    expect(await screen.findByTestId('bills-list')).toBeInTheDocument();
    renderApp('/bills/bpy_demo_2');
    expect(await screen.findByTestId('bill-unknown')).toBeInTheDocument();
  });
});

describe('OG-022 T33: cards', () => {
  it('T33_cards_details_are_app_only_on_the_web', async () => {
    renderApp('/cards/crd_demo_ops');
    await userEvent.click(await screen.findByTestId('card-widget-reveal'));
    expect(await screen.findByTestId('card-app-only')).toHaveTextContent(/app only/);
    expect(screen.queryByTestId('card-widget-reveal')).toBeNull();
  });

  it('T33_cards_activation_and_limits', async () => {
    const api = new DemoOnGemApi();
    renderApp('/cards/crd_demo_physical', { api });
    await userEvent.click(await screen.findByTestId('card-activate'));
    await waitFor(() => expect(api.calls).toContain('activateCard'));
    renderApp('/cards/crd_demo_ops', { api });
    expect(await screen.findAllByTestId('card-limits')).not.toHaveLength(0);
  });

  it('T33_cards_cancel_asks_a_reason_and_confirms', async () => {
    const api = new DemoOnGemApi();
    renderApp('/cards/crd_demo_ops', { api });
    await userEvent.click(await screen.findByTestId('card-cancel'));
    expect(await screen.findByTestId('card-cancel-reason')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('card-cancel-confirm'));
    await waitFor(() => expect(api.calls).toContain('cancelCard'));
  });
});

describe('OG-022 T33: second bank', () => {
  it('T33_second_bank_hidden_when_the_bank_does_not_offer_it', async () => {
    const api = new DemoOnGemApi();
    const on = api.uae.secondBank;
    let asked = 0;
    api.uae.secondBank = async () => {
      asked += 1;
      return { ...(await on()), enabled: false };
    };
    renderApp('/settings', { api });
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    expect(screen.queryByTestId('settings-second-bank-open')).toBeNull();
    const shown = new DemoOnGemApi();
    renderApp('/settings', { api: shown });
    expect(await screen.findByTestId('settings-second-bank-open')).toBeInTheDocument();
  });

  it('T33_second_bank_link_unknown_shows_the_retry_state', async () => {
    const api = new DemoOnGemApi({ scenario: 'second_bank_wait' });
    renderApp('/second-bank', { api });
    await userEvent.click(await screen.findByTestId('second-bank-accept'));
    await userEvent.click(screen.getByTestId('second-bank-consent-go'));
    await userEvent.click(await screen.findByTestId('second-bank-start'));
    expect(await screen.findByTestId('second-bank-waiting')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('second-bank-retry'));
    expect(await screen.findByTestId('second-bank-done')).toBeInTheDocument();
  });
});
