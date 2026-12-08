import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { DemoApiError } from '../api/errors';
import { LiveOnGemApi } from '../api/live';
import { paymentStatusLine, progressItems } from '../screens/Payments';
import { companyApproves } from '../lib/needs';
import { plansOf } from '../plans/api';
import { resetPlan } from '../plans/state';
import { brand as activeBrand } from '../lib/brand';
import { setFeatures } from '../lib/features';
import { chooseOption, renderApp } from './render';

/**
 * Counsel's four points in the founder web (ongem-core 5bea6f4, e7effee, 5fc0db7): plan fee governance (G-629 to
 * G-632), the company's own verified account and closure payouts (G-633 to G-635), and staff second approval in the
 * pilot (G-636 to G-638).
 */

afterEach(() => resetPlan());

const brand = () => activeBrand().names.product;
const plansPage = () => screen.findByTestId('plan-page');

describe('G-630 accepted fee schedule and the version a choice cites', () => {
  it('G-630 Plan and billing shows the accepted fee schedule version and its date', async () => {
    renderApp('/settings/plan');
    await plansPage();
    expect(screen.getByTestId('plan-schedule')).toHaveTextContent(/Fee schedule version 3, accepted on/);
    expect(screen.queryByTestId('plan-schedule-newer')).toBeNull();
  });

  it('G-630 a plan change cites the version shown; a stale version reloads and shows the new schedule', async () => {
    const api = new DemoOnGemApi();
    api.plans.hold('pro');
    renderApp('/settings/plan', { api });
    await plansPage();
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    // A new fee schedule takes force while the dialog is open.
    api.plans.catalogueVersion = 4;
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    const stale = await screen.findByTestId('plan-stale');
    expect(stale).toHaveTextContent('The plans or prices changed since you opened this page.');
    expect(stale).toHaveTextContent('The new fee schedule is shown below.');
    expect(screen.queryByTestId('plan-preview')).toBeNull();
    expect(await screen.findByTestId('plan-schedule-newer')).toHaveTextContent(
      'Fee schedule version 4 applies from',
    );
    expect(screen.getByTestId('plan-name')).toHaveTextContent('Pro');
    // Chosen again against the new schedule, the change is made and the accepted version is 4.
    await userEvent.click(await screen.findByTestId('plan-choose-ultra'));
    await screen.findByTestId('plan-preview');
    await userEvent.click(screen.getByTestId('plan-change-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-name')).toHaveTextContent('Ultra'));
    expect(screen.getByTestId('plan-schedule')).toHaveTextContent('Fee schedule version 4, accepted on');
  });

  it('G-630 the live client sends catalogueVersion and the channel, and 422 or 409 reads as a reload', async () => {
    const bodies: unknown[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      if (init.body) bodies.push(JSON.parse(init.body as string));
      if (url.endsWith('/accept'))
        return new Response(JSON.stringify({ status: 409, code: 'catalogue_version_stale' }), {
          status: 409,
          headers: { 'Content-Type': 'application/problem+json' },
        });
      return new Response('{"subscription":{"plan":{"key":"pro"},"currency":"USD"},"pendingPayment":true}', {
        status: 200,
      });
    }) as unknown as typeof fetch;
    const api = new LiveOnGemApi({
      baseUrl: '',
      fetchImpl,
      getToken: () => Promise.resolve('t'),
      reverify: () => Promise.resolve(true),
      newKey: () => 'k',
      companyId: 'c',
    });
    const plans = plansOf(api);
    const r = await plans.change({ planKey: 'ultra', termMonths: 12, catalogueVersion: 7 });
    expect(r.pendingPayment).toBe(true);
    await plans.declineProposal('prp_1');
    await expect(plans.acceptProposal('prp_1', 7)).rejects.toMatchObject({ code: 'catalogue_version_stale' });
    expect(bodies).toEqual([
      { planKey: 'ultra', termMonths: 12, catalogueVersion: 7, channel: 'WEB' },
      { channel: 'WEB' },
      { catalogueVersion: 7, channel: 'WEB' },
    ]);
  });
});

