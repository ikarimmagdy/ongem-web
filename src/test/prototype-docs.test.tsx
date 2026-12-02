import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { t } from '../i18n';
import { asPhone, renderApp } from './render';

/** Prototype match v2 (2026-12-03): Statements, Help, Open an account and More laid out as the OnGem Web App Prototype. */
describe('prototype match: documents, help, onboarding, more', () => {
  it('PM_DOCS_1 each account is its own panel of monthly statements, and a statement reads as a page with its totals', async () => {
    renderApp('/documents');
    const panel = await screen.findByTestId('documents-account-acc_demo_ops');
    expect(within(panel).getByRole('heading', { level: 3 })).toHaveTextContent('Operating');
    const row = await within(panel).findByTestId('documents-statement-acc_demo_ops-2026-09');
    expect(row).toHaveTextContent(t('app.documents.monthly'));
    await userEvent.click(row);
    const view = await screen.findByTestId('statement-view');
    for (const k of [
      'app.accounts.opening_balance',
      'app.documents.money_in',
      'app.documents.money_out',
      'app.accounts.closing_balance',
    ])
      expect(view).toHaveTextContent(t(k));
    expect(within(view).getByRole('table')).toBeInTheDocument();
  });

  it('PM_HELP_1 Help leads with a search over the questions, topics that filter them, and says when nothing matches', async () => {
    renderApp('/support');
    const search = await screen.findByTestId('help-search');
    expect(search).toHaveAccessibleName(t('app.support.search_label'));
    const all = within(await screen.findByTestId('help-questions')).getAllByRole('group').length;
    await userEvent.click(screen.getByTestId('help-topic-payments'));
    expect(screen.getByTestId('help-topic-payments')).toHaveAttribute('aria-pressed', 'true');
    const payments = within(screen.getByTestId('help-questions')).getAllByRole('group').length;
    expect(payments).toBeGreaterThan(0);
    expect(payments).toBeLessThan(all);
    await userEvent.click(screen.getByRole('button', { name: t('app.support.show_all') }));
    await userEvent.type(search, 'zzqx no such words');
    expect(screen.getByTestId('help-no-match')).toBeInTheDocument();
  });

  it('PM_HELP_2 Help lists the conversations, and Start a conversation opens the request form', async () => {
    renderApp('/support');
    const list = await screen.findByTestId('tickets-list');
    expect(within(list).getByTestId('ticket-tkt_demo_1')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('help-start'));
    expect(await screen.findByTestId('ticket-form')).toBeInTheDocument();
  });

  it('PM_OB_1 the application shows the company and its steps in the hero, the current step marked, and what is asked for', async () => {
    renderApp('/onboarding');
    expect(await screen.findByRole('heading', { name: 'Northwind Labs LLC' })).toBeInTheDocument();
    const steps = screen.getByTestId('application-steps');
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByTestId('application-step-owners')).toHaveAttribute('aria-current', 'step');
    const asks = screen.getByTestId('application-asks');
    expect(within(asks).getByRole('progressbar')).toHaveAttribute('aria-valuenow');
    expect(within(asks).getByTestId('application-ask-owner-own_demo_dana')).toHaveTextContent(
      t('app.onboarding.ask_owner', { name: 'Dana Rivera' }),
    );
  });

  it('PM_MORE_1 More lists the menu entries with their icons, and sign out in its own panel', async () => {
    const undo = asPhone();
    try {
      renderApp('/more');
      const list = await screen.findByTestId('more-list');
      for (const link of within(list).getAllByRole('link'))
        expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(screen.getByTestId('more-sign-out').closest('.fw-more-panel')).not.toBeNull();
    } finally {
      undo();
    }
  });
});
