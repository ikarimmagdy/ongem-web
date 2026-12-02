import { Permission, ROLES } from '../api/client';
import type { InviteView } from '../api/types';
import { Avatar, Button, PageHeader, Panel, StatusPill } from '@ongem/design-system';
import { currentMembership } from '../lib/company';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { t } from '../i18n';
import { useSession } from '../session';
import {
  HeroBand,
  HeroStat,
  LineIcon,
  Load,
  SetRow,
  Tile,
  human,
  type LineIconName,
  type TileTone,
} from './common';
import { TeamInvites } from './TeamInvites';
import './team.css';

/** Each role's mark, in the order ongem-core lists them (the prototype's roles panel). */
const ROLE_MARK: Record<string, [LineIconName, TileTone]> = {
  OWNER: ['key', 'violet'],
  ADMIN: ['shield', 'blue'],
  APPROVER: ['check', 'amber'],
  MEMBER: ['out', 'mint'],
  VIEWER: ['eye', 'neutral'],
};
const markOf = (role: string) =>
  ROLE_MARK[role.toUpperCase()] ?? (['user', 'neutral'] as [LineIconName, TileTone]);

/** Moves the reader to the invitation form and puts the cursor in its email field. */
function focusInvite() {
  const field = document.querySelector<HTMLInputElement>('[data-testid="invite-email"]');
  field?.scrollIntoView({ block: 'center' });
  field?.focus();
}

function MemberCard({
  name,
  sub,
  role,
  foot,
  testId,
}: {
  name: string;
  sub?: string;
  role?: string | null;
  foot: string;
  testId: string;
}) {
  const [icon, tone] = markOf(role ?? '');
  return (
    <li className="fw-team__card" data-testid={testId}>
      <div className="fw-team__top">
        <Avatar name={name} tone="solid" />
        <div className="fw-team__who">
          <strong className="fw-team__name">{name}</strong>
          {sub && <span className="fw-team__sub">{sub}</span>}
        </div>
      </div>
      <div className="fw-team__role">
        {role && (
          <span className="fw-team__rolename">
            <Tile icon={icon} tone={tone} />
            {human(role)}
          </span>
        )}
        <StatusPill tone="success">{human('ACTIVE')}</StatusPill>
      </div>
      <p className="fw-team__foot">{foot}</p>
    </li>
  );
}

/**
 * Team (OG-035 R7) as the prototype: a hero with the number of people and their roles, a card per person, the
 * invitations and what each role may do. There is no member list in the API yet, so members are the signed-in person
 * and the invitations that were accepted (seen with member:invite).
 */
export function TeamScreen() {
  const { api, can } = useSession();
  const invite = can(Permission.MEMBER_INVITE);
  const me = useAsync(() => api.me(), [api]);
  const invites = useAsync(async (): Promise<InviteView[]> => {
    if (!invite) return [];
    const companyId = (await api.me()).companyId;
    return companyId ? api.invites(companyId) : [];
  }, [api, invite]);
  const list = invites.status === 'success' ? invites.data : [];
  const accepted = list.filter((i) => i.state === 'ACCEPTED');
  const pending = list.filter((i) => i.state === 'PENDING').length;
  return (
    <div className="fw-team">
      <PageHeader
        title={t('app.team.title')}
        subtitle={t('app.team.subtitle')}
        actions={
          invite ? (
            <Button size="lg" data-testid="team-invite-top" onClick={focusInvite}>
              <LineIcon name="plus" size={16} />
              {t('app.team.invite')}
            </Button>
          ) : undefined
        }
      />
      <Load state={me} label="team">
        {(person) => {
          const m = currentMembership(person);
          const name =
            [person.legalFirstName, person.legalLastName].filter(Boolean).join(' ') || person.email || '';
          const roles = [m?.role, ...accepted.map((i) => i.role)].filter((r): r is string => Boolean(r));
          const count = 1 + accepted.length;
          return (
            <>
              <HeroBand
                className="fw-team__hero"
                testId="team-hero"
                label={t('app.team.hero_label')}
                figure={<span data-testid="team-count">{count}</span>}
                meta={t('app.team.hero_meta', { active: String(count), pending: String(pending) })}
                stats={[...new Set(roles.map((r) => r.toUpperCase()))].map((r) => (
                  <HeroStat
                    key={r}
                    icon={markOf(r)[0]}
                    count={roles.filter((x) => x.toUpperCase() === r).length}
                  >
                    {human(r)}
                  </HeroStat>
                ))}
                aside={
                  <div className="fw-team__stack" aria-hidden="true">
                    <Avatar name={name} tone="solid" size="lg" />
                    {accepted.slice(0, 4).map((i) => (
                      <Avatar key={i.id} name={i.email} tone="soft" size="lg" />
                    ))}
                    {invite && (
                      <span className="fw-team__more">
                        <LineIcon name="plus" />
                      </span>
                    )}
                  </div>
                }
              />
              <ul className="fw-team__cards" data-testid="team-members" aria-label={t('app.team.members')}>
                <MemberCard
                  testId="team-you"
                  name={name}
                  sub={person.email ?? undefined}
                  role={m?.role}
                  foot={t('app.team.you')}
                />
                {accepted.map((i) => (
                  <MemberCard
                    key={i.id}
                    testId={`team-member-${i.id}`}
                    name={i.email}
                    role={i.role}
                    foot={t('app.team.invited_on', { date: formatDate(i.createdAt) })}
                  />
                ))}
                {invite && (
                  <li>
                    <button type="button" className="fw-team__add" onClick={focusInvite}>
                      <span className="fw-team__plus" aria-hidden="true">
                        <LineIcon name="plus" />
                      </span>
                      <strong>{t('app.team.add_title')}</strong>
                      <span>{t('app.team.add_text')}</span>
                    </button>
                  </li>
                )}
              </ul>
              <p className="fw-team__note">{t('app.team.members_note')}</p>
            </>
          );
        }}
      </Load>
      {invite ? (
        <TeamInvites />
      ) : (
        <Panel>
          <p data-testid="team-no-invite">{t('app.team.no_invite')}</p>
        </Panel>
      )}
      <Panel title={t('app.team.roles')} padding="flush" className="fw-xpanel" data-testid="team-roles">
        <div className="fw-setrows">
          {ROLES.map((r) => (
            <SetRow
              key={r}
              icon={ROLE_MARK[r]![0]}
              tone={ROLE_MARK[r]![1]}
              title={human(r)}
              sub={t(`app.team.role_text.${r.toLowerCase()}`)}
              end={<span className="fw-team__access">{t(`app.team.role_access.${r.toLowerCase()}`)}</span>}
            />
          ))}
        </div>
      </Panel>
    </div>
  );
}