describe('G-629, G-632 fees that stay due and changes waiting for their fee', () => {
  it('G-632 unpaid plan fees and an add-on waiting for the bank debit show with their status explainers', async () => {
    renderApp('/settings/plan', { api: new DemoOnGemApi({ scenario: 'plan_fees' }) });
    await plansPage();
    const fees = await screen.findByTestId('plan-fees');
    const arrears = within(fees).getByTestId('plan-arrears-USD');
    expect(arrears).toHaveTextContent('Unpaid plan fees');
    expect(arrears).toHaveTextContent('US$49.00');
    expect(arrears).toHaveTextContent('Unpaid');
    const pending = within(fees).getAllByTestId(/^plan-pending-payment-/)[0]!;
    expect(pending).toHaveTextContent('The bank takes this fee from your account.');
    expect(pending).toHaveTextContent("Waiting for the bank's debit");
    // Once the bank has the fee instruction, the change cannot be withdrawn.
    expect(within(pending).queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('G-632 a change still DUE with the brand can be withdrawn by an owner', async () => {
    const api = new DemoOnGemApi({ scenario: 'plan_fees' });
    const plans = api.plans as unknown as { pendingPaymentsState: { invoiceState: string }[] };
    plans.pendingPaymentsState = plans.pendingPaymentsState.map((p) => ({ ...p, invoiceState: 'DUE' }));
    renderApp('/settings/plan', { api });
    await plansPage();
    const fees = await screen.findByTestId('plan-fees');
    const pending = within(fees).getAllByTestId(/^plan-pending-payment-/)[0]!;
    expect(pending).toHaveTextContent('Waiting for payment');
    await userEvent.click(within(pending).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(screen.queryAllByTestId(/^plan-pending-payment-/)).toHaveLength(0));
    expect(api.calls).toContain('planWithdrawPending');
  });
});

describe('G-631 plan changes staff propose', () => {
  it('G-631 a proposal shows the plan, term, reason and expiry; Accept records consent with the version', async () => {
    const api = new DemoOnGemApi({ scenario: 'plan_fees' });
    renderApp('/settings/plan', { api });
    await plansPage();
    const card = await screen.findByTestId('plan-proposals');
    expect(card).toHaveTextContent(`Plan changes proposed by ${brand()}`);
    const row = within(card).getByTestId('plan-proposal-prp_demo_1');
    expect(row).toHaveTextContent('Pro, Yearly');
    expect(row).toHaveTextContent('Reason: You asked support for a yearly plan with fewer cards.');
    expect(row).toHaveTextContent('Answer by');
    expect(row).toHaveTextContent('Waiting for your answer');
    expect(card).toHaveTextContent('Your plan changes only when');
    await userEvent.click(within(row).getByTestId('plan-proposal-accept-prp_demo_1'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('plan-proposal-prp_demo_1')).getByText('Accepted'),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('plan-proposal-accept-prp_demo_1')).toBeNull();
    expect(api.calls).toContain('planAcceptProposal');
  });

  it('G-631 Decline answers the proposal; a stale schedule on Accept reloads the page instead', async () => {
    const api = new DemoOnGemApi({ scenario: 'plan_fees' });
    renderApp('/settings/plan', { api });
    await plansPage();
    const row = await screen.findByTestId('plan-proposal-prp_demo_1');
    api.plans.catalogueVersion = 4;
    await userEvent.click(within(row).getByTestId('plan-proposal-accept-prp_demo_1'));
    expect(await screen.findByTestId('plan-stale')).toHaveTextContent('The new fee schedule is shown below.');
    const again = await screen.findByTestId('plan-proposal-prp_demo_1');
    await userEvent.click(within(again).getByTestId('plan-proposal-decline-prp_demo_1'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('plan-proposal-prp_demo_1')).getByText('Declined'),
      ).toBeInTheDocument(),
    );
  });
});

describe('G-633 the company own verified account at another bank', () => {
  it('G-633 Add money prompts to link and verify an account while a balance is held and none is verified', async () => {
    renderApp('/payments/top-up', { api: new DemoOnGemApi({ scenario: 'closing' }) });
    const prompt = await screen.findByTestId('funding-requirement');
    expect(prompt).toHaveTextContent('Link your own account at another bank');
    expect(prompt).toHaveTextContent('A balance of yours is held');
    await userEvent.click(within(prompt).getByTestId('funding-requirement-link'));
    expect(screen.getByTestId('funding-link-form')).toBeInTheDocument();
  });

  it('G-633 no prompt when nothing is required', async () => {
    renderApp('/payments/top-up');
    await screen.findByTestId('topup');
    await screen.findByTestId('funding-list');
    expect(screen.queryByTestId('funding-requirement')).toBeNull();
  });

  it('G-633 the last verified account cannot be removed while required (409 last_verified_account_required)', async () => {
    const api = new DemoOnGemApi({ scenario: 'closing' });
    const verified = { ...(await api.fundingSources())[0]!, id: 'fs_own', state: 'VERIFIED' };
    (api as unknown as { fundingState: unknown[] }).fundingState = [verified];
    renderApp('/payments/top-up', { api });
    expect(await screen.findByTestId('funding-requirement-keep')).toHaveTextContent(
      'Keep at least one verified account',
    );
    await userEvent.click(await screen.findByTestId('funding-remove-fs_own'));
    expect(
      await screen.findByText(/Link and verify another account at another bank before you remove this one/),
    ).toBeInTheDocument();
  });

  it('G-633 opening another account refused with verified_external_account_required links to Add money', async () => {
    const api = new DemoOnGemApi({ stepUp: () => Promise.resolve(true) });
    api.openCurrencyAccount = () =>
      Promise.reject(new DemoApiError(409, 'verified_external_account_required'));
    renderApp('/accounts', { api });
    await userEvent.click(await screen.findByTestId('accounts-open-currency'));
    await chooseOption(await screen.findByTestId('currency-account-currency'), 'EUR');
    await userEvent.click(screen.getByTestId('currency-account-submit'));
    expect(await screen.findByText(/Link your company's own account at another bank/)).toBeInTheDocument();
    expect(screen.getByTestId('currency-account-link-first')).toHaveAttribute('href', '/payments/top-up');
  });
});

describe('G-633 with Add money off, linking an account for payouts still works', () => {
  afterEach(() => setFeatures({}));

  it('G-633 the closure link opens the page with the requirement and the link form, and no top-up form', async () => {
    setFeatures({ add_money: false });
    const api = new DemoOnGemApi({ scenario: 'closing' });
    const second = (await api.accounts())[1]!;
    renderApp(`/accounts/${second.id}/closure`, { api });
    await userEvent.click(await screen.findByTestId('closure-link-account'));
    expect(await screen.findByTestId('funding-requirement')).toBeInTheDocument();
    expect(screen.getByTestId('funding-link-form')).toBeInTheDocument();
    expect(screen.queryByTestId('topup-review-button')).toBeNull();
    expect(screen.queryByTestId('payments-tab-add_money')).toBeNull();
  });
});

describe('G-634, G-635 the closure screen', () => {
  it('G-634 a restricted account links to its closure details: date, destination, pending, fees, held and how to link', async () => {
    const api = new DemoOnGemApi({ scenario: 'closing' });
    const second = (await api.accounts())[1]!;
    renderApp(`/accounts/${second.id}`, { api });
    const notice = await screen.findByTestId('account-closure-notice');
    expect(notice).toHaveTextContent('This account is closing.');
    await userEvent.click(screen.getByTestId('account-closure-open'));
    const c = await screen.findByTestId('account-closure');
    expect(screen.getByTestId('closure-date')).not.toBeEmptyDOMElement();
    expect(screen.getByTestId('closure-destination')).toHaveTextContent('No account of yours yet');
    expect(screen.getByTestId('closure-pending')).toHaveTextContent('1 for US$125.00');
    expect(screen.getByTestId('closure-arrears')).toHaveTextContent('US$49.00');
    expect(screen.queryByTestId('closure-negative')).toBeNull();
    expect(screen.getByTestId('closure-hold-status')).toHaveTextContent('Held');
    expect(within(c).getByTestId('closure-link-text')).toHaveTextContent(
      "Link your company's own account at another bank and verify it by",
    );
    expect(screen.getByTestId('closure-link-account')).toHaveAttribute('href', '/payments/top-up');
  });

  it('G-634 an active account has no closure notice and its closure page says it is not closing', async () => {
    const api = new DemoOnGemApi();
    const first = (await api.accounts())[0]!;
    const view = renderApp(`/accounts/${first.id}`, { api });
    await screen.findByTestId('account-detail');
    expect(screen.queryByTestId('account-closure-notice')).toBeNull();
    view.unmount();
    renderApp(`/accounts/${first.id}/closure`, { api });
    expect(await screen.findByTestId('closure-not-closing')).toBeInTheDocument();
  });
});

describe('G-636 to G-638 staff second approval in the pilot', () => {
  it('G-638 a staff decision shows in the timeline as the brand, with the time and the criteria result', async () => {
    const api = new DemoOnGemApi({ scenario: 'pilot' });
    const sent = (await api.payments(null, 100)).items.find((p) => p.decisions?.length)!;
    renderApp(`/payments/${sent.id}`, { api });
    const tl = await screen.findByTestId('payment-timeline');
    expect(tl).toHaveTextContent(`Approved by ${brand()}`);
    expect(tl).toHaveTextContent('Every approval check was met');
    expect(screen.getByTestId('payment-staff-decisions')).toHaveAttribute(
      'href',
      '/payments/staff-decisions',
    );
  });

  it('G-638 progress puts decisions in time order and names the brand, never a person', () => {
    const items = progressItems({
      timeline: [
        { to: 'PENDING_APPROVAL', at: '2026-12-01T10:00:00Z' },
        { to: 'SENT', at: '2026-12-01T12:00:00Z' },
      ] as never,
      decisions: [
        {
          actorKind: 'BRAND_STAFF',
          decision: 'REJECTED',
          at: '2026-12-01T11:00:00Z',
          by: 'OnGem',
          criteriaMet: false,
        },
        { actorKind: 'CUSTOMER', decision: 'APPROVED', at: '2026-12-01T11:30:00Z', by: 'Sam' },
      ],
    });
    expect(items.map((x) => x.label)).toHaveLength(3);
    expect(items[1]).toMatchObject({ label: 'Declined by OnGem', decision: 'REJECTED', criteriaMet: false });
  });

  it('G-638 the staff decisions view lists each decision with its status explainer and opens the payment', async () => {
    const api = new DemoOnGemApi({ scenario: 'pilot' });
    renderApp('/payments/staff-decisions', { api });
    const list = await screen.findByTestId('staff-decisions-list');
    const [row] = within(list).getAllByTestId(/^staff-decision-pay|^staff-decision-[a-z]/);
    expect(row).toHaveTextContent(`Approved by ${brand()}`);
    expect(row).toHaveTextContent('Every approval check was met');
    expect(within(list).getAllByRole('link', { name: 'Open the payment' })[0]).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/payments\//),
    );
  });

  it('G-638 with no staff decisions the view says so', async () => {
    renderApp('/payments/staff-decisions');
    expect(await screen.findByTestId('staff-decisions')).toHaveTextContent(
      `${brand()} has not decided any of your payments.`,
    );
  });

  it('G-637 ADD_APPROVER: the company adds a second approver, with a link to Team; nobody here can approve it', async () => {
    const api = new DemoOnGemApi({ scenario: 'pilot' });
    const waiting = (await api.payments(null, 100)).items.find((p) => p.approvalBy === 'ADD_APPROVER')!;
    renderApp(`/payments/${waiting.id}`, { api });
    expect(await screen.findByTestId('payment-status-line')).toHaveTextContent(
      'No one else in your company can approve this payment. Add a second person who can approve payments.',
    );
    expect(screen.getByTestId('payment-add-approver-team')).toHaveAttribute('href', '/team');
    expect(screen.queryByTestId('payment-approve')).toBeNull();
    expect(companyApproves('ADD_APPROVER')).toBe(false);
    expect(companyApproves('ONGEM')).toBe(false);
    expect(companyApproves('COMPANY')).toBe(true);
    expect(paymentStatusLine('PENDING_APPROVAL', null, 'ADD_APPROVER')).toContain('Add a second person');
  });
});
