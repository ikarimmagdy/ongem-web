import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { errorText } from '../api/errors';
import type { Inbox, NoticeView } from '../api/types';
import {
  Button,
  EmptyState,
  Icon,
  MenuEntry,
  MenuPopover,
  Notice,
  PageHeader,
  type MenuTone,
} from '@ongem/design-system';
import './payments.css';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useSession } from '../session';
import { Load } from './common';
import { categoryLabel } from './NotificationChoices';
import { T, t, tn } from '../i18n';

/** Fired after a notice is read, so the bell counts again without a page change. */
export const NOTICES_CHANGED = 'og:notices-changed';

/**
 * The screen a notice's link names (ongem-core Templates: `payments/<id>`, `payments/<id>/approve`,
 * `payment-schedules/<id>`, `cards/<id>`, `support/<id>`, `settings/devices` ...), as a route of this app; null when
 * it names nothing here.
 */
export function noticeRoute(link: string | null): string | null {
  if (!link) return null;
  const [head, id] = link.replace(/^\/+/, '').split('/');
  switch (head) {
    case 'payments':
      return !id || id === 'limits' ? '/payments' : `/payments/${encodeURIComponent(id)}`;
    case 'payment-schedules':
      return '/payments/schedules';
    case 'cards':
      return id ? `/cards/${encodeURIComponent(id)}` : '/cards';
    case 'support':
      return id ? `/support/${encodeURIComponent(id)}` : '/support';
    case 'accounts':
      return id ? `/accounts/${encodeURIComponent(id)}` : '/accounts';
    case 'movements':
      return id ? `/payments/movements/${encodeURIComponent(id)}` : '/payments/international';
    case 'get-paid':
      return '/get-paid';
    case 'spend': {
      // OG-087: `spend/expenses/<id>`, `spend/me/expenses/<id>`, `spend/policy`.
      const path = link.replace(/^\/+/, '');
      return /^spend(\/(me\/)?expenses\/[\w-]+|\/me|\/policy)?$/.test(path) ? `/${path}` : '/spend';
    }
    case 'team':
      return '/team';
    case 'onboarding':
      // OG-109: "A document is needed" links to `onboarding/documents`, the requests on the application screen.
      return id === 'documents' ? '/onboarding/documents' : '/onboarding';
    case 'settings':
      return '/settings';
    default:
      return null;
  }
}

/**
 * The bell in the top bar: the unread count (GET /v1/notifications/unread-count), read again on each page change, when
 * the window gets focus and after a notice is read.
 */
export function NoticeBell() {
  const { api } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [n, setN] = useState(0);
  useEffect(() => {
    const again = () => setN((x) => x + 1);
    window.addEventListener(NOTICES_CHANGED, again);
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener(NOTICES_CHANGED, again);
      window.removeEventListener('focus', again);
    };
  }, []);
  const count = useAsync(() => api.unreadCount(), [api, location.pathname, n]);
  const unread = count.status === 'success' ? count.data : 0;
  // Design v7: the bell opens the newest notices in place; the inbox is one link away.
  const [opened, setOpened] = useState(0);
  const inbox = useAsync(
    () => (opened ? api.notifications() : Promise.resolve(null)),
    [api, opened, n],
  );
  const latest = inbox.status === 'success' && inbox.data ? inbox.data.items.slice(0, 5) : [];
  const label = unread ? t('app.notifications.bell_unread', { count: unread }) : t('app.notifications.title');
  const changed = () => window.dispatchEvent(new Event(NOTICES_CHANGED));
  const open = async (notice: NoticeView) => {
    if (!notice.readAt) await api.readNotification(notice.id).then(changed, () => undefined);
    const to = noticeRoute(notice.link);
    navigate(to ?? '/notifications');
  };
  return (
    <span className="fw-bellmenu" onClickCapture={() => setOpened((x) => x + 1)}>
      <MenuPopover
        testId="notice-bell"
        buttonClassName="og-iconbutton fw-bell"
        buttonLabel={label}
        width="lg"
        button={
          <>
            <Icon name="bell" />
            {unread > 0 && (
              <>
                <span className="og-iconbutton__dot" aria-hidden="true" />
                <span className="og-visually-hidden" data-testid="notice-bell-count">
                  {unread > 99 ? '99+' : unread}
                </span>
              </>
            )}
          </>
        }
        title={t('app.notifications.title')}
        note={unread ? t('app.notifications.menu_new', { count: unread }) : t('app.notifications.menu_all_read')}
        headAction={
          unread
            ? {
                label: t('app.notifications.mark_all_read'),
                onSelect: () => void api.readAllNotifications().then(changed, () => undefined),
              }
            : undefined
        }
        footer={{ label: t('app.notifications.menu_see_all'), to: '/notifications' }}
      >
        {inbox.status === 'loading' || (inbox.status === 'success' && !inbox.data) ? (
          <li className="fw-bellmenu__state">{t('app.notifications.menu_loading')}</li>
        ) : inbox.status === 'error' ? (
          <li className="fw-bellmenu__state">{errorText(inbox.error)}</li>
        ) : latest.length === 0 ? (
          <li className="fw-bellmenu__state">{t('app.notifications.empty_title')}</li>
        ) : (
          latest.map((x) => {
            const look = lookOf(x.category);
            return (
              <MenuEntry
                key={x.id}
                testId={`bell-notice-${x.id}`}
                icon={look.icon}
                tone={look.tone as MenuTone}
                title={x.title}
                detail={`${x.body} · ${formatDate(x.occurredAt, { time: true })}`}
                unread={!x.readAt}
                unreadLabel={t('app.notifications.unread_prefix')}
                onSelect={() => void open(x)}
              />
            );
          })
        )}
      </MenuPopover>
    </span>
  );
}

