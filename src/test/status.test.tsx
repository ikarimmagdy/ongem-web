import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { setLocale } from '../i18n';
import { STATUS_CATALOG } from '../status/catalog';
import { StatusBadge, type StatusBadgeProps } from '../status/StatusBadge';
import { asPhone } from './render';

/** Production readiness part 2: statuses that explain themselves, the catalog and the motion rules. */

const root = process.cwd();
const seed = (region: string) =>
  new Map(
    (
      JSON.parse(readFileSync(join(root, 'content-seed', region, 'web_app.json'), 'utf8')) as {
        entries: Array<{ key: string; en: string; ar: string }>;
      }
    ).entries.map((e) => [e.key, e]),
  );

const badge = (p: StatusBadgeProps) =>
  render(
    <MemoryRouter>
      <p>
        <StatusBadge {...p} />
      </p>
      <button type="button">elsewhere</button>
    </MemoryRouter>,
  );

describe('status catalog', () => {
  it('STATUS_catalog_complete_in_both_languages_and_regions', () => {
    for (const region of ['us', 'ae']) {
      const s = seed(region);
      const need = (k: string) => {
        const e = s.get(k);
        expect(e, `${region} ${k}`).toBeDefined();
        expect(e!.en.trim(), `${region} ${k} en`).not.toBe('');
        expect(e!.ar.trim(), `${region} ${k} ar`).not.toBe('');
        expect(`${e!.en} ${e!.ar}`, `${region} ${k} dashes`).not.toMatch(/—|–|--/);
      };
      for (const k of [
        'info_button',
        'heading.meaning',
        'heading.waiting_on',
        'heading.next',
        'heading.next_action',
      ])
        need(`app.status.${k}`);
      for (const [domain, states] of Object.entries(STATUS_CATALOG))
        for (const [state, def] of Object.entries(states)) {
          const base = `app.status.${domain}.${state.toLowerCase()}`;
          need(`${base}.label`);
          need(`${base}.meaning`);
          need(`${base}.next`);
          if (def.action) need(`${base}.action`);
          if (def.waitingOn) need(`app.status.waiting_on.${def.waitingOn}`);
          if (def.kind === 'action') expect(def.action, `${domain}.${state} has a next action`).toBeDefined();
        }
    }
  });

  it('STATUS_catalog_covers_every_founder_domain', () => {
    expect(Object.keys(STATUS_CATALOG)).toEqual(
      expect.arrayContaining([
        'application',
        'onboarding_step',
        'identity',
        'document',
        'document_request',
        'account',
        'payment',
        'movement',
        'recipient',
        'card',
        'ticket',
        'subscription',
        'invoice',
        'invitation',
      ]),
    );
  });

  it('STATUS_recipient_words_never_show_screening_internals_UX_C_13', () => {
    const s = seed('us');
    for (const state of Object.keys(STATUS_CATALOG.recipient!))
      for (const part of ['label', 'meaning', 'next'])
        expect(s.get(`app.status.recipient.${state.toLowerCase()}.${part}`)!.en).not.toMatch(
          /screen|sanction|watchlist|ofac|aml|match/i,
        );
  });

  it('STATUS_founder_catalog_export_matches_the_catalog', async () => {
    const { buildFounderCatalog } = await import('../../scripts/status-catalog.mjs');
    const out = buildFounderCatalog(root);
    expect(out.statuses.length).toBe(
      Object.values(STATUS_CATALOG).reduce((n, states) => n + Object.keys(states).length, 0),
    );
    const pay = out.statuses.find((x: { key: string }) => x.key === 'payment.PENDING_APPROVAL');
    expect(pay).toMatchObject({ kind: 'waiting', waitingOn: 'other_person' });
    expect(pay.label.en).toBe('Waiting for approval');
    expect(pay.meaning.ar).not.toBe('');
  });
});

