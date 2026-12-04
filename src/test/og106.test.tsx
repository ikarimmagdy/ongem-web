import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { ApiError, errorText, planRefused } from '../api/errors';
import { plansNotOffered, type Catalogue, type ChangeRequest, type PlansBackend } from '../plans/api';
import { resetPlan } from '../plans/state';
import { spendOf } from '../spend/api';
import { asPhone, renderApp, navLink, findNav } from './render';

/**
 * OG-106 subscription plans and add-ons in the founder web (contract WS
 * `specs/OG-106-subscription-plans-and-add-ons/contracts/subscriptions-api.md`). The demo holds Ultra, paid monthly,
 * with one add-on; its term began on 17 Oct 2026 and renews on 17 Nov 2026.
 */

afterEach(() => {
  resetPlan();
  vi.unstubAllGlobals();
});

const demo = (opts: ConstructorParameters<typeof DemoOnGemApi>[0] = {}) => new DemoOnGemApi(opts);
const page = () => screen.findByTestId('plan-page');

describe('OG-106 R12: Plan and billing', () => {
  it('AC-R12.1 the page shows the plan, how it is held, the term and the next charge with its lines', async () => {
    renderApp('/settings/plan');
    await page();
    expect(screen.getByTestId('plan-name')).toHaveTextContent('Ultra');
    expect(screen.getByTestId('plan-held')).toHaveTextContent('Paid');
    expect(screen.getByTestId('plan-term-now')).toHaveTextContent('Monthly, US$99.00 a month');
    expect(screen.getByTestId('plan-term-end')).toHaveTextContent('17 Nov 2026');
    const next = screen.getByTestId('plan-next-charge');
    expect(next).toHaveTextContent('US$104.00');
    expect(next).toHaveTextContent('on 17 Nov 2026');
    const lines = within(screen.getByTestId('plan-current')).getByTestId('plan-lines');
    expect(lines).toHaveTextContent('Ultra, 1 month');
    expect(lines).toHaveTextContent('US$99.00');
    expect(lines).toHaveTextContent('5 more cards');
    expect(lines).toHaveTextContent('US$5.00');
    // The page is in the side bar and named in the browser tab.
    expect(navLink('plan')!).toHaveAttribute('href', '/settings/plan');
    expect(document.title).toContain('Plan and billing');
  });

  it('AC-R12.1 a plan kept at no charge and a complimentary plan say so and show no charge', async () => {
    const legacy = demo();
    legacy.plans.hold('pro', { grant: 'LEGACY' });
    const view = renderApp('/settings/plan', { api: legacy });
    await page();
    expect(screen.getByTestId('plan-held')).toHaveTextContent(
      'No charge, as a company that joined before plans',
    );
    expect(screen.queryByTestId('plan-next-charge')).toBeNull();
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
    view.unmount();
    const gift = demo();
    gift.plans.hold('ultra', { grant: 'COMPLIMENTARY' });
    renderApp('/settings/plan', { api: gift });
    await page();
    expect(screen.getByTestId('plan-held')).toHaveTextContent('Complimentary');
  });

  it('AC-R12.1 a person who cannot manage the plan reads it and has no change action', async () => {
    const me = (await demo().me()) as Awaited<ReturnType<DemoOnGemApi['me']>>;
    const viewer = demo({
      me: { ...me, memberships: me.memberships.map((m) => ({ ...m, role: 'VIEWER' })) },
    });
    renderApp('/settings/plan', { api: viewer });
    await page();
    await screen.findByTestId('plan-option-pro');
    expect(screen.getByText('Only an owner of the company can change the plan.')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
    expect(screen.queryByTestId('plan-choose-pro')).toBeNull();
    expect(screen.queryByTestId('plan-addon-add-team_pack_5')).toBeNull();
    expect(screen.queryByTestId('plan-addon-remove-cards_pack_5')).toBeNull();
  });

  it('AC-R12.2 one bar per allowance: used of the limit, included plus add-ons, monthly reset and no limit', async () => {
    renderApp('/settings/plan');
    await page();
    const cards = screen.getByTestId('plan-usage-cards');
    expect(within(cards).getByTestId('plan-usage-cards-count')).toHaveTextContent('2 of 55');
    const bar = within(cards).getByRole('progressbar', { name: 'Cards' });
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(bar).toHaveAttribute('aria-valuemax', '55');
    expect(cards).toHaveTextContent('50 included in your plan, 5 more from add-ons.');
    const payments = screen.getByTestId('plan-usage-payments_per_month');
    expect(payments).toHaveTextContent('No limit');
    expect(payments).toHaveTextContent('Resets each month.');
    expect(within(payments).queryByRole('progressbar')).toBeNull();
    expect(screen.getByTestId('plan-usage').querySelectorAll('.fw-usage')).toHaveLength(4);
  });

  it('AC-R12.2 an allowance with a fee over the limit states the fee', async () => {
    const api = demo();
    api.plans.hold('pro');
    renderApp('/settings/plan', { api });
    await page();
    const payments = screen.getByTestId('plan-usage-payments_per_month');
    expect(payments).toHaveTextContent('of 100');
    expect(payments).toHaveTextContent('Each one over the limit costs US$0.50.');
  });

  it('AC-R12.3 the plans side by side with a term toggle; price, monthly equivalent and saving per term', async () => {
    renderApp('/settings/plan');
    await page();
    await screen.findByTestId('plan-option-pro');
    const toggle = screen.getByRole('group', { name: 'Billing term' });
    expect(
      within(toggle)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Monthly', 'Yearly']);
    expect(screen.getByTestId('plan-term-1')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-price-free')).toHaveTextContent('Free');
    expect(screen.getByTestId('plan-price-pro')).toHaveTextContent('US$29.00 a month');
    expect(screen.getByTestId('plan-price-ultra')).toHaveTextContent('US$99.00 a month');
    expect(screen.queryByTestId('plan-saving-pro')).toBeNull();
    expect(within(screen.getByTestId('plan-option-ultra')).getByText('Current plan')).toBeInTheDocument();
    expect(within(screen.getByTestId('plan-option-pro')).queryByText('Current plan')).toBeNull();
    // Features by the catalogue's titles, and the allowances of each plan.
    const pro = screen.getByTestId('plan-option-pro');
    expect(pro).toHaveTextContent('Cards: 10');
    expect(pro).toHaveTextContent('Included: Scheduled payments');
    expect(pro).toHaveTextContent('Not included: Spend management');
    expect(screen.getByTestId('plan-option-ultra')).toHaveTextContent('Payments a month: no limit');
    await userEvent.click(screen.getByTestId('plan-term-12'));
    expect(screen.getByTestId('plan-price-pro')).toHaveTextContent('US$290.00 a year');
    expect(screen.getByTestId('plan-per-month-pro')).toHaveTextContent('Works out at US$24.17 a month');
    expect(screen.getByTestId('plan-saving-pro')).toHaveTextContent('Save US$58.00 a year, 17%');
    expect(screen.getByTestId('plan-price-ultra')).toHaveTextContent('US$990.00 a year');
    expect(screen.getByTestId('plan-saving-ultra')).toHaveTextContent('Save US$198.00 a year, 17%');
    expect(screen.queryByTestId('plan-saving-free')).toBeNull();
  });

  it('AC-R12.3 the saving amount and percentage are the API figures, never worked out in the web', async () => {
    const api = demo();
    const real = api.plans.catalogue;
    api.plans.catalogue = async () => {
      const c: Catalogue = await real();
      return {
        ...c,
        terms: [{ months: 1 }, { months: 6 }],
        plans: c.plans.map((p) =>
          p.key === 'pro'
            ? {
                ...p,
                prices: [
                  p.prices[0]!,
                  {
                    termMonths: 6,
                    priceMinor: 15000,
                    perMonthMinor: 2611,
                    savingMinor: 4321,
                    savingPercent: 9,
                  },
                ],
              }
            : p,
        ),
      };
    };
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-term-6'));
    expect(screen.getByTestId('plan-term-6')).toHaveTextContent('6 months');
    expect(screen.getByTestId('plan-price-pro')).toHaveTextContent('US$150.00 for 6 months');
    expect(screen.getByTestId('plan-per-month-pro')).toHaveTextContent('Works out at US$26.11 a month');
    expect(screen.getByTestId('plan-saving-pro')).toHaveTextContent('Save US$43.21 over 6 months, 9%');
  });

  it('AC-R12.4 choosing a plan asks the preview first, shows the charge with a credit, and changes on confirm', async () => {
    const api = demo();
    api.plans.hold('pro');
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    const preview = await screen.findByTestId('plan-preview');
    expect(api.calls).toContain('planPreview');
    expect(api.calls).not.toContain('planChange');
    expect(screen.getByTestId('plan-change-title')).toHaveTextContent('Change to Ultra');
    expect(screen.getByTestId('plan-preview-effect')).toHaveTextContent(
      'You move to Ultra, Monthly, as soon as you confirm.',
    );
    const lines = within(preview).getByTestId('plan-lines');
    expect(lines).toHaveTextContent('Ultra, rest of the term (19 of 31 days)');
    expect(lines).toHaveTextContent('Credit: Unused part of Pro');
    expect(lines).toHaveTextContent('-US$17.77');
    expect(screen.getByTestId('plan-preview-charge')).toHaveTextContent(
      'We take US$42.91 from your account now.',
    );
    expect(screen.getByTestId('plan-preview-next')).toHaveTextContent('US$99.00 on 17 Nov 2026');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-name')).toHaveTextContent('Ultra'));
    expect(api.calls.filter((c) => c === 'planChange')).toHaveLength(1);
    expect(screen.queryByTestId('plan-preview')).toBeNull();
    // The invoice of the change is listed.
    await waitFor(() => expect(screen.getByTestId('plan-invoices')).toHaveTextContent('Plan change'));
  });

  it('AC-R12.4 a lower plan that does not fit shows each refusal in plain words and cannot be confirmed', async () => {
    const api = demo({ scenario: 'plan_limits' });
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-free'));
    const refusals = await screen.findByTestId('plan-refusals');
    expect(refusals).toHaveTextContent('You have 10 cards. Free includes 2. Cancel 8 cards first.');
    expect(refusals).toHaveTextContent(
      'You have 10 team members and open invitations. Free includes 2. Remove 8 first.',
    );
    expect(refusals).toHaveTextContent('You have 5 accounts. Free includes 3. Close 2 accounts first.');
    expect(screen.getByTestId('plan-preview-effect')).toHaveTextContent(
      'Your plan stays as it is until 17 Nov 2026. On that date you move to Free, Monthly.',
    );
    expect(screen.getByTestId('plan-change-confirm')).toBeDisabled();
    expect(api.calls).not.toContain('planChange');
  });

  it('AC-R12.4 409 collection_failed says the charge could not be taken and nothing changed', async () => {
    const api = demo();
    api.plans.hold('pro');
    api.plans.failCollection = true;
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    expect(await screen.findByTestId('plan-change-error')).toHaveTextContent(
      'The charge could not be taken from your account, so nothing changed. The account did not hold enough money.',
    );
    expect(screen.getByTestId('plan-name')).toHaveTextContent('Pro');
  });

  it('AC-R12.4 409 plan_does_not_fit on confirm shows the refusals the API sent', async () => {
    const api = demo();
    api.plans.hold('pro');
    api.plans.change = () =>
      Promise.reject(
        new ApiError(409, 'plan_does_not_fit', undefined, undefined, undefined, undefined, {
          refusals: [{ allowance: 'cards', title: 'Cards', used: 7, limit: 2 }],
        }),
      );
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    expect(await screen.findByTestId('plan-refusals')).toHaveTextContent(
      'You have 7 cards. Ultra includes 2. Cancel 5 cards first.',
    );
    expect(screen.getByTestId('plan-change-confirm')).toBeDisabled();
  });

  it('AC-R12.4 409 change_in_progress says the change is still being made, in plain words, not the API detail', async () => {
    const api = demo();
    api.plans.hold('pro');
    api.plans.change = () =>
      Promise.reject(new ApiError(409, 'change_in_progress', 'Another change is being made.'));
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    expect(await screen.findByTestId('plan-change-error')).toHaveTextContent(
      'is still working on this request. Wait a moment and check before trying again; it will not run twice.',
    );
    expect(screen.getByTestId('plan-change-error')).not.toHaveTextContent('Another change is being made.');
    expect(screen.getByTestId('plan-name')).toHaveTextContent('Pro');
  });

  it('AC-R12.4 trying a refused confirm again sends the same Idempotency-Key; the next change sends a new one', async () => {
    const api = demo();
    api.plans.hold('pro');
    const real = api.plans.change;
    const keys: (string | undefined)[] = [];
    let refuse = true;
    (api.plans as PlansBackend).change = (request: ChangeRequest, key?: string) => {
      keys.push(key);
      if (refuse) {
        refuse = false;
        return Promise.reject(
          new ApiError(409, 'collection_failed', undefined, undefined, undefined, undefined, {
            reason: 'insufficient_funds',
          }),
        );
      }
      return real(request);
    };
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await screen.findByTestId('plan-change-error');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-name')).toHaveTextContent('Ultra'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    await userEvent.click(await screen.findByTestId('plan-choose-pro'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('AC-R12.5 adding an add-on says it is charged now for the rest of the term; removing one keeps it until the term ends', async () => {
    const api = demo();
    renderApp('/settings/plan', { api });
    await page();
    const available = await screen.findByTestId('plan-addons-available');
    expect(available).toHaveTextContent('5 more team members');
    expect(available).toHaveTextContent('US$10.00 a month');
    // Spend management is in Ultra already, so its add-on is not offered.
    expect(available).not.toHaveTextContent('Spend management');
    await userEvent.click(screen.getByTestId('plan-addon-add-team_pack_5'));
    expect(screen.getByTestId('plan-addon-text')).toHaveTextContent(
      '5 more team members costs US$10.00 a month. You are charged now for the rest of this term, until 17 Nov 2026, and then with each renewal.',
    );
    await userEvent.click(screen.getByTestId('plan-addon-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('plan-addons-held')).toHaveTextContent('5 more team members'),
    );
    expect(api.calls).toContain('planAddOn');
    expect(screen.getByTestId('plan-usage-team_members-count')).toHaveTextContent('of 55');

    await userEvent.click(screen.getByTestId('plan-addon-remove-cards_pack_5'));
    expect(screen.getByTestId('plan-addon-text')).toHaveTextContent(
      '5 more cards stays until your term ends on 17 Nov 2026 and is not charged again.',
    );
    await userEvent.click(screen.getByTestId('plan-addon-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('plan-addon-sao_demo_cards')).toHaveTextContent(
        'Stays until 17 Nov 2026, then ends.',
      ),
    );
    expect(api.calls).toContain('planRemoveAddOn');
    expect(screen.queryByTestId('plan-addon-remove-cards_pack_5')).toBeNull();
  });

  it('AC-R12.6 the invoices table and an invoice with its lines and the account charged', async () => {
    renderApp('/settings/plan');
    await page();
    const card = screen.getByTestId('plan-invoices');
    const rows = await within(card).findAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(
      within(card)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Number', 'Date', 'What for', 'Period', 'Total', 'Status']);
    expect(rows[1]).toHaveTextContent('INV-000031');
    expect(rows[1]).toHaveTextContent('17 Oct 2026');
    expect(rows[1]).toHaveTextContent('Renewal');
    expect(rows[1]).toHaveTextContent('17 Oct 2026 to 17 Nov 2026');
    expect(rows[1]).toHaveTextContent('US$104.00');
    expect(rows[1]).toHaveTextContent('Paid');
    expect(rows[2]).toHaveTextContent('Add-on');
    expect(rows[3]).toHaveTextContent('Plan change');
    await userEvent.click(screen.getByRole('button', { name: 'Open invoice INV-000031' }));
    const invoice = await screen.findByTestId('plan-invoice');
    expect(within(invoice).getByTestId('plan-lines')).toHaveTextContent('Ultra, 1 month');
    expect(within(invoice).getByTestId('plan-lines')).toHaveTextContent('5 more cards');
    expect(screen.getByTestId('plan-invoice-total')).toHaveTextContent('US$104.00');
    expect(screen.getByTestId('plan-invoice-account').textContent).toMatch(/\d{4}$/);
  });

  it('AC-R12.6 an invoice that is due says why in plain words', async () => {
    renderApp('/settings/plan', { api: demo({ scenario: 'plan_grace' }) });
    await page();
    const row = (await within(screen.getByTestId('plan-invoices')).findAllByRole('row'))[1]!;
    expect(row).toHaveTextContent('Due');
    expect(row).toHaveTextContent('The account did not hold enough money.');
  });

  it('AC-R12.7 in grace the notice says the charge could not be taken, the date and what to do, never that money is lost', async () => {
    renderApp('/settings/plan', { api: demo({ scenario: 'plan_grace' }) });
    await page();
    const notice = screen.getByTestId('plan-grace');
    expect(notice).toHaveTextContent('We could not take US$104.00 for Ultra from your account.');
    expect(notice).toHaveTextContent(
      'Add money to your account by 3 Nov 2026 to keep Ultra. After that date your company moves to the free plan.',
    );
    expect(notice).toHaveTextContent('Your accounts and your money stay yours and stay open');
    expect(notice.textContent).not.toMatch(/lose|locked|frozen|blocked/i);
    expect(within(notice).getByRole('link', { name: 'Add money' })).toHaveAttribute(
      'href',
      '/payments/top-up',
    );
    expect(screen.queryByTestId('plan-next-charge')).toBeNull();
  });

  it('AC-R12.7 outside grace there is no such notice', async () => {
    renderApp('/settings/plan');
    await page();
    expect(screen.queryByTestId('plan-grace')).toBeNull();
  });

  it('AC-R12.8 a cancel waits until the term ends with no refund, and Keep my plan drops it', async () => {
    const api = demo();
    renderApp('/settings/plan', { api });
    await page();
    await screen.findByTestId('plan-option-free');
    expect(screen.queryByTestId('plan-pending')).toBeNull();
    await userEvent.click(screen.getByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-preview-effect')).toHaveTextContent(
      'Your plan stays until the end of the time you paid for, 17 Nov 2026. On that date your company moves to Free.',
    );
    expect(screen.getByTestId('plan-preview-charge')).toHaveTextContent(
      'there is no refund for the time already paid',
    );
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    const pending = await screen.findByTestId('plan-pending');
    expect(api.calls).toContain('planCancel');
    expect(pending).toHaveTextContent('Moves to Free on 17 Nov 2026.');
    expect(screen.queryByTestId('plan-cancel')).toBeNull();
    await userEvent.click(within(pending).getByRole('button', { name: 'Keep my plan' }));
    await waitFor(() => expect(screen.queryByTestId('plan-pending')).toBeNull());
    expect(api.calls).toContain('planKeep');
    expect(screen.getByTestId('plan-cancel')).toBeInTheDocument();
  });

  it('AC-R12.8 a cancel says a refund applies only when the preview carries a credit', async () => {
    const api = demo();
    const real = api.plans.preview;
    api.plans.preview = async (r) => ({ ...(await real(r)), effect: 'NOW', creditMinor: 6100 });
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-preview-charge')).toHaveTextContent(
      'US$61.00 for the unused time is paid back to your account.',
    );
  });

  it('AC-R12.8 a cancel is previewed as a cancel and names the plan the catalogue falls back to', async () => {
    const api = demo();
    const realCatalogue = api.plans.catalogue;
    // A free plan ranked below Free: a guess from the plans alone would name it, the catalogue names Free.
    api.plans.catalogue = async () => {
      const c = await realCatalogue();
      const free = c.plans.find((p) => p.key === 'free')!;
      return { ...c, plans: [{ ...free, key: 'starter', name: 'Starter', rank: -1 }, ...c.plans] };
    };
    const asked: ChangeRequest[] = [];
    const realPreview = api.plans.preview;
    api.plans.preview = (r) => {
      asked.push(r);
      return realPreview(r);
    };
    renderApp('/settings/plan', { api });
    await page();
    await screen.findByTestId('plan-option-starter');
    await userEvent.click(screen.getByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-preview-effect')).toHaveTextContent(
      'On that date your company moves to Free.',
    );
    expect(asked).toEqual([{ planKey: 'free', termMonths: 1, cancel: true }]);
  });

  it('AC-R12.8 an older core without fallbackPlan still cancels to the lowest plan that costs nothing', async () => {
    const api = demo();
    const realCatalogue = api.plans.catalogue;
    api.plans.catalogue = async () => {
      const c = await realCatalogue();
      delete c.fallbackPlan;
      return c;
    };
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-preview-effect')).toHaveTextContent(
      'On that date your company moves to Free.',
    );
  });

  it('AC-R12.8 with refund on cancel the cancel is at once and shows the refund line and the amount paid back', async () => {
    const api = demo();
    api.plans.refundOnCancel = true;
    renderApp('/settings/plan', { api });
    await page();
    await userEvent.click(await screen.findByTestId('plan-cancel'));
    expect(await screen.findByTestId('plan-preview-effect')).toHaveTextContent(
      'You move to Free, Monthly, as soon as you confirm.',
    );
    const lines = within(screen.getByTestId('plan-preview')).getByTestId('plan-lines');
    expect(lines).toHaveTextContent('Credit: Refund of the unused part of Ultra');
    // Ultra US$99.00 for 19 of the 31 days left.
    expect(lines).toHaveTextContent('-US$60.68');
    expect(screen.getByTestId('plan-preview-charge')).toHaveTextContent(
      'US$60.68 for the unused time is paid back to your account.',
    );
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-name')).toHaveTextContent('Free'));
    expect(screen.queryByTestId('plan-pending')).toBeNull();
    expect(api.calls).toContain('planCancel');
  });

  it('AC-R12.9 plans_not_offered: no page, no menu entry, nothing gated and no error', async () => {
    const api = demo();
    api.plans.offered = false;
    const view = renderApp('/', { api });
    await screen.findByTestId('home-total');
    expect(navLink('plan')).toBeNull();
    expect(navLink('cards')).not.toHaveTextContent('Upgrade');
    expect(navLink('cards')!).toBeInTheDocument();
    view.unmount();
    // A direct link lands on Home like any page that does not exist, without an error.
    const direct = renderApp('/settings/plan', { api });
    await screen.findByTestId('home-total');
    expect(screen.queryByTestId('plan-page')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    direct.unmount();
    const undo = asPhone();
    try {
      renderApp('/more', { api });
      await screen.findByTestId('more-list');
      expect(screen.queryByTestId('more-plan')).toBeNull();
    } finally {
      undo();
    }
  });

  it('AC-R12.9 a 404 from an older core without the endpoint reads the same way', async () => {
    const api = demo();
    api.plans.subscription = () => Promise.reject(new ApiError(404, null));
    renderApp('/cards', { api });
    await screen.findByTestId('cards-list');
    expect(navLink('plan')).toBeNull();
    expect(screen.queryByTestId('upgrade-panel')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(plansNotOffered(new ApiError(404, null))).toBe(true);
    expect(plansNotOffered(new ApiError(404, 'plans_not_offered'))).toBe(true);
    expect(plansNotOffered(new ApiError(503, 'provider_unavailable'))).toBe(false);
  });
});

describe('OG-106 R13: the upgrade prompt', () => {
  it('AC-R13.1 an action refused for a feature opens the upgrade prompt, not a general error', async () => {
    const api = demo({ scenario: 'plan_limits' });
    renderApp('/', { api });
    await screen.findByTestId('home-total');
    await findNav('plan');
    let error: ApiError | null = null;
    act(() => {
      error = planRefused(
        {
          status: 403,
          code: 'plan_upgrade_required',
          detail: 'Payment links is not in your plan.',
          reason: 'feature',
          feature: 'pay_links',
          plan: 'pro',
        },
        true,
      );
    });
    const prompt = await screen.findByTestId('upgrade-prompt');
    expect(screen.getByTestId('upgrade-title')).toHaveTextContent('Not in your plan');
    expect(prompt).toHaveTextContent('Payment links is not part of your plan.');
    expect(prompt).toHaveTextContent('You are on Pro.');
    // The same sentence wherever a screen writes the error, never the general refusal.
    expect(errorText(error)).toBe('Payment links is not part of your plan.');
    expect(errorText(error)).not.toBe(errorText(new ApiError(403, 'forbidden')));
    await userEvent.click(screen.getByTestId('upgrade-see-plans'));
    expect(await page()).toBeInTheDocument();
    expect(screen.queryByTestId('upgrade-prompt')).toBeNull();
  });

  it('AC-R13.1 a page of a feature the plan leaves out stays in the menu and shows the prompt in its place', async () => {
    const api = demo({ scenario: 'plan_limits' });
    renderApp('/spend/exports', { api });
    const panel = await screen.findByTestId('upgrade-panel');
    expect(panel).toHaveTextContent('Spend exports is not part of your plan.');
    expect(within(panel).getByTestId('upgrade-panel-plans')).toHaveAttribute('href', '/settings/plan');
    // Unlike a brand flag (OG-101), the entry is not hidden; the pages the plan includes open as before.
    expect(navLink('spend')!).toBeInTheDocument();
    expect(navLink('cards')!).toBeInTheDocument();
    expect(navLink('cards')).not.toHaveTextContent('Upgrade');
    expect(api.calls).not.toContain('spendExports');
  });

  it('AC-R13.1 a menu entry of a feature the plan leaves out is marked, and its page shows the prompt', async () => {
    const api = demo();
    const real = api.plans.subscription;
    api.plans.subscription = async () => {
      const s = await real();
      return {
        ...s,
        features: s.features.map((f) => (f.key === 'cards' ? { ...f, included: false, source: null } : f)),
      };
    };
    renderApp('/cards', { api });
    expect(await screen.findByTestId('upgrade-panel')).toHaveTextContent('Cards is not part of your plan.');
    expect(navLink('cards')!).toHaveTextContent('Upgrade');
    // The mark is the menu entry's own content (design system 1.0.1), named with the entry.
    expect(navLink('cards')!.querySelector('.og-nav__extra .og-chip')).toHaveTextContent('Upgrade');
    expect(navLink('cards')!.querySelector('.og-nav__label')).toHaveTextContent(/^Cards$/);
    expect(navLink('cards')!).toHaveAccessibleName('Cards, Upgrade');
    expect(screen.queryByTestId('cards-list')).toBeNull();
  });

  it('AC-R13.1 a read refused by the API shows the prompt in the page', async () => {
    const api = demo();
    api.cards = () =>
      Promise.reject(planRefused({ reason: 'feature', feature: 'cards', plan: 'free' }, false));
    renderApp('/cards', { api });
    expect(await screen.findByTestId('upgrade-panel')).toHaveTextContent('Cards is not part of your plan.');
    // A read never opens the dialog.
    expect(screen.queryByTestId('upgrade-prompt')).toBeNull();
  });

  it('AC-R13.2 inviting a person over the limit shows the limit and what is used, and links to the plan page', async () => {
    const api = demo({ scenario: 'plan_limits' });
    renderApp('/team', { api });
    await userEvent.type(await screen.findByTestId('invite-email'), 'new.person@example.com');
    await userEvent.click(screen.getByTestId('invite-send'));
    const prompt = await screen.findByTestId('upgrade-prompt');
    expect(screen.getByTestId('upgrade-title')).toHaveTextContent('You reached a limit of your plan');
    expect(prompt).toHaveTextContent(
      'Your plan includes 10 team members, counting open invitations, and you have 10.',
    );
    expect(prompt).toHaveTextContent('Move to a higher plan or add an add-on to get more.');
    expect(api.calls).not.toContain('createInvite');
    await userEvent.click(screen.getByTestId('upgrade-see-plans'));
    expect(await page()).toBeInTheDocument();
    expect(screen.getByTestId('plan-usage-team_members-count')).toHaveTextContent('10 of 10');
  });

  it('AC-R13.2 issuing a card, opening an account and creating a payment over the limit each open the prompt', async () => {
    const api = demo({ scenario: 'plan_limits' });
    renderApp('/', { api });
    await screen.findByTestId('home-total');
    const refused = async (action: () => Promise<unknown>, sentence: string | RegExp) => {
      let caught: unknown;
      await act(async () => {
        caught = await action().catch((e: unknown) => e);
      });
      expect(caught).toMatchObject({ status: 403, code: 'plan_upgrade_required' });
      expect(await screen.findByTestId('upgrade-prompt')).toHaveTextContent(sentence);
      expect(errorText(caught)).toMatch(sentence);
      await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
      await waitFor(() => expect(screen.queryByTestId('upgrade-prompt')).toBeNull());
    };
    const employee = await spendOf(api).createEmployee({
      firstName: 'Ana',
      lastName: 'Lopez',
      email: 'ana.lopez@example.com',
    });
    await refused(
      () =>
        spendOf(api).issueCard(employee.id, {
          dateOfBirth: '1990-04-02',
          address: {
            line1: '1 Demo Street',
            city: 'Austin',
            region: 'TX',
            postalCode: '78701',
            country: 'US',
          },
        }),
      'Your plan includes 10 cards and you have 10.',
    );
    await refused(
      () => api.openCurrencyAccount({ currency: 'EUR' }),
      'Your plan includes 5 accounts and you have 5.',
    );
    // Pro charges a fee over its payments limit, so a payment goes through; Free refuses at the limit.
    api.plans.hold('free', { atLimits: true });
    const from = (await api.accounts())[0]!;
    const to = (await api.recipients())[0]!;
    await refused(
      () =>
        api.createPayment({
          fromAccountId: from.id,
          rail: 'ACH',
          recipientId: to.id,
          amountMinor: 1000,
          currency: 'USD',
        }),
      /Your plan includes 10 payments a month and you have made \d+ this month\./,
    );
    expect(api.calls).not.toContain('createPayment');
    expect(api.calls).not.toContain('spendIssueCard');
    expect(api.calls).not.toContain('openCurrencyAccount');
  });

  it('AC-R13.2 a person who cannot change the plan is told to ask an owner', async () => {
    const me = await demo().me();
    const api = demo({
      scenario: 'plan_limits',
      me: { ...me, memberships: me.memberships.map((m) => ({ ...m, role: 'ADMIN' })) },
    });
    renderApp('/team', { api });
    await userEvent.type(await screen.findByTestId('invite-email'), 'new.person@example.com');
    await userEvent.click(screen.getByTestId('invite-send'));
    expect(await screen.findByTestId('upgrade-prompt')).toHaveTextContent(
      'Ask an owner of the company to change the plan.',
    );
  });
});

describe('OG-106 R14: public pricing', () => {
  const serve = (answer: () => Response) =>
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          String(url).includes('/v1/public/brand/plans') ? answer() : new Response('{}', { status: 404 }),
        ),
      ),
    );

  it('AC-R14.1 the pricing page reads the catalogue without a token and shows the plans with the term toggle', async () => {
    const catalogue = demo().plans.publicCatalogue();
    serve(() => new Response(JSON.stringify(catalogue), { status: 200 }));
    renderApp('/pricing', { mode: 'none' });
    const plans = await screen.findByTestId('pub-plans');
    expect(screen.queryByTestId('pub-pricing')).toBeNull();
    const call = vi.mocked(fetch).mock.calls.find(([u]) => String(u).includes('/v1/public/brand/plans'))!;
    expect((call[1] as RequestInit).credentials).toBe('omit');
    expect((call[1] as RequestInit).headers).not.toHaveProperty('Authorization');
    expect(
      within(plans)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(['Free', 'Pro', 'Ultra']);
    expect(screen.getByTestId('pub-plan-price-pro')).toHaveTextContent('US$29.00 a month');
    expect(screen.queryByTestId('pub-plan-saving-pro')).toBeNull();
    await userEvent.click(within(plans).getByRole('button', { name: 'Yearly' }));
    expect(screen.getByTestId('pub-plan-price-pro')).toHaveTextContent('US$290.00 a year');
    expect(screen.getByTestId('pub-plan-per-month-pro')).toHaveTextContent('Works out at US$24.17 a month');
    expect(screen.getByTestId('pub-plan-saving-pro')).toHaveTextContent('Save US$58.00 a year, 17%');
    expect(screen.getByTestId('pub-plan-ultra')).toHaveTextContent('Spend management');
    expect(screen.getByTestId('pub-plan-free')).toHaveTextContent('Cards: 2');
  });

  it('AC-R14.1 a 404, a failure or an answer that is not a catalogue keep the page as it was', async () => {
    for (const answer of [
      () => new Response('{"code":"plans_not_offered"}', { status: 404 }),
      () => new Response('{"plans":[]}', { status: 200 }),
      () => {
        throw new Error('down');
      },
    ]) {
      serve(answer);
      const view = renderApp('/pricing', { mode: 'none' });
      await waitFor(() =>
        expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/v1/public/brand/plans'))).toBe(
          true,
        ),
      );
      expect(await screen.findByTestId('pub-pricing')).toBeInTheDocument();
      expect(screen.queryByTestId('pub-plans')).toBeNull();
      view.unmount();
      vi.unstubAllGlobals();
    }
  });
});
