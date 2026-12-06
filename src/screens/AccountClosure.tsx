import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, KeyValue, Notice, PageHeader } from '@ongem/design-system';
import type { AccountClosure } from '../api/types';
import { t } from '../i18n';
import { formatDate, formatMinor } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { useSession } from '../session';
import { StatusBadge } from '../status/StatusBadge';
import { AcctLast4, Load } from './common';

const money = (amountMinor: number | null | undefined, currency: string | null | undefined) =>
  amountMinor != null && currency ? (
    <span className="og-money" data-mask="">
      {formatMinor({ amountMinor, currency })}
    </span>
  ) : null;

/** G-635: the closure notice as it was sent, as label and value rows; a row with no value is left out. */
function closureRows(c: AccountClosure, fallbackCurrency: string) {
  const n = c.notice ?? {};
  const currency = n.currency ?? c.hold?.currency ?? fallbackCurrency;
  const rows: { label: string; value: ReactNode; id: string }[] = [];
  if (n.closureDate)
    rows.push({ id: 'date', label: t('app.accounts.closure.date'), value: formatDate(n.closureDate) });
  rows.push({
    id: 'destination',
    label: t('app.accounts.closure.destination'),
    value: n.destinationLast4 ? (
      <>
        {n.destinationBank ? `${n.destinationBank} ` : ''}
        <AcctLast4 value={n.destinationLast4} />
      </>
    ) : (
      t('app.accounts.closure.destination_none')
    ),
  });
  if (n.pendingPayments)
    rows.push({
      id: 'pending',
      label: t('app.accounts.closure.pending'),
      value: t('app.accounts.closure.pending_value', {
        count: String(n.pendingPayments),
        amount: n.pendingMinor != null ? formatMinor({ amountMinor: n.pendingMinor, currency }) : '',
      }),
    });
  if (n.arrearsMinor)
    rows.push({
      id: 'arrears',
      label: t('app.accounts.closure.arrears'),
      value: money(n.arrearsMinor, n.arrearsCurrency ?? currency),
    });
  if (n.negativeMinor)
    rows.push({
      id: 'negative',
      label: t('app.accounts.closure.negative'),
      value: money(n.negativeMinor, currency),
    });
  const held = c.hold?.amountMinor ?? n.heldMinor;
  if (held)
    rows.push({
      id: 'held',
      label: t('app.accounts.closure.held'),
      value: (
        <>
          {money(held, c.hold?.currency ?? currency)}{' '}
          {c.hold && <StatusBadge domain="closure_hold" state={c.hold.state} testId="closure-hold-status" />}
        </>
      ),
    });
  return rows;
}

/**
 * G-634, G-635: an account that is closing. The closure date, where the balance goes (masked), payments still pending,
 * unpaid plan fees, a negative balance and a balance held for the payout; for a hold, how and by when to link the
 * company's own account at another bank, with a way to link one.
 */
export function AccountClosureScreen() {
  const { id = '' } = useParams();
  const { api } = useSession();
  const navigate = useNavigate();
  const account = useAsync(() => api.account(id), [api, id]);
  const closure = useAsync(() => api.accountClosure(id), [api, id]);
  const name = account.status === 'success' ? account.data.name : '';
  return (
    <>
      <PageHeader title={t('app.accounts.closure.title', { name })} />
      <Button variant="ghost" className="fw-back" onClick={() => navigate(`/accounts/${id}`)}>
        {t('app.accounts.closure.back')}
      </Button>
      <Load state={closure} label="closure">
        {(c) =>
          !c.closing && !c.hold ? (
            <Notice status="info">
              <span data-testid="closure-not-closing">{t('app.accounts.closure.not_closing')}</span>
            </Notice>
          ) : (
            <div className="fw-stack" data-testid="account-closure">
              <Card>
                <StatusBadge domain="account" state={c.status} testId="closure-account-status" />
                <KeyValue
                  items={closureRows(c, account.status === 'success' ? account.data.currency : '').map(
                    (r) => ({
                      label: r.label,
                      value: <span data-testid={`closure-${r.id}`}>{r.value}</span>,
                    }),
                  )}
                />
                {c.noticeSentAt && (
                  <p className="fw-hint" data-testid="closure-notice-sent">
                    {t('app.accounts.closure.notice_sent', { date: formatDate(c.noticeSentAt) })}
                  </p>
                )}
              </Card>
              {(c.hold?.linkRequired ?? c.notice?.linkRequired) && (
                <Card title={t('app.accounts.closure.link_title')} data-testid="closure-link">
                  {(c.hold?.deadline ?? c.notice?.deadline) && (
                    <p data-testid="closure-link-text">
                      {t('app.accounts.closure.link_text', {
                        date: formatDate((c.hold?.deadline ?? c.notice?.deadline) as string),
                      })}
                    </p>
                  )}
                  <div className="fw-actions">
                    <Link
                      className="og-btn og-btn--primary og-btn--md"
                      to="/payments/top-up"
                      data-testid="closure-link-account"
                    >
                      {t('app.accounts.closure.link')}
                    </Link>
                  </div>
                </Card>
              )}
            </div>
          )
        }
      </Load>
    </>
  );
}
