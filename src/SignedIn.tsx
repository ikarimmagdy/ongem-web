import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { InviteScreen } from './screens/Invite';
import { Button, Logo, Notice, Skeleton, useDismiss } from './design-system';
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
import { CardsScreen } from './screens/Cards';
import { HomeScreen } from './screens/Home';
import { OnboardingScreen } from './screens/Onboarding';
import { PaymentsScreen } from './screens/Payments';
import { LastSignIn, SettingsScreen } from './screens/Settings';
import { SupportScreen } from './screens/Support';
import { NoticeBell, NotificationsScreen } from './screens/Notifications';
import { useSession } from './session';
import { AssistantWidget } from './assistant/AssistantWidget';
import { DraftProvider } from './assistant/drafts';
import { AssistantProvider } from './assistant/control';
import { CommandSearch } from './CommandSearch';
import { useWide } from './lib/useWide';
import { useAppearance } from './lib/appearance';
import { TeamScreen } from './screens/Team';
import { DocumentsScreen } from './screens/Documents';
import { MoreScreen } from './screens/More';
import { useRecordingSettings } from './recording/privacy';
import { EMPLOYEE_TABS, MORE, NAV, NAV_GROUPS, PHONE_TABS, pageTitle } from './nav';
import { navShown, SpendAccessProvider, useSpendAccess } from './spend/access';
import { SpendScreen } from './spend/SpendScreen';
import { PlanScreen } from './plans/PlanScreen';
import { PlanGate, PlanLoader, UpgradePrompt } from './plans/UpgradePrompt';
import { navNeedsUpgrade, usePlan } from './plans/state';
import { ACCEPTANCE_ENABLED } from './acceptance/api';
import { t, useContent } from './i18n';
import { DemoBar } from './public/DemoBar';
import { IdleLogout } from './auth/IdleLogout';
import { useBrandConfig } from './lib/brand';
import { featureOn, navOn, pathOn, useFeatures } from './lib/features';
import './app-shell.css';

/** Every route names its page in the browser tab (WCAG 2.4.2, UI review 2026-11-07). */
function usePageTitle() {
  const { pathname } = useLocation();
  const locale = useContent();
  const { id: brandId } = useBrandConfig();
  useEffect(() => {
    document.title = t('app.nav.document_title', { page: pageTitle(pathname) });
  }, [pathname, locale, brandId]);
}

/**
 * OG-040: the person at the foot of the side menu (initials, name, role); it opens Settings and Sign out above it. A phone
 * has More for both (OG-035 R8).
 */
function UserMenu({
  name,
  role,
  rail,
  onLeave,
}: {
  name: string;
  role: string;
  rail: boolean;
  onLeave(): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root, toggle);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase())
    .join('');
  return (
    <div className="fw-profile fw-user" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="fw-user__toggle"
        data-testid="profile-menu"
        aria-label={`${t('app.shell.profile_menu')}, ${name}`}
        title={rail ? name : undefined}
        aria-expanded={open}
        aria-controls="profile-menu-list"
        onClick={() => setOpen((x) => !x)}
      >
        <span className="fw-user__avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="fw-user__text">
          <span className="fw-user__name">{name}</span>
          {role && <span className="fw-user__role">{role}</span>}
        </span>
      </button>
      {open && (
        <div className="fw-profile__menu og-menu" id="profile-menu-list" data-testid="profile-menu-list">
          <NavLink to="/settings" className="og-menu__item" data-testid="profile-settings">
            {t('app.nav.settings')}
          </NavLink>
          <button type="button" className="og-menu__item" onClick={onLeave}>
            {t('app.common.sign_out')}
          </button>
        </div>
      )}
    </div>
  );
}

/** OG-040: the collapsed side menu (an icon rail) is remembered on this browser; blocked storage only forgets it. */
const RAIL_KEY = 'ongem.side-rail';
function useRail(): [boolean, () => void] {
  const [rail, setRail] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setRail((r) => {
      try {
        if (r) localStorage.removeItem(RAIL_KEY);
        else localStorage.setItem(RAIL_KEY, '1');
      } catch {
        /* storage blocked: the choice lasts for this page */
      }
      return !r;
    });
  return [rail, toggle];
}

