import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { DemoOnGemApi } from '../api/demo';
import { demoMe } from '../api/demoData';
import { ApiError } from '../api/errors';
import type { Me } from '../api/types';
import { setLocale, t } from '../i18n';
import { asPhone, renderApp, navLink, findSearch } from './render';

/** OG-035: information structure and Home (spec ongem-engineering/specs/OG-035-app-structure-home). */

const asRole = (role: string) =>
  new DemoOnGemApi({ me: { ...demoMe, memberships: demoMe.memberships.map((m) => ({ ...m, role })) } });

const withState = (companyState: 'FROZEN' | 'CLOSING' | 'CLOSED') =>
  new DemoOnGemApi({
    me: { ...demoMe, memberships: demoMe.memberships.map((m) => ({ ...m, companyState })) },
  });

const twoCompanies: Me = {
  ...demoMe,
  memberships: [
    ...demoMe.memberships,
    {
      id: 'mbr_demo_gulf',
      companyId: 'cmp_demo_gulf',
      companyName: 'Gulf Trading FZE',
      role: 'VIEWER',
      state: 'ACTIVE',
    },
  ],
};

/** A company with nothing waiting: account open, no approvals, no card alert, no unread notice. */
function quiet() {
  const api = new DemoOnGemApi();
  const base = api.applications.bind(api);
  api.applications = async () => (await base()).map((a) => ({ ...a, state: 'ACTIVE' }));
  api.payments = async () => ({ items: [], next: null });
  api.cards = async () => ({ items: [], next: null });
  api.notifications = async () => ({ items: [], unread: 0 });
  return api;
}

/** How often [needle] appears in the shell (the side menu and the top bar), not in the page content. */
const count = (needle: string) =>
  Array.from(document.querySelectorAll('.og-side, .og-topbar'))
    .map((el) => el.textContent ?? '')
    .join(' ')
    .split(needle).length - 1;

describe('OG-035 R1: the company shows once, as the switcher', () => {
  it('AC_R1_1 the company name appears once, at the top of the side bar, and not in the top bar', async () => {
    renderApp('/');
    await screen.findByTestId('home-total');
    await waitFor(() => expect(screen.getByTestId('side-company')).toHaveTextContent('Northwind Labs LLC'));
    expect(count('Northwind Labs LLC')).toBe(1);
    expect(document.querySelector('header.og-topbar')).not.toHaveTextContent('Northwind Labs LLC');
  });

  it('AC_R1_1 on a phone the name starts the top bar, once', async () => {
    const undo = asPhone();
    try {
      renderApp('/');
      await screen.findByTestId('home-total');
      await waitFor(() => expect(screen.getByTestId('top-company')).toHaveTextContent('Northwind Labs LLC'));
      expect(count('Northwind Labs LLC')).toBe(1);
      expect(screen.queryByTestId('side-company')).not.toBeInTheDocument();
    } finally {
      undo();
    }
  });

  it('AC_R1_2 with two companies the switcher at the top of the side bar lists both and a pick returns to Home', async () => {
    renderApp('/payments', { api: new DemoOnGemApi({ me: twoCompanies }) });
    const switcher = await screen.findByTestId('company-switcher');
    expect(switcher.closest('[data-testid="side-company"]')).not.toBeNull();
    await userEvent.click(switcher);
    const options = within(await screen.findByTestId('company-options'));
    expect(options.getAllByRole('button')).toHaveLength(2);
    await userEvent.click(screen.getByTestId('company-option-cmp_demo_gulf'));
    await waitFor(() => expect(screen.getByTestId('company-switcher')).toHaveTextContent('Gulf Trading FZE'));
    expect(await screen.findByTestId('home-balance')).toBeInTheDocument();
  });
});

