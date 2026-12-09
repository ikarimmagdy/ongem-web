import { NavLink } from 'react-router-dom';
import { PageHeader } from '@ongem/design-system';
import { useAsync } from '../lib/useAsync';
import { useFeatures } from '../lib/features';
import { MORE } from '../nav';
import { t } from '../i18n';
import { useSession } from '../session';
import { navShown, useSpendAccess } from '../spend/access';
import { navNeedsUpgrade, usePlan } from '../plans/state';
import { Glyph, type GlyphName } from './glyphs';
import './documents.css';
import './more.css';

/** Each More entry's line icon, the same family as the side menu (prototype menu drawer). */
const ICON: Record<string, GlyphName> = {
  get_paid: 'in',
  deposits: 'bank',
  bills: 'doc',
  spend: 'card',
  support: 'help',
  team: 'team',
  documents: 'doc',
  plan: 'sparkle',
  settings: 'gear',
  notifications: 'bell',
};

/** More on a phone (OG-035 R8): Support, Team, Documents, Settings, Notifications with the unread count, Sign out. */
export function MoreScreen() {
  const { api, mode, leave } = useSession();
  const spend = useSpendAccess();
  useFeatures();
  // OG-106: rendered again when the subscription arrives; an entry the plan leaves out is marked, not hidden.
  const { subscription } = usePlan();
  const inbox = useAsync(() => api.notifications({ unread: true, limit: 1 }), [api]);
  const unread = inbox.status === 'success' ? inbox.data.unread : 0;
  return (
    <>
      <PageHeader title={t('app.more.title')} />
      <nav aria-label={t('app.more.title')} className="fw-more-panel">
        <ul className="fw-doc-rows fw-more" data-testid="more-list">
          {MORE.filter((n) => navShown(n.id, spend)).map((n) => (
            <li key={n.to}>
              <NavLink to={n.to} end={n.end} className="fw-doc-row fw-more__row" data-testid={`more-${n.id}`}>
                <span className="fw-doc-tile" aria-hidden="true">
                  <Glyph name={ICON[n.id] ?? 'doc'} size={18} />
                </span>
                <span className="fw-doc-row__text">
                  <span className="fw-doc-row__name">{n.label}</span>
                </span>
                {n.id === 'notifications' && unread > 0 && (
                  <span className="fw-bell__count fw-more__count" data-testid="more-unread">
                    {t('app.more.unread', { count: unread })}
                  </span>
                )}
                {navNeedsUpgrade(n.id, subscription) && (
                  <span className="fw-nav__upgrade" data-testid={`more-upgrade-${n.id}`}>
                    {t('app.plan.nav_upgrade')}
                  </span>
                )}
                <Glyph name="chevr" size={16} className="fw-more__go" />
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="fw-more-panel">
        <button type="button" className="fw-doc-row fw-more__out" data-testid="more-sign-out" onClick={leave}>
          <span className="fw-doc-tile fw-more__out-tile" aria-hidden="true">
            <Glyph name="logout" size={18} />
          </span>
          <span className="fw-doc-row__name">
            {mode === 'demo' ? t('app.settings.leave_demo') : t('app.common.sign_out')}
          </span>
        </button>
      </div>
    </>
  );
}
