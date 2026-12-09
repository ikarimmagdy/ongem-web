import { useState } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { Link, NavLink } from 'react-router-dom';
import { errorText } from '../api/errors';
import type { OnGemApi } from '../api/client';
import type { DeviceView } from '../api/types';
import { Button, KeyValue, Notice, PageHeader, Panel, StatusPill } from '@ongem/design-system';
import { useAuthSession } from '../auth';
import { useAsync } from '../lib/useAsync';
import { useAppearance, useBrandThemeIds, type Appearance } from '../lib/appearance';
import { formatDate } from '../lib/format';
import { LanguageSwitch, t } from '../i18n';
import { privacyLine, useRecordingSettings } from '../recording/privacy';
import { useSession } from '../session';
import { HeroBand, HeroStat, LineIcon, Load, Ring, SetRow, human, stateStatus } from './common';
import './settings.css';
import { lastSignInText, signInDevice, signInLine } from '../lib/signins';
import { planOffered, PLAN_PATH, usePlan } from '../plans/state';
import { useSecondBankOn } from '../uae/SecondBank';

/** FA-055: the sign-in before this session, beside the bank disclosure; nothing while it loads or when it fails. */
export function LastSignIn({ testId, className }: { testId: string; className?: string }) {
  const { api } = useSession();
  const summary = useAsync(() => api.securitySummary(), [api]);
  if (summary.status !== 'success') return null;
  return (
    <p className={className ?? 'fw-row__sub'} data-testid={testId}>
      {lastSignInText(summary.data.lastSignIn)}
    </p>
  );
}

/** FA-030: Light, Dark or System as one choice; another brand's white-label theme is never offered to a founder. */
function AppearanceChoice() {
  const { darkId } = useBrandThemeIds();
  const [appearance, setAppearance] = useAppearance();
  const options: Appearance[] = darkId ? ['light', 'dark', 'system'] : ['light'];
  return (
    <div
      className="fw-segmented"
      role="radiogroup"
      aria-label={t('app.settings.theme')}
      data-testid="appearance-choice"
    >
      {options.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={a === appearance}
          className={a === appearance ? 'fw-segmented__item is-active' : 'fw-segmented__item'}
          data-testid={`appearance-${a}`}
          onClick={() => setAppearance(a)}
        >
          {t(`app.settings.appearance_choice.${a}`)}
        </button>
      ))}
    </div>
  );
}

