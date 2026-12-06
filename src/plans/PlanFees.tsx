import { useState } from 'react';
import { Button, Card, Notice } from '@ongem/design-system';
import { errorText } from '../api/errors';
import { t } from '../i18n';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { Load } from '../screens/common';
import { useSession } from '../session';
import { StatusBadge } from '../status/StatusBadge';
import { catalogueStale, plansOf, type PendingPayment, type Proposal, type Subscription } from './api';
import { money, termLabel } from './words';

/** G-632: a change waiting for its fee reads Waiting for payment, or Waiting for the bank's debit. */
const paymentState = (p: PendingPayment) =>
  p.invoiceState === 'AWAITING_BANK_DEBIT' ? 'AWAITING_BANK_DEBIT' : 'PENDING_PAYMENT';

/**
 * G-632: plan fees that stay due (arrears) and changes or add-ons that take force once their fee is collected. A change
 * still DUE with OnGem can be withdrawn by an owner; once the bank has it, it cannot.
 */
export function PlanFees({
  s,
  planName,
  addOnName,
  onChanged,
}: {
  s: Subscription;
  planName(key: string): string;
  addOnName(key: string): string;
  onChanged(next: Subscription): void;
}) {
  const { api } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!s.arrears.length && !s.pendingPayments.length) return null;
  const withdraw = async (p: PendingPayment) => {
    setBusy(p.invoiceId);
    setError(null);
    try {
      onChanged(await plansOf(api).withdrawPendingPayment(p.invoiceId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title={t('app.plan.fees.title')} data-testid="plan-fees">
      <ul className="fw-list">
        {s.arrears.map((a) => (
          <li key={`arrears-${a.currency}`} className="fw-row" data-testid={`plan-arrears-${a.currency}`}>
            <span className="fw-row__main">
              <strong>{t('app.plan.fees.arrears_title')}</strong>
              <span className="fw-row__sub">{t('app.plan.fees.arrears_text')}</span>
            </span>
            <span className="fw-row__main">
              <span className="og-money" data-mask="">
                {money(a.amountMinor, a.currency)}
              </span>
              <StatusBadge domain="plan_payment" state="ARREARS" />
            </span>
          </li>
        ))}
        {s.pendingPayments.map((p) => (
          <li key={p.invoiceId} className="fw-row" data-testid={`plan-pending-payment-${p.invoiceId}`}>
            <span className="fw-row__main">
              <strong>
                {p.type === 'ADD_ON'
                  ? t('app.plan.fees.add_on', { name: addOnName(p.addOnKey ?? '') })
                  : t('app.plan.fees.change', { plan: planName(p.planKey ?? '') })}
              </strong>
              <span className="fw-row__sub">
                {paymentState(p) === 'AWAITING_BANK_DEBIT'
                  ? t('app.plan.fees.awaiting_bank_text')
                  : t('app.plan.fees.pending_text')}
              </span>
            </span>
            <span className="fw-row__main">
              <span className="og-money" data-mask="">
                {money(p.amountMinor, p.currency)}
              </span>
              <StatusBadge domain="plan_payment" state={paymentState(p)} />
              {s.canManage && p.invoiceState === 'DUE' && (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid={`plan-withdraw-${p.invoiceId}`}
                  disabled={busy !== null}
                  onClick={() => void withdraw(p)}
                >
                  {t('app.plan.fees.withdraw')}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {error && <Notice status="failure">{error}</Notice>}
    </Card>
  );
}

/**
 * G-631: plan changes OnGem's staff propose. Staff make one only after the company accepts it, and a second person at
 * OnGem approves it, so an accepted proposal waits. An owner accepts, with the fee schedule shown, or declines.
 */
export function Proposals({
  s,
  catalogueVersion,
  planName,
  reloadKey,
  onStale,
}: {
  s: Subscription;
  catalogueVersion: number | undefined;
  planName(key: string): string;
  reloadKey: number;
  onStale(message: string): void;
}) {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const list = useAsync(() => plansOf(api).proposals(), [api, n, reloadKey]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (list.status === 'success' && !list.data.length) return null;
  const answer = async (p: Proposal, accept: boolean) => {
    setBusy(p.id);
    setError(null);
    try {
      if (accept) await plansOf(api).acceptProposal(p.id, catalogueVersion ?? s.catalogueVersion ?? 0);
      else await plansOf(api).declineProposal(p.id);
      setN((x) => x + 1);
    } catch (e) {
      if (catalogueStale(e)) onStale(errorText(e));
      else setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title={t('app.plan.proposals.title')} data-testid="plan-proposals">
      <Load state={list} label="plan_proposals">
        {(items) => (
          <ul className="fw-list">
            {items.map((p) => (
              <li key={p.id} className="fw-row" data-testid={`plan-proposal-${p.id}`}>
                <span className="fw-row__main">
                  <strong>
                    {t('app.plan.proposals.offer', {
                      plan: p.planName ?? planName(p.planKey),
                      term: termLabel(p.termMonths),
                    })}
                  </strong>
                  {p.grant === 'COMPLIMENTARY' && (
                    <span className="fw-row__sub">{t('app.plan.proposals.complimentary')}</span>
                  )}
                  {p.reason && (
                    <span className="fw-row__sub" data-testid={`plan-proposal-reason-${p.id}`}>
                      {t('app.plan.proposals.reason', { reason: p.reason })}
                    </span>
                  )}
                  <span className="fw-row__sub">
                    {p.state === 'PROPOSED'
                      ? t('app.plan.proposals.expires', { date: formatDate(p.expiresAt) })
                      : t('app.plan.proposals.proposed_on', { date: formatDate(p.proposedAt) })}
                  </span>
                </span>
                <span className="fw-row__main">
                  <StatusBadge domain="plan_proposal" state={p.state} />
                  {p.state === 'PROPOSED' && s.canManage && (
                    <>
                      <Button
                        size="sm"
                        data-testid={`plan-proposal-accept-${p.id}`}
                        disabled={busy !== null}
                        onClick={() => void answer(p, true)}
                      >
                        {t('app.plan.proposals.accept')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        data-testid={`plan-proposal-decline-${p.id}`}
                        disabled={busy !== null}
                        onClick={() => void answer(p, false)}
                      >
                        {t('app.plan.proposals.decline')}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Load>
      {list.status === 'success' && list.data.some((p) => p.state === 'PROPOSED') && (
        <p className="fw-hint">{t('app.plan.proposals.note')}</p>
      )}
      {error && <Notice status="failure">{error}</Notice>}
    </Card>
  );
}