/** Each category's mark (design v7): an icon on a tint that says what kind of news it is. */
const CATEGORY_LOOK: Record<string, { icon: string; tone: string }> = {
  MONEY: { icon: 'arrowDownLeft', tone: 'success' },
  GET_PAID: { icon: 'arrowDownLeft', tone: 'success' },
  APPROVALS: { icon: 'team', tone: 'pending' },
  MOVEMENTS: { icon: 'globe', tone: 'info' },
  ACCOUNTS: { icon: 'accounts', tone: 'neutral' },
  ONBOARDING: { icon: 'onboarding', tone: 'violet' },
  CARDS: { icon: 'cards', tone: 'violet' },
  SECURITY: { icon: 'lock', tone: 'neutral' },
  SUPPORT: { icon: 'help', tone: 'info' },
  TEAM: { icon: 'team', tone: 'violet' },
};
const lookOf = (category?: string) => CATEGORY_LOOK[category ?? ''] ?? { icon: 'bell', tone: 'neutral' };

/** A notice's day heading: Today, Yesterday, else the date. */
function dayOf(at: string, now = new Date()): string {
  const d = new Date(at);
  const key = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key(d) === key(now)) return t('app.notifications.today');
  if (key(d) === key(yesterday)) return t('app.notifications.yesterday');
  return formatDate(at);
}

function Row({
  n,
  onOpen,
  onRead,
}: {
  n: NoticeView;
  onOpen(n: NoticeView): void;
  onRead(n: NoticeView): void;
}) {
  const look = lookOf(n.category);
  return (
    <li className={`fw-nrow${n.readAt ? '' : ' is-unread'}`}>
      <button className="fw-nrow__open" data-testid={`notice-${n.id}`} onClick={() => onOpen(n)}>
        <span className={`fw-tico fw-tico--${look.tone}`} aria-hidden="true">
          <Icon name={look.icon} />
        </span>
        <span className="fw-nrow__text">
          <span className="fw-nrow__title">
            {!n.readAt && <span className="og-visually-hidden">{t('app.notifications.unread_prefix')} </span>}
            {n.title}
          </span>
          <span className="fw-nrow__body">{n.body}</span>
          <span className="fw-nrow__body">
            {n.category ? `${categoryLabel(n.category)} · ` : ''}
            {formatDate(n.occurredAt, { time: true })}
          </span>
        </span>
      </button>
      {!n.readAt && (
        <Button
          variant="ghost"
          size="sm"
          data-testid={`notice-read-${n.id}`}
          aria-label={t('app.notifications.mark_read_label', { title: n.title })}
          onClick={() => onRead(n)}
        >
          {t('app.notifications.mark_read')}
        </Button>
      )}
    </li>
  );
}