/** OG-040: where the page sits: its section (a link back) and the page itself, the top bar's start on a wide screen. */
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

/** Screens that end in a form's primary action: no floating button over them on a phone (FA-016). */
const FORM_ROUTES = [
  /^\/payments\/(new|top-up|schedules|convert|abroad)/,
  /^\/support\/new/,
  /^\/onboarding/,
];

/** OG-055: the recorder and rrweb load only when screen recording is on; off, neither is fetched. */
const Recorder = lazy(() => import('./recording/Recorder').then((m) => ({ default: m.Recorder })));

/** OG-039: the Get paid screen and the processor's elements load only when the build turns acceptance on. */
const GetPaidScreen = lazy(() => import('./acceptance/GetPaid').then((m) => ({ default: m.GetPaidScreen })));
const GetPaidCheckoutScreen = lazy(() =>
  import('./acceptance/GetPaid').then((m) => ({ default: m.GetPaidCheckoutScreen })),
);

/** FA-008: the side bar's outline icons, each in a pale container of its brand category. */
const NAV_ICON: Record<string, { d: string; cat: string }> = {
  home: { d: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', cat: 'banking' }, // content-check: ignore (SVG path)
  accounts: { d: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z', cat: 'banking' }, // content-check: ignore (SVG path)
  payments: { d: 'M4 8h13l-3-3M20 16H7l3 3', cat: 'global' }, // content-check: ignore (SVG path)
  get_paid: { d: 'M12 3v18M16 7H10a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H8', cat: 'global' }, // content-check: ignore (SVG path)
  cards: { d: 'M3 6h18v12H3zM3 10h18M7 15h4', cat: 'cards' }, // content-check: ignore (SVG path)
  team: {
    d: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6', // content-check: ignore (SVG path)
    cat: 'compliance',
  },
  documents: { d: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', cat: 'treasury' }, // content-check: ignore (SVG path)
  support: { d: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5', cat: 'compliance' }, // content-check: ignore (SVG path)
  spend: { d: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3', cat: 'cards' }, // content-check: ignore (SVG path)
  plan: { d: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6L3.4 9.3l6-.7z', cat: 'treasury' }, // content-check: ignore (SVG path)
  settings: {
    d: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4', // content-check: ignore (SVG path)
    cat: 'banking',
  },
};

/** The side menu's collapse control: a panel with its start column. */
const RAIL_ICON = 'M4 5h16v14H4zM9 5v14'; // content-check: ignore (SVG path)

/** One glyph per phone tab; Pay is the centre tab, drawn larger (OG-035 R8). */
const TAB_ICON: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z', // content-check: ignore (SVG path)
  accounts: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z', // content-check: ignore (SVG path)
  pay: 'M12 5v14M5 12h14', // content-check: ignore (SVG path)
  cards: 'M3 6h18v12H3zM3 10h18', // content-check: ignore (SVG path)
  more: 'M5 12h.01M12 12h.01M19 12h.01', // content-check: ignore (SVG path)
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
  // OG-035 R1: the company shows once, as the switcher: the top of the side bar, or the top bar on a phone.
  const switcher = (
    <CompanySwitcher
      companies={companies}
      current={membership}
      onPick={pick}
      partial={partial}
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
  const demoBadge = (
    <span className={`og-env og-env--${mode === 'demo' ? 'mock' : 'live'}`} data-testid="env-badge">
      {mode === 'demo' ? t('app.shell.env_demo') : t('app.shell.env_live')}
    </span>
  );
  // FA-016: on a phone the floating assistant stays off screens whose primary action sits at the bottom of a form.
  const formRoute = FORM_ROUTES.some((re) => re.test(pathname));
  const [rail, toggleRail] = useRail();
  const side = wide && rail;
  // OG-040: a count on the entries that hold a queue: payments waiting for this person's approval, open support requests.
  const section = pathname.split('/')[1] ?? '';
  const approver = can(Permission.PAYMENT_APPROVE);
  const approvals = useAsync(
    () => (approver ? api.payments(null, 100).catch(() => null) : Promise.resolve(null)),
    [api, approver, section],
  );
  const tickets = useAsync(
    () => (spend.employeeOnly ? Promise.resolve([]) : api.tickets().catch(() => [])),
    [api, section, spend.employeeOnly],
  );
  const counts: Record<string, number> = {
    payments:
      approvals.status === 'success' && approvals.data
        ? approvals.data.items.filter((p) => p.state === 'PENDING_APPROVAL' && p.approvalBy !== 'ONGEM')
            .length
        : 0,
    support:
      tickets.status === 'success'
        ? tickets.data.filter((x) => !['RESOLVED', 'CLOSED'].includes(x.status.toUpperCase())).length
        : 0,
  };
  const personName =
    [person?.legalFirstName, person?.legalLastName].filter(Boolean).join(' ') || person?.email || '';
  const byId = new Map(NAV.map((n) => [n.id, n]));
  return (
    <div className={`fw-shell${side ? ' fw-shell--rail' : ''}`} data-testid="shell">
      <IdleLogout />
      <a href="#main" className="og-skip">
        {t('app.common.skip')}
      </a>
      <aside className="fw-side">
        {/* FA-005, FA-010: the wordmark lines up with the nav text on both sides; Demo sits next to it. */}
        <div className="fw-side__brand">
          <span className="fw-side__logo">
            <Logo />
          </span>
          {wide && !side && demoBadge}
          {wide && (
            <button
              type="button"
              className="fw-icon-button fw-side__railbtn"
              data-testid="side-rail"
              aria-label={side ? t('app.shell.expand_menu') : t('app.shell.collapse_menu')}
              title={side ? t('app.shell.expand_menu') : t('app.shell.collapse_menu')}
              aria-expanded={!side}
              onClick={toggleRail}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              >
                <path d={RAIL_ICON} />
              </svg>
            </button>
          )}
        </div>
        {wide && !side && (
          <div className="fw-side__company" data-testid="side-company">
            {switcher}
          </div>
        )}
        <nav aria-label={t('app.shell.main_nav')} className="fw-side__nav">
          {NAV_GROUPS.map((g, gi) => {
            const entries = g.ids
              .filter((id) => navShown(id, spend))
              .map((id) => byId.get(id))
              .filter((n): n is (typeof NAV)[number] => !!n);
            if (!entries.length) return null;
            return (
              <div className="fw-nav__group" key={g.id ?? `g${gi}`}>
                {g.id && !side && <p className="fw-nav__heading">{t(`app.nav.group.${g.id}`)}</p>}
                <ul className="og-nav">
                  {entries.map((n) => {
                    const count = counts[n.id] ?? 0;
                    return (
                      <li key={n.to}>
                        <NavLink
                          to={n.to}
                          end={n.end}
                          data-testid={`nav-${n.id}`}
                          title={side ? n.label : undefined}
                          aria-describedby={count ? `nav-count-${n.id}` : undefined}
                          className={({ isActive }) => (isActive ? 'og-nav__link is-active' : 'og-nav__link')}
                        >
                          {NAV_ICON[n.id] && (
                            <span
                              className={`fw-nav__icon fw-nav__icon--${NAV_ICON[n.id]!.cat}`}
                              aria-hidden="true"
                            >
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d={NAV_ICON[n.id]!.d} />
                              </svg>
                            </span>
                          )}
                          <span className="fw-nav__label">{n.label}</span>
                          {navNeedsUpgrade(n.id, subscription) && (
                            <span className="fw-nav__upgrade" data-testid={`nav-upgrade-${n.id}`}>
                              {t('app.plan.nav_upgrade')}
                            </span>
                          )}
                          {count > 0 && (
                            <>
                              <span
                                className="fw-nav__count"
                                data-testid={`nav-count-${n.id}`}
                                aria-hidden="true"
                              >
                                {count > 99 ? '99+' : count}
                              </span>
                              <span id={`nav-count-${n.id}`} hidden>
                                {t('app.nav.count_waiting', { count })}
                              </span>
                            </>
                          )}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="fw-side__foot">
          {/* FA-055: which bank holds the money, in every signed-in screen (no bank name in the AE build). */}
          {!side && (
            <>
              <p className="fw-side__disclosure" data-testid="side-disclosure">
                {t('app.shell.disclosure')}
              </p>
              <LastSignIn testId="side-last-sign-in" className="fw-side__disclosure" />
            </>
          )}
          {wide && ready && (
            <UserMenu
              name={personName}
              role={membership ? human(membership.role) : ''}
              rail={side}
              onLeave={leave}
            />
          )}
        </div>
      </aside>
      <div className="fw-main">
        <DemoBar />
        <header className="og-topbar fw-topbar">
          {wide ? (
            // FA-010, OG-040: the section and the page's name start the desktop bar.
            <Crumbs pathname={pathname} />
          ) : (
            // OG-035 R1, RD-24: one row on a phone: the company switcher where the logo was, Demo beside it, the bell.
            <span className="fw-topbar__company" data-testid="top-company">
              {switcher}
            </span>
          )}
          <span className="og-topbar__right">
            {!wide && demoBadge}
            {ready && wide && <CommandSearch />}
            {ready && <NoticeBell />}
          </span>
        </header>
        <main className="fw-content" id="main">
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
              <span data-testid="me-error">
                {t('app.shell.company_error', { error: errorText(me.error) })}
              </span>
            </Notice>
          ) : (
            <>
              {state !== 'ACTIVE' && (
                <Notice status="info">
                  <span data-testid="company-read-only">
                    {t(`app.shell.read_only.${state.toLowerCase()}`)}
                  </span>
                </Notice>
              )}
              {children}
            </>
          )}
        </main>
      </div>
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
        </ul>
      </nav>
      {ready && featureOn('assistant', flags) && (
        <AssistantWidget fab={!wide && !formRoute} recordingSessionId={recording} />
      )}
    </div>
  );
}

export default function SignedIn() {
  const { companyId } = useSession();
  const { search } = useLocation();
  if (new URLSearchParams(search).has('company')) return <LinkCompany />;
  return <CompanyScope key={companyId ?? 'default'} />;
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
  const { enabled: recordingOn } = useRecordingSettings();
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
              <Route path="/payments" element={<PaymentsScreen />} />
              <Route path="/payments/new" element={<PaymentsScreen />} />
              <Route path="/payments/top-up" element={<PaymentsScreen />} />
              <Route path="/payments/schedules" element={<PaymentsScreen />} />
              <Route path="/payments/recipients" element={<PaymentsScreen />} />
              <Route path="/payments/approvals" element={<PaymentsScreen />} />
              <Route path="/payments/international" element={<PaymentsScreen />} />
              <Route path="/payments/convert" element={<PaymentsScreen />} />
              <Route path="/payments/abroad" element={<PaymentsScreen />} />
              <Route path="/payments/movements/:movementId" element={<PaymentsScreen />} />
              <Route path="/payments/:id" element={<PaymentsScreen />} />
              <Route path="/recipients" element={<ToRecipients />} />
              <Route path="/cards" element={<CardsScreen />} />
              <Route path="/cards/:id" element={<CardsScreen />} />
              <Route path="/spend/*" element={<SpendScreen />} />
              <Route path="/team" element={<TeamScreen />} />
              <Route path="/documents" element={<DocumentsScreen />} />
              <Route path="/more" element={<MoreScreen />} />
              <Route path="/onboarding" element={<OnboardingScreen />} />
              <Route path="/onboarding/documents" element={<OnboardingScreen />} />
              <Route path="/support" element={<SupportScreen />} />
              <Route path="/support/new" element={<SupportScreen />} />
              <Route path="/support/:id" element={<SupportScreen />} />
              <Route path="/settings" element={<SettingsScreen />} />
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
  return (
    <PlanGate>
      <Routes>{children}</Routes>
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
function ToRecipients() {
  const { search } = useLocation();
  return <Navigate to={`/payments/recipients${search}`} replace />;
}