describe('StatusBadge', () => {
  afterEach(async () => {
    await setLocale('en');
  });

  it('STATUS_kinds_waiting_action_done_failed', () => {
    const { container } = badge({ domain: 'payment', state: 'SUBMITTED' });
    expect(container.querySelector('[data-status-kind="waiting"]')).not.toBeNull();
    badge({ domain: 'application', state: 'MORE_INFO' });
    expect(screen.getByText('Next: Send the documents')).toBeInTheDocument();
    expect(document.querySelector('[data-status-kind="action"]')).not.toBeNull();
    badge({ domain: 'payment', state: 'SETTLED' });
    expect(document.querySelector('[data-status-kind="done"]')).not.toBeNull();
    badge({ domain: 'payment', state: 'RETURNED' });
    expect(document.querySelector('[data-status-kind="failed"]')).not.toBeNull();
  });

  it('STATUS_unknown_state_is_a_plain_label', () => {
    badge({ domain: 'payment', state: 'SOMETHING_NEW', label: 'Something new' });
    expect(screen.getByText('Something new')).toBeInTheDocument();
    expect(screen.queryByTestId('status-info')).toBeNull();
  });

  it('STATUS_popover_keyboard_escape_returns_focus', async () => {
    badge({ domain: 'payment', state: 'PENDING_APPROVAL' });
    const mark = screen.getByRole('button', { name: 'What does this status mean?' });
    expect(mark).toHaveAttribute('aria-expanded', 'false');
    mark.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog');
    expect(mark).toHaveAttribute('aria-expanded', 'true');
    expect(dialog).toHaveFocus();
    expect(within(dialog).getByText('What this means')).toBeInTheDocument();
    expect(
      within(dialog).getByText('A second person in your company has to approve this payment.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByTestId('status-waiting-on')).toHaveTextContent('Another person');
    expect(within(dialog).getByText('What happens next')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mark).toHaveFocus();
  });

  it('STATUS_popover_outside_click_closes_and_action_links', async () => {
    badge({ domain: 'application', state: 'MORE_INFO' });
    await userEvent.click(screen.getByTestId('status-info'));
    expect(screen.getByTestId('status-action')).toHaveAttribute('href', '/onboarding/documents');
    fireEvent.pointerDown(screen.getByText('elsewhere'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('STATUS_close_button_returns_focus', async () => {
    badge({ domain: 'ticket', state: 'RESOLVED' });
    await userEvent.click(screen.getByTestId('status-info'));
    await userEvent.click(screen.getByTestId('status-close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('status-info')).toHaveFocus();
  });

  it('STATUS_bottom_sheet_on_phone_width', async () => {
    const undo = asPhone();
    try {
      badge({ domain: 'card', state: 'PENDING' });
      await userEvent.click(screen.getByTestId('status-info'));
      expect(screen.getByTestId('status-sheet')).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toHaveClass('fw-explainer--sheet');
    } finally {
      undo();
    }
  });

  it('STATUS_arabic_words_and_mark_name', async () => {
    await act(() => setLocale('ar'));
    badge({ domain: 'payment', state: 'SETTLED' });
    expect(screen.getByRole('button', { name: 'ما معنى هذه الحالة؟' })).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('status-info'));
    expect(screen.getByText('ما معنى ذلك')).toBeInTheDocument();
  });

  it('STATUS_no_explainer_inside_a_link', () => {
    badge({ domain: 'payment', state: 'SUBMITTED', explain: false });
    expect(screen.queryByTestId('status-info')).toBeNull();
  });
});

describe('motion', () => {
  const motion = readFileSync(join(root, 'src/motion.css'), 'utf8');
  const status = readFileSync(join(root, 'src/status/status.css'), 'utf8');

  it('MOTION_tokens_120_200_320_standard_easing', () => {
    expect(motion).toMatch(/--motion-fast: 120ms/);
    expect(motion).toMatch(/--motion-base: 200ms/);
    expect(motion).toMatch(/--motion-slow: 320ms/);
    expect(motion).toMatch(/--motion-ease: cubic-bezier\(0\.2, 0, 0, 1\)/);
  });

  it('MOTION_reduced_motion_stops_everything_and_the_waiting_dot', () => {
    const reduced = motion.slice(motion.indexOf('@media (prefers-reduced-motion: reduce)'));
    for (const token of ['--motion-fast', '--motion-base', '--motion-slow', '--motion-stagger'])
      expect(reduced).toMatch(new RegExp(`${token}: 0ms`));
    expect(reduced).toMatch(/\.fw-status--waiting \.og-chip__dot/);
    expect(reduced).toMatch(/\.fw-status--action \.og-chip/);
    expect(reduced).toMatch(/\.fw-page/);
    expect(reduced).toMatch(/animation: none/);
  });

  it('MOTION_never_bouncy_and_every_duration_is_a_token', () => {
    for (const css of [motion, status]) {
      expect(css).not.toMatch(/cubic-bezier\([^)]*-\d|cubic-bezier\([^)]*1\.[1-9]/);
      const durations = css.replace(/--motion-[a-z]+: \d+ms;/g, '').match(/\b\d+(\.\d+)?m?s\b/g) ?? [];
      expect(durations.filter((d) => d !== '1.8s')).toEqual([]);
    }
  });
});
