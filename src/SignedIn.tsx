import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router-dom';
import { InviteScreen } from './screens/Invite';
import {
  AppShell,
  AvatarMenu,
  Button,
  HelpCard,
  Icon,
  MenuEntry,
  MenuPopover,
  Notice,
  StatusPill,
  type NavGroup,
} from '@ongem/design-system';
import { Skeleton } from './lib/ui';
import { ErrorBoundary } from './lib/ErrorBoundary';
import { setCurrencies } from './lib/currencies';
import { useAsync } from './lib/useAsync';
import { ApiError, errorText } from './api/errors';
import { Permission } from './api/client';
import { human } from './screens/common';
import { CompanySwitcher } from './CompanySwitcher';
import {
  companyState,
  currentMembership,
  lastCompany,
  loadCompanies,
  loadMyInvites,
  switchable,
} from './lib/company';
import { AccountsScreen } from './screens/Accounts';
import { AccountClosureScreen } from './screens/AccountClosure';
import { CardsScreen } from './screens/Cards';
import { HomeScreen } from './screens/Home';
import { OnboardingScreen } from './screens/Onboarding';
import { RecordScreen } from './uae/Record';
import { DepositsScreen } from './uae/Deposits';
import { BillsScreen } from './uae/Bills';
import { SecondBankScreen } from './uae/SecondBank';
import { PaymentsScreen } from './screens/Payments';
import { LastSignIn, SettingsScreen } from './screens/Settings';
import { SupportScreen } from './screens/Support';
import { NoticeBell, NotificationsScreen } from './screens/Notifications';
import { useSession } from './session';
import { AssistantWidget } from './assistant/AssistantWidget';
import { DraftProvider } from './assistant/drafts';
import { AssistantProvider, useAssistantControl } from './assistant/control';
import { CommandSearch } from './CommandSearch';
import { useWide } from './lib/useWide';
import { useAppearance } from './lib/appearance';
import { TeamScreen } from './screens/Team';
import { DocumentsScreen } from './screens/Documents';
import { MoreScreen } from './screens/More';
import { useRecordingSettings } from './recording/privacy';
import { ConsentGate, useRecordingChoice } from './screens/SignUpConsent';
import { EMPLOYEE_TABS, MORE, NAV, NAV_GROUPS, PHONE_TABS, pageTitle, type NavEntry } from './nav';
import { useFxFeatures } from './screens/fxCommon';
import { navShown, SpendAccessProvider, useSpendAccess } from './spend/access';
import { SpendScreen } from './spend/SpendScreen';
import { PlanScreen } from './plans/PlanScreen';
import { PlanGate, PlanLoader, UpgradePrompt } from './plans/UpgradePrompt';
import { navNeedsUpgrade, usePlan } from './plans/state';
import { ACCEPTANCE_ENABLED } from './acceptance/api';
import { t, tn, useContent } from './i18n';
import { DemoBar } from './public/DemoBar';
import { IdleLogout } from './auth/IdleLogout';
import { useBrandConfig } from './lib/brand';
import { featureOn, navOn, pathOn, useFeatures } from './lib/features';
import './app-shell.css';
import { setPageTitle } from './lib/title';

/** Every route names its page in the browser tab (WCAG 2.4.2, UI review 2026-11-07). */
function usePageTitle() {
  const { pathname } = useLocation();
  const locale = useContent();
  const { id: brandId } = useBrandConfig();
  useEffect(() => {
    setPageTitle(t('app.nav.document_title', { page: pageTitle(pathname) }));
  }, [pathname, locale, brandId]);
}

