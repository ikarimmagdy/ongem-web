import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setFeatures } from '../lib/features';
import { asPhone, renderApp } from './render';

/** OG-101 (ADR-0060): a feature that is off for the brand has no menu entry, tab, button or page in the founder web. */

afterEach(() => setFeatures({}));

const home = () => screen.findByTestId('home-total');

describe('OG-101 R6: with every feature on, nothing changes', () => {
  it('AC_R6_3 the side bar, the payment tabs, Home and the assistant are as before', async () => {
    renderApp('/payments');
    await screen.findByTestId('payments-tab-all');
    ['home', 'accounts', 'payments', 'cards', 'team', 'documents', 'support', 'settings'].forEach((id) =>
      expect(screen.getByTestId(`nav-${id}`)).toBeInTheDocument(),
    );
    expect(screen.getByTestId('payments-tab-scheduled')).toBeInTheDocument();
    expect(screen.getByTestId('payments-tab-add_money')).toBeInTheDocument();
  });
});

describe('OG-101 R6: a feature that is off is hidden', () => {
  it('AC_R6_4 its side bar entry and its Home buttons are gone, the rest stays', async () => {
    setFeatures({ cards: false, support: false, team_invitations: false, add_money: false });
    renderApp('/');
    await home();
    ['cards', 'support', 'team'].forEach((id) => expect(screen.queryByTestId(`nav-${id}`)).toBeNull());
    ['home', 'accounts', 'payments', 'documents', 'settings'].forEach((id) =>
      expect(screen.getByTestId(`nav-${id}`)).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('home-help')).toBeNull();
    expect(screen.queryByTestId('home-add-money')).toBeNull();
    expect(screen.getByTestId('home-new-payment')).toBeInTheDocument();
  });

  it('AC_R6_4 flags that arrive after the first render take the entry away', async () => {
    renderApp('/');
    await home();
    expect(screen.getByTestId('nav-cards')).toBeInTheDocument();
    act(() => setFeatures({ cards: false }));
    await waitFor(() => expect(screen.queryByTestId('nav-cards')).toBeNull());
    act(() => setFeatures({ cards: true }));
    await waitFor(() => expect(screen.getByTestId('nav-cards')).toBeInTheDocument());
  });

  it('AC_R6_5 a direct link to its page lands on Home, like any page that does not exist', async () => {
    setFeatures({
      cards: false,
      support: false,
      team_invitations: false,
      scheduled_payments: false,
      add_money: false,
      spend: false,
    });
    for (const path of [
      '/cards',
      '/cards/crd_demo_1',
      '/support/new',
      '/team',
      '/payments/schedules',
      '/spend',
    ]) {
      const view = renderApp(path);
      await home();
      expect(screen.queryByTestId('cards-list')).toBeNull();
      expect(screen.queryByTestId('ticket-new')).toBeNull();
      expect(screen.queryByTestId('spend-off')).toBeNull();
      view.unmount();
    }
  });

  it('AC_R6_6 the Scheduled and Add money tabs are gone and the other payment tabs stay', async () => {
    setFeatures({ scheduled_payments: false, add_money: false });
    renderApp('/payments');
    await screen.findByTestId('payments-tab-all');
    expect(screen.queryByTestId('payments-tab-scheduled')).toBeNull();
    expect(screen.queryByTestId('payments-tab-add_money')).toBeNull();
    expect(screen.getByTestId('payments-tab-send')).toBeInTheDocument();
    expect(screen.getByTestId('payments-tab-recipients')).toBeInTheDocument();
  });

  it('AC_R6_7 statements and exports leave Documents, and the agreements stay', async () => {
    const view = renderApp('/documents');
    await screen.findByTestId('documents-statements');
    expect(await screen.findByTestId('export-activity')).toBeInTheDocument();
    view.unmount();
    setFeatures({ statements: false, exports: false });
    renderApp('/documents');
    await screen.findByTestId('documents-disclosures');
    expect(screen.queryByTestId('documents-statements')).toBeNull();
    expect(screen.queryByTestId('export-activity')).toBeNull();
    expect(screen.getByTestId('nav-documents')).toBeInTheDocument();
  });

  it('AC_R6_8 on a phone the Cards tab and the assistant button are gone, and More lists no entry of an off feature', async () => {
    const undo = asPhone();
    try {
      const view = renderApp('/');
      await home();
      expect(screen.getByTestId('tab-cards')).toBeInTheDocument();
      expect(await screen.findByTestId('assistant-open')).toBeInTheDocument();
      view.unmount();
      setFeatures({ cards: false, assistant: false, support: false });
      renderApp('/more');
      await screen.findByTestId('more-list');
      expect(screen.queryByTestId('tab-cards')).toBeNull();
      expect(screen.getByTestId('tab-accounts')).toBeInTheDocument();
      expect(screen.queryByTestId('assistant-open')).toBeNull();
      expect(screen.queryByTestId('more-support')).toBeNull();
      expect(screen.getByTestId('more-documents')).toBeInTheDocument();
    } finally {
      undo();
    }
  });

  it('AC_R6_9 the command search offers neither the pages of an off feature nor the assistant', async () => {
    setFeatures({ cards: false, assistant: false, scheduled_payments: false });
    renderApp('/');
    await home();
    await userEvent.keyboard('{Control>}k{/Control}');
    const list = await screen.findByRole('listbox');
    const ids = Array.from(list.querySelectorAll('[role="option"]')).map((o) => o.id);
    expect(ids.some((id) => id.endsWith('screen-accounts'))).toBe(true);
    expect(ids.some((id) => id.endsWith('screen-cards'))).toBe(false);
    expect(ids.some((id) => id.endsWith('screen-assistant'))).toBe(false);
    expect(ids.some((id) => id.endsWith('screen-payments-scheduled'))).toBe(false);
  });
});
