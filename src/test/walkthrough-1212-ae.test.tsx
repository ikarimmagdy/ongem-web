import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { ApiError } from '../api/errors';
import type { Card, CreatePayment, Payment } from '../api/types';
import { setLocale, t } from '../i18n';
import { resetPlan } from '../plans/state';
import { chooseOption, renderApp } from './render';

// Founder walkthrough 12 Dec 2026 on uae-dev: the defects D8, D9 and D10 in the AE build.
vi.hoisted(() => {
  vi.stubEnv('VITE_REGION', 'AE');
});

afterEach(async () => {
  resetPlan();
  await act(() => setLocale('en'));
});

const settle = () => new Promise((r) => setTimeout(r, 50));

describe('walkthrough D8: a UAE payment is created on the rail ongem-core knows', () => {
  const sendBy = async (option: RegExp) => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    const sent: CreatePayment[] = [];
    const create = api.createPayment;
    api.createPayment = (r) => {
      sent.push(r);
      return create(r);
    };
    renderApp('/payments/new', { api });
    await chooseOption(await screen.findByTestId('payment-kind'), option);
    await chooseOption(screen.getByTestId('payment-recipient'), 'rcp_demo_acme');
    await userEvent.type(screen.getByTestId('payment-amount'), '500');
    await userEvent.click(screen.getByTestId('payment-review-button'));
    await userEvent.click(screen.getByTestId('payment-send'));
    await waitFor(() => expect(sent).toHaveLength(1));
    return sent[0]!;
  };

  it('aani_is_sent_as_ACH_the_instant_rail_at_the_UAE_bank', async () => {
    expect((await sendBy(/^Aani/)).rail).toBe('ACH');
  });

  it('uaefts_is_sent_as_FEDWIRE', async () => {
    expect((await sendBy(/^UAEFTS/)).rail).toBe('FEDWIRE');
  });

  it('a_payment_read_back_names_its_UAE_rail', async () => {
    const api = new DemoOnGemApi();
    const base = (await api.payments(null, 1)).items[0]!;
    const fts: Payment = { ...base, id: 'pay_demo_fts', rail: 'FEDWIRE', state: 'PRECHECKED' };
    api.payment = async () => fts;
    renderApp('/payments/pay_demo_fts', { api });
    const detail = await screen.findByTestId('payment-detail');
    expect(detail).toHaveTextContent(t('app.region.rail.uaefts.how'));
  });

  it('rail_unavailable_on_a_payment_says_the_way_to_pay_is_not_offered', async () => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    api.createPayment = async () => {
      throw new ApiError(409, 'rail_unavailable');
    };
    renderApp('/payments/new', { api });
    await chooseOption(await screen.findByTestId('payment-recipient'), 'rcp_demo_acme');
    await userEvent.type(screen.getByTestId('payment-amount'), '500');
    await userEvent.click(screen.getByTestId('payment-review-button'));
    await userEvent.click(screen.getByTestId('payment-send'));
    const review = await screen.findByTestId('payment-review');
    expect(await within(review).findByText(t('app.payments.errors.rail_unavailable'))).toBeInTheDocument();
    expect(review).not.toHaveTextContent(/Link this account/);
  });
});

describe('walkthrough D9: what the plan does not include is not asked for', () => {
  const free = () => {
    const api = new DemoOnGemApi();
    api.plans.hold('free');
    return api;
  };

  it('home_and_payments_read_no_schedules_or_corridors_on_a_plan_without_them', async () => {
    const api = free();
    const view = renderApp('/', { api });
    await screen.findByTestId('shell');
    await settle();
    view.unmount();
    renderApp('/payments', { api });
    await screen.findByTestId('shell');
    await settle();
    expect(api.calls.filter((c) => c === 'schedules' || c === 'corridors')).toEqual([]);
  });

  it('export_activity_shows_the_upgrade_panel_and_asks_nothing', async () => {
    const api = free();
    renderApp('/accounts/acc_demo_ops', { api });
    expect(await screen.findByTestId('export-upgrade')).toBeInTheDocument();
    await settle();
    expect(api.calls.filter((c) => c === 'exports' || c === 'exportFormats')).toEqual([]);
  });
});

describe('walkthrough D10: a card the bank has not made yet', () => {
  const pendingCard: Card = {
    id: 'crd_demo_ordered',
    holderName: 'Mariam Al Nuaimi',
    fundingAccountId: 'acc_demo_ops',
    form: 'PHYSICAL',
    last4: '2318',
    state: 'PENDING',
    activationRequired: false,
    createdAt: '2026-12-11T22:00:00Z',
  };
  const withCard = () => {
    const api = new DemoOnGemApi();
    api.cards = async () => ({ items: [pendingCard], next: null });
    api.card = async () => pendingCard;
    return api;
  };

  it('offers_no_activation_while_the_bank_has_not_made_the_card', async () => {
    renderApp('/cards/crd_demo_ordered', { api: withCard() });
    await screen.findByTestId('card-detail');
    await settle();
    expect(screen.queryByTestId('card-widget-activate')).toBeNull();
    expect(screen.queryByTestId('card-activate')).toBeNull();
  });

  it('home_needs_you_does_not_ask_to_activate_it', async () => {
    renderApp('/', { api: withCard() });
    await screen.findByTestId('shell');
    await settle();
    expect(screen.queryByText(t('app.home.needs.card_pending', { last4: '2318' }))).toBeNull();
  });

  it('limits_panel_says_no_limits_are_set_when_the_bank_has_none_active', async () => {
    const api = withCard();
    const uae = (api as unknown as { uae: { cardLimits(id: string): Promise<unknown> } }).uae;
    uae.cardLimits = async (id: string) => ({
      cardId: id,
      items: [{ period: 'DAILY', max: { amountMinor: 0, currency: 'AED' }, used: null, active: false }],
    });
    renderApp('/cards/crd_demo_ordered', { api });
    expect(await screen.findByTestId('card-limits-none')).toHaveTextContent(t('app.cards.limits_none'));
  });
});