/** OG-040: where the page sits: its section (a link back) and the page itself, above the page on a wide screen. */
function Crumbs({ pathname }: { pathname: string }) {
  const here = pageTitle(pathname);
  const section = NAV.find((n) => n.to !== '/' && pathname.startsWith(`${n.to}/`));
  const parent = section ? pageTitle(section.to) : null;
  return (
    <nav className="fw-crumbs" aria-label={t('app.shell.breadcrumb')}>
      <ol>
        {section && parent && parent !== here && (
          <li>
            <Link to={section.to}>{parent}</Link>
          </li>
        )}
        <li>
          <span className="fw-topbar__title" data-testid="top-title" aria-current="page">
            {here}
          </span>
        </li>
      </ol>
    </nav>
  );
}

/** OG-055: the recorder and rrweb load only when screen recording is on; off, neither is fetched. */
const Recorder = lazy(() => import('./recording/Recorder').then((m) => ({ default: m.Recorder })));

/** OG-039: the Get paid screen and the processor's elements load only when the build turns acceptance on. */
const GetPaidScreen = lazy(() => import('./acceptance/GetPaid').then((m) => ({ default: m.GetPaidScreen })));
const GetPaidCheckoutScreen = lazy(() =>
  import('./acceptance/GetPaid').then((m) => ({ default: m.GetPaidCheckoutScreen })),
);

/** The side menu's line icons: the design system's by name, and the app's own for its extra entries. */
const NAV_ICON: Record<string, string> = {
  home: 'home',
  accounts: 'bank',
  payments: 'payments',
  get_paid: 'get_paid',
  cards: 'cards',
  deposits: 'deposits',
  bills: 'bills',
  exchange: 'exchange',
  spend: 'spend',
  team: 'team',
  documents: 'statements',
  recipients: 'recipients',
  plan: 'plan',
  settings: 'settings',
};

/** The app's own icons (SVG path data, 24 by 24) for entries the design system has none for. */
const APP_ICONS: Record<string, string> = {
  get_paid: 'M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8', // content-check: ignore (SVG path)
  spend: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3', // content-check: ignore (SVG path)
  deposits: 'M4 9h16M5 9v9M19 9v9M9.5 9v9M14.5 9v9M3 20h18M12 3l9 4H3z', // content-check: ignore (SVG path)
  bills: 'M7 3h10v18l-2.5-1.5L12 21l-2.5-1.5L7 21zM10 8h4M10 12h4M10 16h2', // content-check: ignore (SVG path)
  plan: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z', // content-check: ignore (SVG path)
  move: 'M5 8h14l-3.5-3.5M19 16H5l3.5 3.5', // content-check: ignore (SVG path)
  receive: 'M17 7 7 17M15 17H7V9', // content-check: ignore (SVG path)
  plus: 'M12 5v14M5 12h14', // content-check: ignore (SVG path)
  logout: 'M14 4.5h4A1.5 1.5 0 0 1 19.5 6v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 8l-4 4 4 4M6 12h9.5', // content-check: ignore (SVG path)
};

/** One glyph per phone tab; Pay is the centre tab, drawn larger (OG-035 R8). */
const TAB_ICON: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', // content-check: ignore (SVG path)
  accounts: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z', // content-check: ignore (SVG path)
  pay: 'M12 5v14M5 12h14', // content-check: ignore (SVG path)
  cards: 'M3 6h18v12H3zM3 10h18', // content-check: ignore (SVG path)
  more: 'M5 12h.01M12 12h.01M19 12h.01', // content-check: ignore (SVG path)
  assistant: 'M4 5h16v11H9l-5 4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01', // content-check: ignore (SVG path)
  my_card: 'M3 6h18v12H3zM3 10h18', // content-check: ignore (SVG path)
  my_expenses: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', // content-check: ignore (SVG path)
  my_receipts: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13l2 2 4-4', // content-check: ignore (SVG path)
};