describe('OG-035 R2: a compact balance card', () => {
  it('AC_R2_1 the actions head the page, then the total in the balance panel, then the accounts (design system 1.0.0)', async () => {
    renderApp('/');
    const card = await screen.findByTestId('home-balance');
    const total = await within(card).findByTestId('home-total');
    const actions = screen.getByTestId('home-actions');
    const list = await screen.findByTestId('home-breakdown');
    expect(actions.compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(total.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(total).toHaveClass('fw-total');
    expect(within(total).getByText('Total balance (USD)')).toBeInTheDocument();
    const css = readFileSync('src/app-shell.css', 'utf8');
    expect(css).toMatch(/\.fw-ov__figures \.fw-total \{[^}]*text-align: start;/);
    expect(
      within(actions)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Send money', 'Add money']); // FA-023: one verb for paying
    expect(screen.getByTestId('home-help')).toHaveTextContent('Ask for help');
  });

  it('AC_R2_2 a Viewer has no payment action but Ask for help; a frozen company has no New payment or Add money', async () => {
    const { unmount } = renderApp('/', { api: asRole('VIEWER') });
    let actions = await screen.findByTestId('home-actions');
    await screen.findByTestId('home-total');
    expect(within(actions).queryAllByRole('link')).toHaveLength(0);
    expect(await screen.findByTestId('home-help')).toBeInTheDocument();
    unmount();
    renderApp('/', { api: withState('FROZEN') });
    await screen.findByTestId('company-read-only');
    actions = await screen.findByTestId('home-actions');
    expect(within(actions).queryByTestId('home-new-payment')).toBeNull();
    expect(within(actions).queryByTestId('home-add-money')).toBeNull();
  });

  it('AC_R2_3 on a phone the actions are one grid row of equal columns (layout checked at 390 px in e2e)', () => {
    const css = readFileSync('src/app-shell.css', 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 700px)', css.indexOf('The overview')));
    expect(phone).toMatch(
      /\.fw-ov \.fw-home-actions \{\s*display: grid;\s*grid-auto-flow: column;\s*grid-auto-columns: minmax\(0, 1fr\);/,
    );
  });
});

describe('OG-035 R3: Needs you', () => {
  it('AC_R3_1 nothing waiting says Nothing needs you', async () => {
    renderApp('/', { api: quiet() });
    const needs = await screen.findByTestId('home-needs');
    expect(await within(needs).findByTestId('needs-empty')).toHaveTextContent('Nothing needs you');
  });

  it('AC_R3_2 an approver sees the waiting payment with Review, which opens it with Approve and Decline', async () => {
    renderApp('/');
    const item = await screen.findByTestId('need-approval-pay_demo_approval');
    expect(item).toHaveTextContent('Approve US$4,200.00 to Harbor Rent Co');
    await userEvent.click(within(item).getByRole('link', { name: 'Approve' })); // FA-026: the outcome
    const detail = await screen.findByTestId('payment-detail');
    expect(within(detail).getByTestId('payment-approve')).toBeInTheDocument();
    expect(within(detail).getByTestId('payment-reject')).toBeInTheDocument();
  });

  it('AC_R3_2 a role without payment:approve gets no approval item', async () => {
    renderApp('/', { api: asRole('MEMBER') });
    await screen.findByTestId('needs-list');
    expect(screen.queryByTestId('need-approval-pay_demo_approval')).not.toBeInTheDocument();
  });

  it('AC_R3_3 FA_025 FA_026 the application, a frozen card and unread notices each have one action to their screen', async () => {
    renderApp('/');
    const app = await screen.findByTestId('need-application-app_demo_northwind');
    expect(app).toHaveTextContent('Your application: About your company');
    expect(within(app).getByRole('link', { name: 'Continue application' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
    const frozen = await screen.findByTestId('need-card-crd_demo_ops');
    expect(frozen).toHaveTextContent('Card ending 8830 is frozen');
    expect(within(frozen).getByRole('link', { name: 'Unfreeze' })).toHaveAttribute(
      'href',
      '/cards/crd_demo_ops',
    );
    const notices = (await screen.findAllByTestId(/^need-notice-/)).map((n) => within(n).getByRole('link'));
    // The approval notice is not repeated beside the approval itself; the other opens its request.
    expect(notices.length).toBe(1);
    expect(notices[0]).toHaveTextContent('Open');
    expect(notices[0]).toHaveAttribute('href', '/support/tkt_demo_1');
  });

  it('AC_R3_3 a card waiting for activation is listed', async () => {
    const api = new DemoOnGemApi();
    const base = api.cards.bind(api);
    api.cards = async () => {
      const page = await base();
      return {
        ...page,
        items: page.items.map((c) => (c.state === 'ACTIVE' ? { ...c, state: 'PENDING' } : c)),
      };
    };
    renderApp('/', { api });
    expect(await screen.findByTestId('need-card-crd_demo_dana')).toHaveTextContent(
      'Card ending 5521 is waiting to be activated',
    );
  });

  it('AC_R3_4 a failed read leaves what loaded, an error line and Try again', async () => {
    const api = new DemoOnGemApi();
    const base = api.cards.bind(api);
    let fail = true;
    api.cards = () => (fail ? Promise.reject(new ApiError(503, 'bank_unavailable')) : base());
    renderApp('/', { api });
    expect(await screen.findByTestId('needs-error')).toHaveTextContent('Some items could not be loaded.');
    expect(screen.getByTestId('need-approval-pay_demo_approval')).toBeInTheDocument();
    expect(screen.queryByTestId('need-card-crd_demo_ops')).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByTestId('needs-retry'));
    expect(await screen.findByTestId('need-card-crd_demo_ops')).toBeInTheDocument();
    expect(screen.queryByTestId('needs-error')).not.toBeInTheDocument();
  });

  it('AC_R3_5 the source order is balance, recent activity, then Needs you in the end column with the team', async () => {
    renderApp('/');
    const balance = await screen.findByTestId('home-balance');
    const needs = screen.getByTestId('home-needs');
    const recent = screen.getByTestId('home-recent');
    expect(balance.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(recent.compareDocumentPosition(needs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(needs.closest('.fw-ov__side')).not.toBeNull();
    const css = readFileSync('src/app-shell.css', 'utf8');
    expect(css).toMatch(
      /\.fw-ov__two \{\s*display: grid;\s*grid-template-columns: minmax\(0, 1\.55fr\) minmax\(0, 1fr\);/,
    );
  });
});

describe('OG-035 R4: recent payments by payee', () => {
  it('AC_R4_1 payee and rail first, then the date, a status pill and the amount', async () => {
    renderApp('/');
    const title = await screen.findByTestId('recent-pay_demo_approval');
    await waitFor(() => expect(title).toHaveTextContent('Harbor Rent Co'));
    const row = title.closest('li')!;
    expect(row).toHaveTextContent('ACH out');
    expect(row.querySelector('.og-row-item__value')).toHaveTextContent('US$4,200.00');
    expect(row.querySelector('.og-row-item__status')).toHaveTextContent('Waiting for approval');
    expect(row.querySelector('.og-row-item__meta')).toHaveTextContent('29 Oct 2026');
    const transfer = await screen.findByTestId('recent-pay_demo_2');
    await waitFor(() => expect(transfer).toHaveTextContent('Tax reserve'));
  });
});

describe('OG-035 R5: application progress by step', () => {
  const withApp = (state: string) => {
    const api = new DemoOnGemApi();
    const base = api.applications.bind(api);
    api.applications = async () => (await base()).map((a) => ({ ...a, state }));
    return api;
  };

  it('AC_R5_1 COLLECTING is About your company, SUBMITTED is The bank decides, ACTIVE has no banner', async () => {
    const first = renderApp('/');
    const steps = await screen.findByTestId('home-application');
    expect(within(steps).getByTestId('application-current')).toHaveTextContent(
      'Step 2 of 4: About your company',
    );
    expect(steps.querySelector('[aria-current="step"]')).toHaveAttribute('data-step', 'company');
    expect(steps).toHaveTextContent('We need a few details from you to finish your application.');
    expect(within(steps).getByTestId('application-action')).toHaveAttribute('href', '/onboarding');
    first.unmount();
    const second = renderApp('/', { api: withApp('SUBMITTED') });
    expect(await screen.findByTestId('application-current')).toHaveTextContent(
      'Step 3 of 4: The bank decides',
    );
    second.unmount();
    renderApp('/', { api: withApp('ACTIVE') });
    await screen.findByTestId('home-total');
    await screen.findByTestId('needs-list');
    expect(screen.queryByTestId('home-application')).not.toBeInTheDocument();
  });

  it('AC_R5_2 the action follows the text in the source, and a phone stacks it under the text', () => {
    const css = readFileSync('src/app-shell.css', 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 900px)'));
    expect(phone).toMatch(/\.fw-appsteps \{\s*flex-direction: column;/);
  });
});

describe('OG-035 R6: Payments tabs', () => {
  const tabs = () =>
    within(screen.getByTestId('payments-tabs'))
      .getAllByRole('link')
      .map((a) => a.textContent);

  it('AC_R6_1 FA_023 an owner sees the four list tabs, the current one marked; Send and Add money are header actions', async () => {
    renderApp('/payments/schedules');
    await screen.findByTestId('payments-tabs');
    await screen.findByTestId('approvals-count');
    await screen.findByTestId('payments-tab-international');
    // OG-054: International joins the list tabs when the API offers corridors or conversions.
    expect(tabs()).toEqual(['All payments', 'Scheduled', 'Approvals1', 'Recipients', 'International']);
    expect(screen.getByTestId('payments-tab-send')).toHaveTextContent('Send');
    expect(screen.getByTestId('payments-tab-add_money')).toHaveTextContent('Add money');
    expect(screen.getByTestId('payments-tab-scheduled')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('payments-tab-all')).not.toHaveAttribute('aria-current');
  });

  it('AC_R6_2 a member has no Waiting for approval tab, and its route says why', async () => {
    renderApp('/payments/approvals', { api: asRole('MEMBER') });
    expect(await screen.findByTestId('approvals-denied')).toHaveTextContent(
      'Your role does not approve payments.',
    );
    expect(tabs()).not.toContain('Approvals');
  });

  it('AC_R6_3 the old routes open their tabs; /recipients keeps its query', async () => {
    const r = renderApp('/recipients?add=1');
    expect(await screen.findByTestId('add-recipient')).toBeInTheDocument();
    expect(screen.getByTestId('payments-tab-recipients')).toHaveAttribute('aria-current', 'page');
    r.unmount();
    for (const [route, tab, testId] of [
      ['/payments/new', 'send', 'payment-review-button'],
      ['/payments/top-up', 'add_money', 'topup'],
      ['/payments/schedules', 'scheduled', 'schedules'],
    ] as const) {
      const { unmount } = renderApp(route);
      expect(await screen.findByTestId(testId)).toBeInTheDocument();
      expect(screen.getByTestId(`payments-tab-${tab}`)).toHaveAttribute('aria-current', 'page');
      unmount();
    }
  });

  it('AC_R6_4 Waiting for approval lists the payment and Approve moves it on; with none it says so', async () => {
    const api = new DemoOnGemApi();
    renderApp('/payments/approvals', { api });
    const row = await screen.findByTestId('approval-pay_demo_approval');
    await waitFor(() => expect(row).toHaveTextContent('Harbor Rent Co'));
    await userEvent.click(within(row).getByTestId('payment-approve'));
    await waitFor(() => expect(screen.queryByTestId('approval-pay_demo_approval')).not.toBeInTheDocument());
    // OG-054: the payment abroad waiting for a second person stays listed, so nothing says the list is empty.
    expect(screen.getByTestId('approval-movement-mov_demo_abroad_approval')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is waiting for your approval')).not.toBeInTheDocument();
    expect((await api.payment('pay_demo_approval')).state).not.toBe('PENDING_APPROVAL');
  });
});

describe('OG-035 R7: Team and Documents', () => {
  it('AC_R7_1 Team lists the person, the invitations and the form; Settings has no invitations', async () => {
    const r = renderApp('/team');
    expect(await screen.findByTestId('team-you')).toHaveTextContent('Dana Rivera');
    expect(screen.getByTestId('team-you')).toHaveTextContent('Owner');
    expect(await screen.findByTestId('settings-team')).toHaveTextContent('Invitations');
    expect(await screen.findByTestId('invite-email')).toBeInTheDocument();
    r.unmount();
    const s = renderApp('/settings');
    await screen.findByTestId('settings-language');
    expect(screen.queryByTestId('settings-team')).not.toBeInTheDocument();
    s.unmount();
    renderApp('/team', { api: asRole('APPROVER') });
    expect(await screen.findByTestId('team-no-invite')).toHaveTextContent(
      'Owners and admins can invite people',
    );
    expect(await screen.findByTestId('team-you')).toHaveTextContent('Approver');
  });

  it('AC_R7_2 Documents lists statements by account, exports and agreements, each opening', async () => {
    renderApp('/documents');
    const statements = await screen.findByTestId('documents-statements');
    const open = await within(statements).findByTestId('documents-statement-acc_demo_ops-2026-09');
    await userEvent.click(open);
    expect(await screen.findByTestId('statement-view')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    const exports = screen.getByTestId('documents-exports');
    expect(within(exports).getByRole('heading', { name: t('app.exports.title') })).toBeInTheDocument();
    const agreements = screen.getByTestId('documents-disclosures');
    const read = (await within(agreements).findAllByRole('button', { name: 'Read' }))[0]!;
    await userEvent.click(read);
    expect(await screen.findByTestId('documents-disclosure-text')).not.toBeEmptyDOMElement();
  });
});

describe('OG-035 R8: phone tabs and More', () => {
  it('AC_R8_1 FA_023 a phone tab bar is Home, Accounts, Send, Cards, More, and Send opens the send form', async () => {
    const undo = asPhone();
    try {
      renderApp('/');
      const bar = await screen.findByTestId('bottom-nav');
      expect(
        within(bar)
          .getAllByRole('link')
          .map((a) => a.textContent),
      ).toEqual(['Home', 'Accounts', 'Send', 'Cards', 'More']);
      await userEvent.click(within(bar).getByTestId('tab-pay'));
      expect(await screen.findByTestId('payment-review-button')).toBeInTheDocument();
      expect(screen.getByTestId('payments-tab-send')).toHaveAttribute('aria-current', 'page');
    } finally {
      undo();
    }
  });

  it('AC_R8_2 More links Spend (while it is on), Support, Team, Documents, Plan and billing (OG-106), Settings and Notifications with the unread count, and Sign out', async () => {
    renderApp('/more');
    const list = await screen.findByTestId('more-list');
    expect(
      within(list)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['/spend', '/support', '/team', '/documents', '/settings/plan', '/settings', '/notifications']);
    expect(await screen.findByTestId('more-unread')).toHaveTextContent('2 unread');
    await userEvent.click(screen.getByTestId('more-sign-out'));
    expect(await screen.findByTestId('explore-demo')).toBeInTheDocument();
  });

  it('AC_R8_3 a wide side bar has the founder overview entries, Spend while the company has it on and Plan and billing while plans are sold (OG-106)', async () => {
    renderApp('/');
    await screen.findByTestId('home-total');
    const side = document.querySelector('.og-side__nav') as HTMLElement;
    await waitFor(() =>
      expect(
        within(side)
          .getAllByRole('treeitem')
          .map((a) => a.querySelector('.og-nav__label')?.textContent),
      ).toEqual([
        'Home',
        'Accounts',
        'Payments',
        'Cards',
        'Spend',
        'Team',
        'Documents',
        'Recipients',
        'Plan and billing',
        'Settings',
      ]),
    );
    // Support is the help card at the foot of the side menu.
    expect(screen.getByTestId('side-help')).toHaveTextContent('Need help?');
  });

  it('AC_R8_3 the help card counts the open support requests in its badge, said in words (design system 1.0.1)', async () => {
    renderApp('/');
    await screen.findByTestId('home-total');
    const help = screen.getByTestId('side-help');
    const badge = await waitFor(() => {
      const el = help.querySelector('.og-nav__count');
      if (!el) throw new Error('no count yet');
      return el;
    });
    const open = Number(badge.textContent);
    expect(open).toBeGreaterThan(0);
    expect(within(help).getByRole('button')).toHaveAccessibleName(
      new RegExp(`Need help\\?.*${open} open requests?$`),
    );
  });
});

describe('OG-035 R9: assistant and command search', () => {
  it('AC_R9_1 UX_A_22 on a phone the tab bar opens the assistant, so nothing floats over the page', async () => {
    const undo = asPhone();
    try {
      renderApp('/');
      const fab = await screen.findByTestId('assistant-open');
      expect(fab.closest('header')).toBeNull();
      expect(fab.closest('[data-testid="bottom-nav"]')).not.toBeNull();
      expect(fab).toHaveAccessibleName('Open the assistant');
      await userEvent.click(fab);
      expect(await screen.findByTestId('assistant-panel')).toBeInTheDocument();
    } finally {
      undo();
    }
  });

  it('AC_R9_2 Ctrl K opens the search; it finds an account and Enter opens it; Escape returns focus', async () => {
    renderApp('/');
    const button = await findSearch();
    await userEvent.keyboard('{Control>}k{/Control}');
    const input = await screen.findByTestId('command-search-input');
    expect(input).toHaveAttribute('role', 'combobox');
    await userEvent.type(input, 'tax');
    // FA-027: the account and the transfers to it are both found.
    expect((await screen.findAllByRole('option', { name: /Tax reserve/ })).length).toBeGreaterThan(0);
    const firstAccount = (await screen.findAllByTestId(/^search-option-account-/))[0]!;
    expect(firstAccount).toHaveAttribute('aria-selected', 'true');
    expect(input.getAttribute('aria-activedescendant')).toBe(firstAccount.id);
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByTestId('account-detail')).toHaveTextContent('Tax reserve');
    await userEvent.click(button);
    await screen.findByTestId('command-search-input');
    await userEvent.type(screen.getByTestId('command-search-input'), 'harbor');
    expect(await screen.findByTestId('search-option-recipient-rcp_demo_harbor')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('command-search')).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  it('AC_R9_3 Ask the assistant opens it and sends the query', async () => {
    const api = new DemoOnGemApi();
    renderApp('/', { api });
    await userEvent.click(await findSearch());
    await userEvent.type(await screen.findByTestId('command-search-input'), 'Show my cards');
    await userEvent.click(screen.getByTestId('search-option-ask'));
    expect(await screen.findByTestId('assistant-panel')).toBeInTheDocument();
    const turn = await screen.findByTestId('assistant-turn');
    expect(turn).toHaveTextContent('Show my cards');
    expect(api.calls).toContain('sendAssistantMessage');
  });
});

describe('OG-035 R10: permissions, read-only, Arabic', () => {
  it('AC_R10_1 a frozen company shows the banner and offers no Send, Add money, approvals or approval item', async () => {
    renderApp('/payments', { api: withState('FROZEN') });
    expect(await screen.findByTestId('company-read-only')).toBeInTheDocument();
    await screen.findByTestId('payments-tabs');
    await waitFor(() => expect(screen.queryByTestId('payments-tab-send')).not.toBeInTheDocument());
    expect(screen.queryByTestId('payments-tab-add_money')).not.toBeInTheDocument();
    expect(screen.queryByTestId('payments-tab-approvals')).not.toBeInTheDocument();
    await userEvent.click(navLink('home')!);
    await screen.findByTestId('needs-list');
    expect(screen.queryByTestId('need-approval-pay_demo_approval')).not.toBeInTheDocument();
  });

  it('AC_R10_2 Arabic lays the new structure out right to left with Arabic words', async () => {
    await act(() => setLocale('ar'));
    renderApp('/');
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'));
    expect(await screen.findByText('بحاجة إليك')).toBeInTheDocument();
    expect(screen.getByText('ابحث أو اسأل')).toBeInTheDocument();
    expect(await screen.findByTestId('application-current')).toHaveTextContent('الخطوة 2 من 4: عن شركتك');
    const css = readFileSync('src/app-shell.css', 'utf8');
    expect(css).not.toMatch(
      /(?<![-\w])(left|right)\s*:|margin-(left|right)|padding-(left|right)|border-(left|right)/,
    );
  });
});

describe('OG-035 R11: content keys', () => {
  it('AC_R11_1 every new key is in both regions in English and Arabic, without dashes', () => {
    const keys = [
      ...readFileSync('src/screens/NeedsYou.tsx', 'utf8').matchAll(/'(app\.home\.needs\.[a-z_]+)'/g),
      ...readFileSync('src/nav.ts', 'utf8').matchAll(/'(app\.nav\.[a-z_.]+)'/g),
    ].map((m) => m[1]!);
    const fixed = [
      'app.nav.team',
      'app.nav.documents',
      'app.nav.pay',
      'app.nav.more',
      'app.nav.notifications',
      'app.payments.tabs.approvals',
      'app.search.ask',
      'app.home.steps.current',
      'app.team.invitations',
      'app.documents.disclosures',
      'app.more.unread',
      'app.assistant.fab_label',
    ];
    for (const region of ['us', 'ae']) {
      const seed = JSON.parse(readFileSync(`content-seed/${region}/web_app.json`, 'utf8')) as {
        entries: Array<{ key: string; en: string; ar: string }>;
      };
      const byKey = new Map(seed.entries.map((e) => [e.key, e]));
      for (const k of [...keys, ...fixed]) {
        const e = byKey.get(k);
        expect(e, `${region} ${k}`).toBeDefined();
        expect(e!.en.length).toBeGreaterThan(0);
        expect(e!.ar.length).toBeGreaterThan(0);
        expect(`${e!.en}${e!.ar}`).not.toMatch(/[–—]/);
      }
    }
  });
});
