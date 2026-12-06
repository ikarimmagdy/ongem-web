import { Link } from 'react-router-dom';
import { Card, EmptyState } from '@ongem/design-system';
import type { Account, Payment, Recipient } from '../api/types';
import { t } from '../i18n';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useSession } from '../session';
import { StatusBadge } from '../status/StatusBadge';
import { Load } from './common';

/**
 * G-638: every approval or decline the brand made on the company's payments as the second person, newest first: the
 * payment, the decision and when, whether every approval check was met and the reason. The decider is the brand's
 * name, never a staff member's.
 */
export function StaffDecisions({ accs, recs }: { accs: Account[]; recs: Recipient[] }) {
  const { api } = useSession();
  const list = useAsync(() => api.staffDecisions(), [api]);
  const payments = useAsync(() => api.payments(null, 100).catch(() => null), [api]);
  const byId = new Map<string, Payment>(
    payments.status === 'success' && payments.data ? payments.data.items.map((p) => [p.id, p]) : [],
  );
  const payee = (p: Payment | undefined) =>
    p
      ? (recs.find((r) => r.id === p.recipientId)?.name ??
        accs.find((a) => a.id === (p.toAccountId ?? p.fromAccountId))?.name ??
        p.reference ??
        null)
      : null;
  return (
    <Card title={t('app.payments.staff_decisions.title')} data-testid="staff-decisions">
      <p className="fw-hint">{t('app.payments.staff_decisions.intro')}</p>
      <Load state={list} label="staff_decisions">
        {(items) =>
          items.length ? (
            <ul className="fw-list" data-testid="staff-decisions-list">
              {items.map((d, i) => (
                <li
                  key={`${d.paymentId}-${i}`}
                  className="fw-row"
                  data-testid={`staff-decision-${d.paymentId}`}
                >
                  <span className="fw-row__main">
                    <strong>
                      {d.decision === 'REJECTED'
                        ? t('app.payments.decision.rejected_by', { by: d.by })
                        : t('app.payments.decision.approved_by', { by: d.by })}
                    </strong>
                    {payee(byId.get(d.paymentId)) && (
                      <span className="fw-row__sub">{payee(byId.get(d.paymentId))}</span>
                    )}
                    <span className="fw-row__sub">{formatDate(d.at, { time: true })}</span>
                    {d.criteriaMet != null && (
                      <span className="fw-row__sub" data-testid={`staff-decision-criteria-${d.paymentId}`}>
                        {d.criteriaMet
                          ? t('app.payments.decision.criteria_met')
                          : t('app.payments.decision.criteria_not_met')}
                      </span>
                    )}
                    {d.reason && (
                      <span className="fw-row__sub">
                        {t('app.payments.decision.reason', { reason: d.reason })}
                      </span>
                    )}
                  </span>
                  <span className="fw-row__main">
                    <StatusBadge domain="staff_decision" state={d.decision} />
                    <Link to={`/payments/${d.paymentId}`} data-testid={`staff-decision-open-${d.paymentId}`}>
                      {t('app.payments.staff_decisions.payment')}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('app.payments.staff_decisions.empty')} />
          )
        }
      </Load>
    </Card>
  );
}