/** FA-029: the authenticator and the recent sign-ins (GET /v1/me/security), with what to do about one not recognised. */
function SignInsSummary() {
  const { api } = useSession();
  const summary = useAsync(() => api.securitySummary(), [api]);
  if (summary.status === 'error')
    return (
      <Notice status="failure">
        <span data-testid="security-error">{t('app.settings.security.sign_ins_error')}</span>
      </Notice>
    );
  return (
    <Load state={summary} label="sign-ins">
      {(s) => (
        <>
          <SetRow
            icon="lock"
            title={t('app.settings.security.authenticator')}
            sub={
              <span data-testid="security-authenticator">
                {s.authenticator.status === 'ON'
                  ? t('app.settings.security.authenticator_on')
                  : s.authenticator.status === 'OFF'
                    ? t('app.settings.security.authenticator_off')
                    : t('app.settings.security.authenticator_unknown')}
              </span>
            }
            end={
              <StatusPill
                tone={
                  s.authenticator.status === 'ON'
                    ? 'success'
                    : s.authenticator.status === 'OFF'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {s.authenticator.status === 'ON'
                  ? t('app.settings.security.on')
                  : s.authenticator.status === 'OFF'
                    ? t('app.settings.security.off')
                    : t('app.settings.security.unknown')}
              </StatusPill>
            }
          />
          <h3 className="fw-settings__subhead">{t('app.settings.security.sign_ins')}</h3>
          {s.recentSignIns.length ? (
            <ul className="fw-settings__rows" data-testid="sign-in-list">
              {s.recentSignIns.map((x, i) => (
                <li key={`${x.at}-${i}`} className="fw-setrow" data-testid={`sign-in-${i}`}>
                  <span className="fw-setrow__start">
                    <span className="fw-tile fw-tile--blue" aria-hidden="true">
                      <LineIcon name="device" />
                    </span>
                    <span className="fw-setrow__text">
                      <span className="fw-setrow__name">{signInDevice(x)}</span>
                      <span className="fw-setrow__sub">{signInLine(x)}</span>
                    </span>
                  </span>
                  {x.current && (
                    <span className="fw-setrow__end">
                      <StatusPill tone="info">{t('app.settings.security.sign_in_current')}</StatusPill>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fw-settings__note">{t('app.settings.security.sign_ins_empty')}</p>
          )}
          <p className="fw-settings__note" data-testid="security-not-you">
            {t('app.settings.security.not_you')}
          </p>
        </>
      )}
    </Load>
  );
}

/** UX-A-23 (G-271): how many devices show before "Show all". */
const DEVICES_SHOWN = 5;

const seen = (d: DeviceView) => d.revokedAt ?? d.lastSeenAt ?? d.createdAt;

/** This device first, then the signed-in ones newest first, then the signed-out ones newest first. */
export function orderDevices(list: DeviceView[]): DeviceView[] {
  const rank = (d: DeviceView) => (d.current ? 0 : d.revokedAt ? 2 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || seen(b).localeCompare(seen(a)));
}

/** The most devices Show all lists, in pages of the API's largest size. */
const DEVICE_PAGE = 100;
const DEVICES_MAX = 500;

/**
 * Web A-23: the first few of the default view (signed-out devices only while recent), and how many there are in all;
 * with [showAll], every device page by page.
 */
async function loadDevices(api: OnGemApi, showAll: boolean): Promise<{ items: DeviceView[]; all: number }> {
  if (!showAll) {
    const [page, all] = await Promise.all([
      api.devices({ state: 'DEFAULT', limit: DEVICES_SHOWN }),
      api.devices({ state: 'ALL', limit: 1 }),
    ]);
    return { items: page.items, all: Math.max(all.total, page.items.length) };
  }
  const items: DeviceView[] = [];
  let total = 0;
  do {
    const page = await api.devices({ state: 'ALL', offset: items.length, limit: DEVICE_PAGE });
    items.push(...page.items);
    total = page.total;
    if (!page.items.length) break;
  } while (items.length < total && items.length < DEVICES_MAX);
  return { items, all: Math.max(total, items.length) };
}

/** FA-029: Security: the devices bound to this person (GET /v1/devices), when each was last used, and Sign out. */
function SecuritySection() {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const devices = useAsync(() => loadDevices(api, showAll), [api, n, showAll]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const revoke = async (d: DeviceView) => {
    setBusy(d.id);
    setError(null);
    try {
      await api.revokeDevice(d.id);
      setN((x) => x + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      title={t('app.settings.security.title')}
      data-testid="settings-security"
      padding="flush"
      className="fw-xpanel"
    >
      <SignInsSummary />
      <h3 className="fw-settings__subhead">{t('app.settings.security.devices')}</h3>
      <p className="fw-settings__note">{t('app.settings.security.intro')}</p>
      {error && (
        <div className="fw-xpanel__body">
          <Notice status="failure">{error}</Notice>
        </div>
      )}
      <Load state={devices} label="devices">
        {({ items, all }) => {
          const shown = orderDevices(items);
          return shown.length ? (
            <>
              <ul className="fw-settings__rows" id="device-list" data-testid="device-list">
                {shown.map((d) => (
                  <li key={d.id} className="fw-setrow" data-testid={`device-${d.id}`}>
                    <span className="fw-setrow__start">
                      <span className="fw-tile fw-tile--violet" aria-hidden="true">
                        <LineIcon name="shield" />
                      </span>
                      <span className="fw-setrow__text">
                        <span className="fw-setrow__name">{d.name ?? d.model ?? human(d.platform)}</span>
                        <span className="fw-setrow__sub">
                          {d.revokedAt
                            ? t('app.settings.security.revoked_on', { date: formatDate(d.revokedAt) })
                            : d.current
                              ? t('app.settings.security.this_device')
                              : d.lastSeenAt
                                ? t('app.settings.security.last_used', { date: formatDate(d.lastSeenAt) })
                                : t('app.settings.security.added_on', { date: formatDate(d.createdAt) })}
                        </span>
                      </span>
                    </span>
                    {!d.current && !d.revokedAt && (
                      <span className="fw-setrow__end">
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid={`device-revoke-${d.id}`}
                          disabled={busy !== null}
                          onClick={() => void revoke(d)}
                        >
                          {t('app.settings.security.sign_out_device')}
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {(showAll || all > shown.length) && (
                <div className="fw-xpanel__body">
                  <Button
                    variant="secondary"
                    size="sm"
                    data-testid="device-show-all"
                    aria-expanded={showAll}
                    aria-controls="device-list"
                    onClick={() => setShowAll((x) => !x)}
                  >
                    {showAll
                      ? t('app.settings.security.show_fewer')
                      : t('app.settings.security.show_all', { count: String(all) })}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="fw-settings__note">{t('app.settings.security.empty')}</p>
          );
        }}
      </Load>
    </Panel>
  );
}
import { NotificationChoices } from './NotificationChoices';

/** OG-022 T33: the second bank's entry, only while ops turned it on for the company. */
function SecondBankRow() {
  const on = useSecondBankOn();
  if (!on) return null;
  return (
    <SetRow
      icon="bank"
      tone="blue"
      testId="settings-second-bank"
      title={t('app.nav.second_bank')}
      sub={t('app.second_bank.settings_sub')}
      end={
        <Link
          className="og-btn og-btn--secondary og-btn--sm"
          to="/second-bank"
          data-testid="settings-second-bank-open"
        >
          {t('app.settings.open')}
        </Link>
      }
    />
  );
}

/** The prototype's security hero: what is done of two-step sign-in and the bank confirming who you are, as a ring. */
function SecurityHero({ bankState }: { bankState: string | null }) {
  const { api } = useSession();
  const auth = useAuthSession();
  const summary = useAsync(() => api.securitySummary(), [api]);
  const devices = useAsync(() => api.devices({ state: 'ACTIVE', limit: 1 }), [api]);
  const twoStep = summary.status === 'success' ? summary.data.authenticator.status : null;
  const identity = bankState ? stateStatus(bankState) === 'success' : false;
  const total = 2;
  const done = (twoStep === 'ON' ? 1 : 0) + (identity ? 1 : 0);
  const active = devices.status === 'success' ? devices.data.total : null;
  const headline =
    done === total
      ? t('app.settings.hero.done')
      : total - done === 1
        ? t('app.settings.hero.one_left')
        : t('app.settings.hero.many_left', { count: String(total - done) });
  const meta =
    done === total
      ? t('app.settings.hero.done_text')
      : twoStep !== 'ON'
        ? t('app.settings.hero.two_step_text')
        : t('app.settings.hero.identity_text');
  return (
    <HeroBand
      className="fw-settings__hero"
      testId="settings-hero"
      label={t('app.settings.hero.label')}
      lead={
        <Ring value={done / total} size={112}>
          <b data-testid="settings-steps">
            {t('app.settings.hero.steps', { done: String(done), total: String(total) })}
          </b>
          <span>{t('app.settings.hero.steps_done')}</span>
        </Ring>
      }
      figure={<span className="fw-heroband__figure--text">{headline}</span>}
      meta={meta}
      stats={
        <>
          {twoStep && (
            <HeroStat tone={twoStep === 'ON' ? 'success' : 'pending'}>
              {twoStep === 'ON' ? t('app.settings.hero.two_step_on') : t('app.settings.hero.two_step_off')}
            </HeroStat>
          )}
          {active !== null && (
            <HeroStat tone="success">{t('app.settings.hero.devices', { count: String(active) })}</HeroStat>
          )}
          {bankState && <HeroStat tone={identity ? 'success' : 'pending'}>{human(bankState)}</HeroStat>}
        </>
      }
      aside={
        twoStep === 'OFF' && auth.setUpTwoStep ? (
          <Button variant="secondary" data-testid="settings-two-step" onClick={auth.setUpTwoStep}>
            <LineIcon name="key" size={16} />
            {t('app.settings.hero.two_step_action')}
          </Button>
        ) : undefined
      }
    />
  );
}

type SettingsSection = 'general' | 'security' | 'notifications';

/** UX-A-23 (G-271): Settings in sections with their own addresses, each a short page, and plan and billing beside. */
function SettingsNav() {
  const plan = usePlan();
  const items: { to: string; label: string; id: string; end?: boolean }[] = [
    { to: '/settings', label: t('app.settings.section.general'), id: 'general', end: true },
    { to: '/settings/security', label: t('app.settings.section.security'), id: 'security' },
    { to: '/settings/notifications', label: t('app.settings.section.notifications'), id: 'notifications' },
    ...(planOffered(plan) ? [{ to: PLAN_PATH, label: t('app.nav.plan'), id: 'plan' }] : []),
  ];
  return (
    <nav className="fw-settings__nav" aria-label={t('app.settings.section.label')} data-testid="settings-nav">
      <ul>
        {items.map((i) => (
          <li key={i.id}>
            <NavLink
              to={i.to}
              end={i.end}
              data-testid={`settings-nav-${i.id}`}
              className="fw-settings__navlink"
            >
              {i.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SettingsScreen({ section = 'general' }: { section?: SettingsSection }) {
  const { api, mode, role, leave } = useSession();
  // G-157: the person's identity state at the bank (it moved here from Home's company card, OG-035 R1).
  const me = useAsync(() => api.me(), [api]);
  const bankState = me.status === 'success' ? (me.data.providerState ?? 'NOT_SUBMITTED') : null;
  const recordingSettings = useRecordingSettings();
  const general = (
    <div className="fw-grid2">
      <div className="fw-stack">
        <Panel title={t('app.settings.preferences')} padding="flush" className="fw-xpanel">
          <div className="fw-setrows">
            <SetRow icon="globe" tone="mint" title={t('app.settings.language.title')}>
              <div className="fw-settings__control" data-testid="settings-language">
                <LanguageSwitch
                  variant="choice"
                  onChange={(l) => void api.setLocale(l).catch(() => undefined)}
                />
              </div>
            </SetRow>
            <SetRow icon="sliders" tone="blue" title={t('app.settings.appearance')}>
              <div className="fw-settings__control">
                <AppearanceChoice />
              </div>
            </SetRow>
          </div>
        </Panel>
        <Panel title={t('app.settings.exports_title')} padding="flush" className="fw-xpanel">
          <div className="fw-setrows">
            <SetRow
              icon="doc"
              tone="mint"
              title={t('app.settings.statements_row')}
              sub={t('app.settings.statements_row_text')}
              end={
                <Link className="og-btn og-btn--secondary og-btn--sm" to="/documents">
                  {t('app.settings.open')}
                </Link>
              }
            />
            <SecondBankRow />
          </div>
        </Panel>
      </div>
      <div className="fw-stack">
        <Panel title={t('app.settings.session')} padding="flush" className="fw-xpanel">
          <div className="fw-xpanel__body">
            <KeyValue
              items={[
                // UX-A-28: the mode row only in the demo, never "Mode: Live" to a founder.
                ...(mode === 'demo'
                  ? [{ label: t('app.settings.mode'), value: t('app.settings.mode_demo') }]
                  : []),
                { label: t('app.settings.role'), value: role ? human(role) : t('app.settings.role_none') },
                ...(bankState
                  ? [
                      {
                        label: t('app.home.identity_at_bank'),
                        value: (
                          <StatusBadge
                            domain="identity"
                            state={bankState}
                            label={<span data-testid="home-verification">{human(bankState)}</span>}
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            <div className="fw-actions">
              <Button variant="secondary" data-testid="sign-out" onClick={leave}>
                {mode === 'demo' ? t('app.settings.leave_demo') : t('app.common.sign_out')}
              </Button>
            </div>
          </div>
        </Panel>
        <Panel className="fw-settings__help">
          <SetRow icon="help" title={t('app.settings.help_title')} sub={t('app.settings.help_text')}>
            <Link className="fw-settings__link" to="/support">
              {t('app.settings.help_link')}
            </Link>
          </SetRow>
        </Panel>
        <Panel title={t('app.settings.privacy')} padding="flush" className="fw-xpanel">
          <div className="fw-xpanel__body">
            <p className="fw-privacy" data-testid="privacy-line">
              {privacyLine(recordingSettings)}
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
  return (
    <div className="fw-settings-page">
      <PageHeader title={t('app.settings.title')} subtitle={t('app.settings.subtitle')} />
      <SecurityHero bankState={bankState} />
      <SettingsNav />
      {section === 'security' ? (
        <SecuritySection />
      ) : section === 'notifications' ? (
        <NotificationChoices />
      ) : (
        general
      )}
      <div className="fw-settings__bank">
        <p data-testid="settings-disclosure">{t('app.shell.disclosure')}</p>
        <LastSignIn testId="settings-last-sign-in" />
      </div>
    </div>
  );
}