/** OG-014 inbox (M-3-R31), design v7: newest first by day, read when opened, then the screen the notice is about. */
export function NotificationsScreen() {
  const { api, companies, companyId, currentCompanyId } = useSession();
  const navigate = useNavigate();
  const [n, setN] = useState(0);
  const inbox = useAsync(() => api.notifications(), [api, n]);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const once = async (f: () => Promise<Inbox>) => {
    if (inFlight.current) return null;
    inFlight.current = true;
    setError(null);
    try {
      const r = await f();
      window.dispatchEvent(new Event(NOTICES_CHANGED));
      setN((x) => x + 1);
      return r;
    } catch (e) {
      setError(errorText(e));
      return null;
    } finally {
      inFlight.current = false;
    }
  };
  const open = async (notice: NoticeView) => {
    if (!notice.readAt) await once(() => api.readNotification(notice.id));
    const to = noticeRoute(notice.link);
    if (to) navigate(to);
  };
  const unread = inbox.status === 'success' ? inbox.data.unread : 0;
  const all = inbox.status === 'success' ? inbox.data.items : [];
  // OG-014: one category at a time, from the categories the inbox holds.
  const [category, setCategory] = useState('all');
  const categories = [...new Set(all.map((x) => x.category).filter((c): c is string => !!c))];
  const count = (c: string) => (c === 'all' ? all.length : all.filter((x) => x.category === c).length);
  const company = companies.find((c) => c.companyId === (companyId ?? currentCompanyId))?.companyName;
  const chips = [...categories].sort((a, b) => count(b) - count(a)).slice(0, 3);
  return (
    <>
      <PageHeader
        title={t('app.notifications.title')}
        subtitle={company ? t('app.notifications.subtitle', { company }) : undefined}
        actions={
          <>
            <Button
              variant="secondary"
              data-testid="notices-read-all"
              disabled={!unread}
              onClick={() => void once(() => api.readAllNotifications())}
            >
              {t('app.notifications.mark_all_read')}
            </Button>
            <Link to="/settings" className="og-btn og-btn--md og-btn--secondary">
              {t('app.nav.settings')}
            </Link>
          </>
        }
      />
      {error && <Notice status="failure">{error}</Notice>}
      <div className="fw-ph">
        <section className="fw-hero fw-nhero" aria-labelledby="nt-hero-label" data-testid="notices-hero">
          <div className="fw-hero__in">
            <div>
              <h2 id="nt-hero-label" className="fw-hero__label">
                {t('app.notifications.unread_label')}
              </h2>
              <p className="fw-hero__big">{unread}</p>
              <p className="fw-hero__meta">
                {unread ? tn('app.notifications.unread', unread) : t('app.notifications.all_read')}
              </p>
              {chips.length > 0 && (
                <div className="fw-hero__chips">
                  {chips.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="fw-hero__chip"
                      aria-pressed={category === c}
                      onClick={() => setCategory(category === c ? 'all' : c)}
                    >
                      <i
                        className={`fw-hero__dot fw-hero__dot--${lookOf(c).tone === 'violet' || lookOf(c).tone === 'neutral' ? 'violet' : lookOf(c).tone}`}
                        aria-hidden="true"
                      />
                      {categoryLabel(c)}
                      <b>{count(c)}</b>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <ul className="fw-nstack" aria-hidden="true">
              {all.slice(0, 3).map((x) => (
                <li key={x.id} className="fw-nstack__item">
                  <span className={`fw-tico fw-tico--${lookOf(x.category).tone}`}>
                    <Icon name={lookOf(x.category).icon} />
                  </span>
                  <span className="fw-nstack__text">
                    <b>{x.title}</b>
                    <small>{x.body}</small>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        {categories.length > 1 && (
          <div
            className="fw-ichips"
            role="group"
            aria-label={t('app.notifications.filter_label')}
            data-testid="notice-filter"
          >
            {['all', ...categories].map((c) => (
              <button
                key={c}
                type="button"
                className="fw-ichip"
                aria-pressed={category === c}
                data-testid={`notice-filter-${c}`}
                onClick={() => setCategory(c)}
              >
                <Icon name={c === 'all' ? 'bell' : lookOf(c).icon} />
                {c === 'all' ? t('app.notifications.filter_all') : categoryLabel(c)}
                <span className="fw-ichip__n">{count(c)}</span>
              </button>
            ))}
          </div>
        )}
        <section className="fw-pp" aria-label={t('app.notifications.title')}>
          <Load state={inbox} label="notifications">
            {(box) => {
              const shown = box.items.filter((x) => category === 'all' || x.category === category);
              let day = '';
              return shown.length ? (
                <ul className="fw-nlist" data-testid="notices-list">
                  {shown.flatMap((x) => {
                    const d = dayOf(x.occurredAt);
                    const head =
                      d !== day ? (
                        <li key={`day-${x.id}`} className="fw-nday" aria-hidden="true">
                          {d}
                        </li>
                      ) : null;
                    day = d;
                    return [
                      head,
                      <Row
                        key={x.id}
                        n={x}
                        onOpen={(v) => void open(v)}
                        onRead={(v) => void once(() => api.readNotification(v.id))}
                      />,
                    ];
                  })}
                </ul>
              ) : (
                <EmptyState title={t('app.notifications.empty_title')}>
                  {t('app.notifications.empty_text')}
                </EmptyState>
              );
            }}
          </Load>
        </section>
        <p className="fw-row__sub">
          <T
            k="app.notifications.choose"
            vars={{ settings: <Link to="/settings">{t('app.nav.settings')}</Link> }}
          />
        </p>
      </div>
    </>
  );
}
