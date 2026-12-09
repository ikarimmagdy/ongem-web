import { ACCEPTANCE_ENABLED } from './acceptance/api';
import { t } from './i18n/store';
import { brand } from './lib/brand';

export interface NavEntry {
  to: string;
  id: string;
  end?: boolean;
  readonly label: string;
}

/** `key` names the content key when it is not `app.nav.<id>` (the side menu's Overview and Statements). */
const withLabel = (n: { to: string; id: string; end?: boolean; key?: string }): NavEntry => ({
  to: n.to,
  id: n.id,
  ...(n.end ? { end: true } : {}),
  get label() {
    return t(n.key ?? `app.nav.${n.id}`);
  },
});

/**
 * The screens of the side menu and the command search (OG-035 R8, design system 1.0.0 founder overview); `id` names the
 * content key `app.nav.<id>` unless `key` says otherwise. Support is the side menu's help card, not an entry.
 */
export const NAV: NavEntry[] = [
  // UX-A-16 (G-264): one name per screen, the founder app's: Home and Documents.
  { to: '/', id: 'home', end: true },
  { to: '/accounts', id: 'accounts' },
  { to: '/payments', id: 'payments' },
  // OG-039 Get paid: only in a build with payment acceptance on (VITE_ACCEPTANCE_ENABLED, never AE).
  ...(ACCEPTANCE_ENABLED ? [{ to: '/get-paid', id: 'get_paid' }] : []),
  { to: '/cards', id: 'cards' },
  // OG-022 T33: the UAE bank's term deposits and bill payments, while the brand has them on.
  { to: '/deposits', id: 'deposits' },
  { to: '/bills', id: 'bills' },
  // OG-054: only while the company holds accounts in more than one currency (`useFxFeatures().convert`).
  { to: '/payments/convert', id: 'exchange' },
  // OG-087: shown only while the company's spend programme is ACTIVE (the shell asks GET /v1/spend/program).
  { to: '/spend', id: 'spend' },
  { to: '/team', id: 'team' },
  { to: '/documents', id: 'documents' },
  { to: '/payments/recipients', id: 'recipients' },
  // OG-106: shown only while the brand sells plans (the shell asks GET /v1/subscription).
  { to: '/settings/plan', id: 'plan' },
  { to: '/support', id: 'support' },
  // `end`, so Settings is not marked while Plan and billing (under /settings) is open.
  { to: '/settings', id: 'settings', end: true },
].map(withLabel);

/** OG-087: the entries an EMPLOYEE sees (their card, expenses and receipts, and their settings), nothing else. */
export const EMPLOYEE_NAV = new Set(['spend', 'settings']);

/** OG-087: the phone tab bar for an EMPLOYEE. */
export const EMPLOYEE_TABS: NavEntry[] = [
  { to: '/spend/me', id: 'my_card', end: true },
  { to: '/spend/me/expenses', id: 'my_expenses' },
  { to: '/spend/me/receipts', id: 'my_receipts' },
  { to: '/more', id: 'more' },
].map(withLabel);

/** The side menu (founder overview design): the screens, then a divider and the company's own settings. */
export const NAV_GROUPS: { id: string | null; ids: string[] }[] = [
  {
    id: null,
    ids: [
      'home',
      'accounts',
      'payments',
      'get_paid',
      'cards',
      'deposits',
      'bills',
      'exchange',
      'spend',
      'team',
      'documents',
      'recipients',
    ],
  },
  { id: null, ids: ['plan', 'settings'] },
];

/** The phone tab bar (OG-035 R8): Pay sits in the centre and opens Send. */
export const PHONE_TABS: NavEntry[] = [
  { to: '/', id: 'home', end: true },
  { to: '/accounts', id: 'accounts' },
  { to: '/payments/new', id: 'pay' },
  { to: '/cards', id: 'cards' },
  { to: '/more', id: 'more' },
].map(withLabel);

/** What More lists on a phone (OG-035 R8), before Sign out. */
export const MORE: NavEntry[] = [
  ...(ACCEPTANCE_ENABLED ? [{ to: '/get-paid', id: 'get_paid' }] : []),
  { to: '/deposits', id: 'deposits' },
  { to: '/bills', id: 'bills' },
  { to: '/spend', id: 'spend' },
  { to: '/support', id: 'support' },
  { to: '/team', id: 'team' },
  { to: '/documents', id: 'documents' },
  { to: '/settings/plan', id: 'plan' },
  { to: '/settings', id: 'settings', end: true },
  { to: '/notifications', id: 'notifications' },
].map(withLabel);

/** The page name for the browser tab, by route (WCAG 2.4.2); content keys `app.nav.title.<page>`. */
const TITLES: [RegExp, string][] = [
  [/^\/$/, 'home'],
  [/^\/accounts/, 'accounts'],
  [/^\/payments\/new/, 'new_payment'],
  [/^\/payments\/top-up/, 'add_money'],
  [/^\/payments\/schedules/, 'schedules'],
  [/^\/payments\/recipients/, 'recipients'],
  [/^\/payments\/approvals/, 'approvals'],
  [/^\/payments\/convert/, 'convert'],
  [/^\/payments\/abroad/, 'abroad'],
  [/^\/payments\/(international|movements)/, 'international'],
  [/^\/payments/, 'payments'],
  [/^\/recipients/, 'recipients'],
  [/^\/get-paid/, 'get_paid'],
  [/^\/cards/, 'cards'],
  [/^\/deposits/, 'deposits'],
  [/^\/bills/, 'bills'],
  [/^\/second-bank/, 'second_bank'],
  [/^\/spend\/me/, 'my_spend'],
  [/^\/spend/, 'spend'],
  [/^\/team/, 'team'],
  [/^\/documents/, 'documents'],
  [/^\/more/, 'more'],
  [/^\/onboarding/, 'onboarding'],
  [/^\/support\/new/, 'new_request'],
  [/^\/support/, 'support'],
  [/^\/settings\/plan/, 'plan'],
  [/^\/settings/, 'settings'],
  [/^\/notifications/, 'notifications'],
];

export function pageTitle(pathname: string): string {
  const page = TITLES.find(([re]) => re.test(pathname))?.[1];
  return page ? t(`app.nav.title.${page}`) : brand().names.product;
}