function Shell({ children, recording }: { children: ReactNode; recording: string | null }) {
  const {
    api,
    homeApi,
    mode,
    setRole,
    leave,
    companyId,
    switchCompany,
    setCompanies,
    setCompanyState,
    setCurrentCompanyId,
    setCompanyPermissions,
    can,
    role,
  } = useSession();
  const navigate = useNavigate();
  const wide = useWide();
  const { pathname } = useLocation();
  const spend = useSpendAccess();
  // More stays marked while one of its screens is open on a phone.
  const inMore =
    MORE.some((m) => navShown(m.id, spend) && pathname.startsWith(m.to)) &&
    !(spend.employeeOnly && pathname.startsWith('/spend'));
  // OG-101: rendered again when the brand's flags arrive; a tab of a feature that is off is left out.
  const flags = useFeatures();
  // OG-106: rendered again when the company's subscription arrives (the Plan and billing entry, the upgrade marks).
  const { subscription } = usePlan();
  const tabs = (spend.employeeOnly ? EMPLOYEE_TABS : PHONE_TABS).filter((n) => navOn(n.id, flags));
  const assistant = useAssistantControl();
  usePageTitle();
  // FA-030: a System appearance follows the device on every screen.
  useAppearance();
  const me = useAsync(() => api.me(), [api]);
  // OG-054: amounts are formatted with the API's minor units; the screens render again once the table is in.
  const [, setCurrenciesIn] = useState(0);
  useEffect(() => {
    let alive = true;
    if (typeof api.currencies !== 'function') return;
    api.currencies().then(
      (items) => {
        if (!alive) return;
        setCurrencies(items);
        setCurrenciesIn((x) => x + 1);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api]);
  // OG-023 R12: the switcher lists the person's companies in every region, each asked with the same sign-in.
  const [joined, setJoined] = useState(0);
  const all = useAsync(() => loadCompanies(homeApi), [homeApi, joined]);
  const person = me.status === 'success' ? me.data : null;
  const found = currentMembership(person);
  const merged = all.status === 'success' ? all.data.items : null;
  const membership = found && {
    ...(merged?.find((m) => m.companyId === found.companyId) ?? {}),
    ...found,
    region: api.region,
  };
  const companies =
    merged && merged.length ? merged : switchable(person).map((m) => ({ ...m, region: api.region }));
  const partial = all.status === 'success' && all.data.partial;
  const state = companyState(membership);
  useEffect(() => {
    if (me.status === 'success') setRole(membership?.role ?? null);
  }, [me.status, membership?.role, setRole]);
  useEffect(() => {
    if (me.status === 'success') setCompanyState(state);
  }, [me.status, state, setCompanyState]);
  // OG-023: what the person may do in this company, as GET /v1/me says (the role decides for an older API).
  const allowed = found?.permissions;
  useEffect(() => {
    if (me.status === 'success') setCompanyPermissions(allowed ?? null);
  }, [me.status, allowed, setCompanyPermissions]);
  // OG-023 4.5: invitations waiting for this person, shown in the switcher as Accept invite rows.
  const invites = useAsync(
    () =>
      all.status === 'success'
        ? loadMyInvites(
            homeApi,
            all.data.items.map((m) => m.region),
          )
        : Promise.resolve([]),
    [homeApi, all.status, joined],
  );
  // OG-023 open question 2: the last company the person picked opens again while it is still theirs.
  useEffect(() => {
    if (mode !== 'live' || companyId || !person || all.status !== 'success') return;
    const last = lastCompany(person.personId);
    const m = last && all.data.items.find((x) => x.companyId === last.companyId);
    if (m && m.companyId !== all.data.defaultCompanyId) switchCompany(m.companyId, m.region ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, all.status, person?.personId]);
  useEffect(() => {
    if (me.status === 'success') setCurrentCompanyId(membership?.companyId ?? null);
  }, [me.status, membership?.companyId, setCurrentCompanyId]);
  useEffect(() => {
    if (merged) setCompanies(merged);
  }, [merged, setCompanies]);
  // A company the person was removed from since they picked it: back to the default company.
  const notMember =
    me.status === 'error' && me.error instanceof ApiError && me.error.code === 'company_not_member';
  useEffect(() => {
    if (notMember && companyId) switchCompany(null);
  }, [notMember, companyId, switchCompany]);
  const pick = (id: string, region: string | null) => {
    switchCompany(id, region);
    navigate('/');
  };
  // OG-035 R1: the company shows once, as the switcher: the company card at the top of the side menu, or the top bar on
  // a phone.
  const switcher = (card: boolean) => (
    <CompanySwitcher
      companies={companies}
      current={membership}
      onPick={pick}
      partial={partial}
      card={card}
      invites={invites.status === 'success' ? invites.data : []}
      onAccept={async (invite) => {
        const client =
          invite.region && invite.region !== homeApi.region ? homeApi.forRegion(invite.region) : homeApi;
        const joinedTo = await (client ?? homeApi).acceptMyInvite(invite.id);
        setJoined((x) => x + 1);
        pick(joinedTo.companyId, invite.region ?? null);
      }}
    />
  );
  const ready = me.status === 'success';
  const assistantOn = ready && !wide && featureOn('assistant', flags) && !spend.employeeOnly;
  // OG-035 R9: the top bar's search field and Cmd K (Ctrl K) open the command search once the person is known, never
  // over another dialog (FA-033: a step-up confirmation keeps the keyboard).
  const [search, setSearch] = useState(false);
  const openSearch = useCallback(() => {
    if (!document.querySelector('[aria-modal="true"]')) setSearch(true);
  }, []);
  const closeSearch = useCallback(() => setSearch(false), []);
  // OG-054: Currency exchange is an entry only while the company holds more than one currency; asked once the role is
  // known, so an employee's shell reads no accounts (OG-087).
  const fx = useFxFeatures(
    0,
    ready && role !== null && role === (membership?.role ?? null) && !spend.employeeOnly,
  );
  // UX-A-28 (G-276): the badge marks the demo only; a founder signed in for real sees no internal word such as "Live".
  const demoBadge =
    mode === 'demo' ? (
      <span className="og-env og-env--mock" data-testid="env-badge">
        {t('app.shell.env_demo')}
      </span>
    ) : null;
  // OG-040: a count on the entries that hold a queue: payments waiting for this person's approval, open support requests.
  const section = pathname.split('/')[1] ?? '';
  const approver = can(Permission.PAYMENT_APPROVE);
  const approvals = useAsync(
    () => (approver ? api.payments(null, 100).catch(() => null) : Promise.resolve(null)),
    [api, approver, section],
  );
  const supportOn = featureOn('support', flags) && !spend.employeeOnly;
  const tickets = useAsync(
    () => (supportOn ? api.tickets().catch(() => []) : Promise.resolve([])),
    [api, section, supportOn],
  );
  const waiting =
    approvals.status === 'success' && approvals.data
      ? approvals.data.items.filter((p) => p.state === 'PENDING_APPROVAL' && p.approvalBy !== 'ONGEM').length
      : 0;
  const openRequests =
    tickets.status === 'success'
      ? tickets.data.filter((x) => !['RESOLVED', 'CLOSED'].includes(x.status.toUpperCase())).length
      : 0;
  const active = state === 'ACTIVE';
  const canPay = can(Permission.PAYMENT_CREATE) && active && !spend.employeeOnly;
  const moveItems = [
    canPay && (
      <MenuEntry
        key="send"
        testId="move-send"
        icon="send"
        title={t('app.home.send_money')}
        detail={t('app.shell.move_send_detail')}
        to="/payments/new"
      />
    ),
    canPay && fx.status === 'success' && fx.data.convert && (
      <MenuEntry
        key="exchange"
        testId="move-exchange"
        icon="exchange"
        title={t('app.home.exchange')}
        detail={t('app.shell.move_exchange_detail')}
        to="/payments/convert"
      />
    ),
    canPay && featureOn('add_money', flags) && (
      <MenuEntry
        key="add"
        testId="move-add"
        icon="plus"
        title={t('app.home.add_money')}
        detail={t('app.shell.move_add_detail')}
        to="/payments/top-up"
      />
    ),
    !spend.employeeOnly && (
      <MenuEntry
        key="receive"
        testId="move-receive"
        icon="receive"
        title={t('app.shell.move_receive')}
        detail={t('app.shell.move_receive_detail')}
        to="/accounts"
      />
    ),
  ].filter(Boolean);
  const personName =
    [person?.legalFirstName, person?.legalLastName].filter(Boolean).join(' ') || person?.email || '';
  const byId = new Map(NAV.map((n) => [n.id, n]));
  const shown = (id: string) =>
    navShown(id, spend) && (id !== 'exchange' || (fx.status === 'success' && fx.data.convert));
  const groups: NavGroup[] = NAV_GROUPS.map((g) => ({
    label: '',
    items: g.ids
      .filter(shown)
      .map((id) => byId.get(id))
      .filter((n): n is NavEntry => !!n)
      .map((n) => ({
        to: n.to,
        end: n.end,
        icon: NAV_ICON[n.id],
        label: n.label,
        testId: `nav-${n.id}`,
        // OG-106: an entry outside the plan stays, marked Upgrade.
        ...(navNeedsUpgrade(n.id, subscription)
          ? {
              extra: <StatusPill tone="info">{t('app.plan.nav_upgrade')}</StatusPill>,
              extraLabel: t('app.plan.nav_upgrade'),
            }
          : {}),
        ...(n.id === 'payments' && waiting > 0 ? { count: waiting } : {}),
      })),
  })).filter((g) => g.items.length > 0);
  const help = supportOn ? (
    <div data-testid="side-help">
      <HelpCard
        title={t('app.shell.help_title')}
        detail={t('app.shell.help_text')}
        count={openRequests}
        countLabel={tn('app.shell.help_open', openRequests, { count: openRequests })}
        onClick={() => navigate('/support')}
      />
    </div>
  ) : null;
  return (
    <div className="fw-app" data-testid="shell">
      <IdleLogout />
      <AppShell
        variant="app"
        nav={groups}
        icons={APP_ICONS}
        searchPlaceholder={t('app.search.open')}
        // Walkthrough 12 Dec D3: always the command search (it opens once the person is known), never the shell's
        // screen-only jump, whose Enter cannot ask the assistant.
        onSearch={openSearch}
        sidebarHeader={
          wide ? (
            <div className="fw-side__company" data-testid="side-company">
              {switcher(true)}
            </div>
          ) : undefined
        }
        sidebarFooter={
          <div className="fw-side__foot">
            {help}
            {/* FA-055: which bank holds the money, in every signed-in screen (no bank name in the AE build). */}
            <p className="fw-side__disclosure" data-testid="side-disclosure">
              {t('app.shell.disclosure')}
            </p>
            <LastSignIn testId="side-last-sign-in" className="fw-side__disclosure" />
          </div>
        }
        topbarEnd={
          <>
            {/* OG-035 R1, RD-24: on a phone the company switcher sits in the top bar, Demo beside it, the bell. */}
            {!wide && (
              <span className="fw-topbar__company" data-testid="top-company">
                {switcher(false)}
              </span>
            )}
            {ready && wide && moveItems.length > 0 && (
              // Design v7: Move money in the top bar, a menu of the ways money moves that this person may use.
              <MenuPopover
                testId="move-money"
                buttonClassName="og-btn og-btn--primary og-btn--md fw-move"
                button={
                  <>
                    <Icon name="move" />
                    {t('app.shell.move_money')}
                  </>
                }
              >
                {moveItems}
              </MenuPopover>
            )}
            {demoBadge}
            {ready && <NoticeBell />}
            {ready && wide && (
              <AvatarMenu
                name={personName}
                detail={
                  membership ? [human(membership.role), person?.email].filter(Boolean).join(' · ') : undefined
                }
                items={[
                  {
                    label: t('app.nav.settings'),
                    detail: membership?.companyName,
                    icon: 'settings',
                    testId: 'profile-settings',
                    onSelect: () => navigate('/settings'),
                  },
                  {
                    label: t('app.nav.notifications'),
                    detail: t('app.shell.profile_notifications'),
                    icon: 'bell',
                    testId: 'profile-notifications',
                    onSelect: () => navigate('/notifications'),
                  },
                  ...(supportOn
                    ? [
                        {
                          label: t('app.shell.help_title'),
                          detail: t('app.shell.help_text'),
                          icon: 'help',
                          testId: 'profile-help',
                          onSelect: () => navigate('/support'),
                        },
                      ]
                    : []),
                  {
                    label: t('app.common.sign_out'),
                    icon: 'logout',
                    testId: 'profile-sign-out',
                    onSelect: leave,
                  },
                ]}
              />
            )}
          </>
        }
      >
        <DemoBar />
        {wide && pathname !== '/' && <Crumbs pathname={pathname} />}
        {/* OG-087: the screens wait for the role, so an employee never asks for Home's accounts. */}
        {me.status === 'loading' || (me.status === 'success' && role !== (membership?.role ?? null)) ? (
          <Skeleton label={t('app.shell.loading_company')} />
        ) : me.status === 'error' ? (
          <Notice
            status="failure"
            action={
              <span className="fw-actions">
                <Button variant="secondary" onClick={me.reload}>
                  {t('app.common.try_again')}
                </Button>
                <Button variant="ghost" onClick={leave}>
                  {t('app.common.sign_out')}
                </Button>
              </span>
            }
          >
            <span data-testid="me-error">{t('app.shell.company_error', { error: errorText(me.error) })}</span>
          </Notice>
        ) : (
          <>
            {state !== 'ACTIVE' && (
              <Notice status="info">
                <span data-testid="company-read-only">{t(`app.shell.read_only.${state.toLowerCase()}`)}</span>
              </Notice>
            )}
            {children}
          </>
        )}
        <nav aria-label={t('app.nav.tab_bar')} className="fw-bottom" data-testid="bottom-nav">
          <ul className="og-nav fw-bottom__list">
            {tabs.map((n) => (
              <li key={n.id}>
                <NavLink
                  to={n.to}
                  end={n.end || n.id === 'pay'}
                  data-testid={`tab-${n.id}`}
                  className={({ isActive }) =>
                    `og-nav__link fw-tab${n.id === 'pay' ? ' fw-tab--pay' : ''}${
                      isActive || (n.id === 'more' && inMore) ? ' is-active' : ''
                    }`
                  }
                >
                  <svg
                    aria-hidden="true"
                    className="fw-tab__icon"
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={n.id === 'more' ? 3 : 1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={TAB_ICON[n.id]} />
                  </svg>
                  <span className="fw-tab__label">{n.label}</span>
                </NavLink>
              </li>
            ))}
            {assistantOn && (
              // UX-A-22 (G-270): on a phone the assistant opens from the tab bar, so nothing floats over the page.
              <li>
                <button
                  type="button"
                  className={`og-nav__link fw-tab fw-tab--button${assistant.open ? ' is-active' : ''}`}
                  data-testid="assistant-open"
                  aria-label={t('app.assistant.fab_label')}
                  aria-expanded={assistant.open}
                  aria-controls="assistant-panel"
                  onClick={() => assistant.setOpen((x) => !x)}
                >
                  <svg
                    aria-hidden="true"
                    className="fw-tab__icon"
                    viewBox="0 0 24 24"
                    width="22"
                    height="22"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={TAB_ICON.assistant} />
                  </svg>
                  <span className="fw-tab__label">{t('app.assistant.title')}</span>
                </button>
              </li>
            )}
          </ul>
        </nav>
      </AppShell>
      {ready && <CommandSearch open={search} onClose={closeSearch} />}
      {ready && featureOn('assistant', flags) && (
        <AssistantWidget fab={false} recordingSessionId={recording} />
      )}
    </div>
  );
}

export default function SignedIn() {
  const { companyId } = useSession();
  const { search } = useLocation();
  if (new URLSearchParams(search).has('company')) return <LinkCompany />;
  return (
    <ConsentGate>
      <CompanyScope key={companyId ?? 'default'} />
    </ConsentGate>
  );
}

/**
 * OG-023 R14: a link that names its company (`?company=<id>`, from a notice) opens that company first, in its region,
 * when it is one of the person's; then the page itself, without the parameter. Any other id is ignored.
 */
function LinkCompany() {
  const { companyId, homeApi, switchCompany } = useSession();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(search);
  const wanted = params.get('company');
  params.delete('company');
  const rest = params.toString();
  useEffect(() => {
    let gone = false;
    const open = () =>
      !gone && navigate({ pathname, search: rest ? `?${rest}` : '', hash }, { replace: true });
    loadCompanies(homeApi)
      .then((c) => {
        if (gone) return;
        const m = c.items.find((x) => x.companyId === wanted);
        const here = companyId ?? c.defaultCompanyId;
        if (m && m.companyId !== here) switchCompany(m.companyId, m.region ?? null);
      })
      .catch(() => undefined)
      .finally(open);
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  return <Skeleton label={t('app.shell.opening_company')} />;
}

/** Everything under one company (G-69): a switch remounts it, so no screen, draft or recording outlives the company. */
function CompanyScope() {
  const [recording, setRecording] = useState<string | null>(null);
  const { enabled: recordingAllowed } = useRecordingSettings();
  // UX-A-03: the server allows recording and this founder chose it at sign-up.
  const recordingChosen = useRecordingChoice();
  const recordingOn = recordingAllowed && recordingChosen;
  return (
    <DraftProvider>
      <AssistantProvider>
        <SpendAccessProvider>
          <PlanLoader />
          <Shell recording={recording}>
            <UpgradePrompt />
            {recordingOn && (
              <Suspense fallback={null}>
                <Recorder onSession={setRecording} />
              </Suspense>
            )}
            <FeatureRoutes>
              <Route path="/" element={<HomeOrSpend />} />
              <Route path="/accounts" element={<AccountsScreen />} />
              <Route path="/accounts/:id" element={<AccountsScreen />} />
              <Route path="/accounts/:id/closure" element={<AccountClosureScreen />} />
              <Route path="/payments" element={<PaymentsScreen />} />
              <Route path="/payments/new" element={<PaymentsScreen />} />
              <Route path="/payments/top-up" element={<PaymentsScreen />} />
              <Route path="/payments/schedules" element={<PaymentsScreen />} />
              <Route path="/payments/recipients" element={<PaymentsScreen />} />
              <Route path="/payments/approvals" element={<PaymentsScreen />} />
              <Route path="/payments/staff-decisions" element={<PaymentsScreen />} />
              <Route path="/payments/international" element={<PaymentsScreen />} />
              <Route path="/payments/convert" element={<PaymentsScreen />} />
              <Route path="/payments/abroad" element={<PaymentsScreen />} />
              <Route path="/payments/movements/:movementId" element={<PaymentsScreen />} />
              {/* Walkthrough 12 Dec D4: the names people type for the payments pages open them. */}
              <Route path="/payments/send" element={<ToPayments to="/payments/new" />} />
              <Route path="/payments/scheduled" element={<ToPayments to="/payments/schedules" />} />
              <Route path="/payments/add-money" element={<ToPayments to="/payments/top-up" />} />
              <Route path="/payments/:id" element={<PaymentOrHub />} />
              <Route path="/recipients" element={<ToRecipients />} />
              <Route path="/cards" element={<CardsScreen />} />
              <Route path="/cards/:id" element={<CardsScreen />} />
              <Route path="/spend/*" element={<SpendScreen />} />
              <Route path="/team" element={<TeamScreen />} />
              <Route path="/documents" element={<DocumentsScreen />} />
              <Route path="/more" element={<MoreScreen />} />
              <Route path="/onboarding" element={<OnboardingScreen />} />
              <Route path="/onboarding/documents" element={<OnboardingScreen />} />
              <Route path="/onboarding/record" element={<RecordScreen />} />
              <Route path="/deposits" element={<DepositsScreen />} />
              <Route path="/deposits/new" element={<DepositsScreen mode="new" />} />
              <Route path="/deposits/:id" element={<DepositsScreen />} />
              <Route path="/bills" element={<BillsScreen />} />
              <Route path="/bills/pay" element={<BillsScreen mode="pay" />} />
              <Route path="/bills/:id" element={<BillsScreen />} />
              <Route path="/second-bank" element={<SecondBankScreen />} />
              <Route path="/support" element={<SupportScreen />} />
              <Route path="/support/new" element={<SupportScreen />} />
              <Route path="/support/:id" element={<SupportScreen />} />
              <Route path="/settings" element={<SettingsScreen />} />
              <Route path="/settings/security" element={<SettingsScreen section="security" />} />
              <Route path="/settings/notifications" element={<SettingsScreen section="notifications" />} />
              <Route path="/settings/plan" element={<PlanScreen />} />
              <Route path="/notifications" element={<NotificationsScreen />} />
              {ACCEPTANCE_ENABLED && (
                <Route
                  path="/get-paid"
                  element={
                    <Suspense fallback={<Skeleton />}>
                      <GetPaidScreen />
                    </Suspense>
                  }
                />
              )}
              {ACCEPTANCE_ENABLED && (
                <Route
                  path="/get-paid/checkout/:checkoutId"
                  element={
                    <Suspense fallback={<Skeleton />}>
                      <GetPaidCheckoutScreen />
                    </Suspense>
                  }
                />
              )}
              <Route path="/invite/:token" element={<InviteScreen />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </FeatureRoutes>
          </Shell>
        </SpendAccessProvider>
      </AssistantProvider>
    </DraftProvider>
  );
}

/**
 * OG-101: the pages of a feature that is off for the brand do not exist. A direct link to one gets what any unknown
 * path gets, the way back to Home, before the page is mounted or asks the API for anything.
 */
function FeatureRoutes({ children }: { children: ReactNode }) {
  const flags = useFeatures();
  const { pathname } = useLocation();
  if (!pathOn(pathname, flags)) return <Navigate to="/" replace />;
  // OG-106: a page the plan does not include stays, and shows the upgrade prompt in place of its content.
  // Production readiness: the screen enters with the page transition when the section changes; a render error in it
  // keeps the shell (UX-A-21).
  return (
    <PlanGate>
      <div className="fw-page" key={pathname.split('/')[1] ?? ''}>
        <ErrorBoundary
          resetKey={pathname}
          support={
            <Link className="og-btn og-btn--secondary og-btn--md" to="/support/new">
              {t('app.errors.screen_failed_support')}
            </Link>
          }
        >
          <Routes>{children}</Routes>
        </ErrorBoundary>
      </div>
    </PlanGate>
  );
}

/** OG-087: an EMPLOYEE has no Home of accounts and payments; their start is their card and expenses. */
function HomeOrSpend() {
  const spend = useSpendAccess();
  if (spend.employeeOnly) return <Navigate to="/spend/me" replace />;
  return <HomeScreen />;
}

/** OG-035 R6: Recipients moved into Payments; the old route keeps working, with its query (`?add=1`, `?name=`). */
function ToPayments({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

/** A payment's details by its id; any other name under /payments is not a payment and opens the hub (D4). */
function PaymentOrHub() {
  const { id } = useParams();
  return id && PAYMENT_ID.test(id) ? <PaymentsScreen /> : <Navigate to="/payments" replace />;
}

const PAYMENT_ID = /^pay_[A-Za-z0-9_]+$/;

function ToRecipients() {
  const { search } = useLocation();
  return <Navigate to={`/payments/recipients${search}`} replace />;
}
