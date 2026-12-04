import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorText } from '../api/errors';
import type { InviteAccepted } from '../api/types';
import { Button, Card, Notice, PageHeader } from '@ongem/design-system';
import { t } from '../i18n';
import { useSession } from '../session';
import { useAsync } from '../lib/useAsync';
import { human, Load } from './common';

/**
 * OG-023 R7: the link in an invitation email (`/invite/<token>`). The signed-in person accepts it; the API checks that
 * their verified email is the invited one. On success the company joins their switcher and opens. UX-A-19: the link's
 * state is read first; an expired, used or unknown link says so and offers no Accept.
 */
export function InviteScreen() {
  const { token = '' } = useParams();
  const { api, switchCompany } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<InviteAccepted | null>(null);
  // UX-A-19: what the link is before anything is offered; only a valid invite can be accepted.
  const status = useAsync(() => api.inviteStatus(token), [api, token]);
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      setJoined(await api.acceptInvite(token));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const company = joined?.companyName ?? t('app.shell.company');
  return (
    <>
      <PageHeader title={t('app.invite.title')} />
      <Card data-testid="invite-screen">
        {joined ? (
          <>
            <Notice status="success">
              <span data-testid="invite-joined">
                {t('app.invite.joined', { company, role: human(joined.role) })}
              </span>
            </Notice>
            <div className="fw-actions">
              <Button
                data-testid="invite-open"
                onClick={() => {
                  // The invitation is accepted in the region whose API answered it, so the company lives there.
                  switchCompany(joined.companyId, api.region);
                  navigate('/');
                }}
              >
                {t('app.invite.open', { company })}
              </Button>
            </div>
          </>
        ) : (
          <Load state={status} label="invite">
            {(st) =>
              st.state === 'valid' ? (
                <>
                  <p data-testid="invite-valid">
                    {st.companyName
                      ? t('app.invite.valid', { company: st.companyName })
                      : t('app.invite.text')}
                  </p>
                  {error && (
                    <Notice status="failure">
                      <span data-testid="invite-error">{error}</span>
                    </Notice>
                  )}
                  <div className="fw-actions">
                    <Button
                      data-testid="invite-accept"
                      disabled={busy || !token}
                      onClick={() => void accept()}
                    >
                      {t('app.invite.accept')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Notice status={st.state === 'used' ? 'info' : 'pending'}>
                    <span data-testid={`invite-${st.state}`}>
                      {t(`app.invite.${st.state}`, { company: st.companyName ?? t('app.shell.company') })}
                    </span>
                  </Notice>
                  <div className="fw-actions">
                    <Link className="og-btn og-btn--secondary og-btn--md" data-testid="invite-home" to="/">
                      {t('app.invite.home')}
                    </Link>
                  </div>
                </>
              )
            }
          </Load>
        )}
      </Card>
    </>
  );
}
