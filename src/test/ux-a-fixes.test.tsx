import { render, screen, within } from '@testing-library/react';
import { ErrorBoundary } from '../lib/ErrorBoundary';
import userEvent from '@testing-library/user-event';
import { renderApp } from './render';

/** Production readiness audit 4 Dec 2026, part A (founder web): one test or more per fixed finding. */

function withLocale(lang: string) {
  const langs = Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages');
  Object.defineProperty(navigator, 'languages', { configurable: true, get: () => [lang] });
  return () => {
    delete (navigator as unknown as Record<string, unknown>).languages;
    if (langs) Object.defineProperty(Navigator.prototype, 'languages', langs);
  };
}

describe('UX-A-02 amount fields (G-163)', () => {
  it('UX_A_02_dot_locale_refuses_a_decimal_comma_and_echoes_what_is_sent', async () => {
    const undo = withLocale('en-US');
    try {
      renderApp('/payments/new');
      const amount = await screen.findByTestId('payment-amount');
      await userEvent.type(amount, '12,50');
      expect(await screen.findByText(/cannot tell which mark starts the decimals/)).toBeInTheDocument();
      expect(screen.queryByTestId('amount-echo')).toBeNull();
      await userEvent.clear(amount);
      await userEvent.type(amount, '1,250.50');
      expect(await screen.findByTestId('amount-echo')).toHaveTextContent('Reads as US$1,250.50');
    } finally {
      undo();
    }
  });

  it('UX_A_02_comma_locale_reads_the_comma_as_decimals', async () => {
    const undo = withLocale('de-DE');
    try {
      renderApp('/payments/new');
      const amount = await screen.findByTestId('payment-amount');
      await userEvent.type(amount, '12,50');
      expect(await screen.findByTestId('amount-echo')).toHaveTextContent('Reads as US$12.50');
    } finally {
      undo();
    }
  });
});

describe('UX-A-30 labelled amount fields (G-278)', () => {
  it('UX_A_30_schedule_amount_has_a_name', async () => {
    renderApp('/payments/schedules');
    const form = await screen.findByTestId('schedule-amount');
    expect(form.id).not.toBe('');
    expect(document.querySelector(`label[for="${form.id}"]`)).not.toBeNull();
    const send = within(document.body);
    expect(send.getByTestId('schedule-amount')).toHaveAccessibleName();
  });
});

describe('UX-A-21 a render error keeps the page (G-269)', () => {
  function Boom(): JSX.Element {
    throw new Error('boom');
  }

  it('UX_A_21_screen_error_shows_reload_and_support_and_resets_on_a_new_path', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { rerender } = render(
        <ErrorBoundary resetKey="/a" support={<a href="/support/new">support</a>}>
          <Boom />
        </ErrorBoundary>,
      );
      expect(screen.getByTestId('screen-error')).toHaveTextContent('This page could not be shown');
      expect(screen.getByTestId('screen-error-reload')).toBeInTheDocument();
      expect(screen.getByText('support')).toBeInTheDocument();
      rerender(
        <ErrorBoundary resetKey="/b">
          <p>fine</p>
        </ErrorBoundary>,
      );
      expect(screen.getByText('fine')).toBeInTheDocument();
    } finally {
      quiet.mockRestore();
    }
  });
});
