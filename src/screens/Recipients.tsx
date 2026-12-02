import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import './payments.css';
import { Permission } from '../api/client';
import { errorText } from '../api/errors';
import {
  Avatar,
  Button,
  EmptyState,
  Field,
  Icon,
  Input,
  KeyValue,
  Notice,
  PageHeader,
  StatusChip,
  useToast,
} from '@ongem/design-system';
import { Select } from '../lib/Select';
import { abaValid } from '../lib/aba';
import { normaliseIban, uaeIbanValid } from '../lib/iban';
import { t } from '../i18n';
import { IS_AE, REGION_CONFIG } from '../region';
import { useAsync } from '../lib/useAsync';
import { useDrafts } from '../assistant/drafts';
import { useSession } from '../session';
import { AcctLast4, Drawer, Load, human, stateStatus } from './common';
import type { Payment, Recipient } from '../api/types';
import { formatDate, formatMinor } from '../lib/format';
import { paymentLabel } from '../lib/states';

/** Checked before any call (OG-030 AC-R3.1): name, ABA routing number, 4 to 17 digit account number. */
export function recipientErrors(name: string, routing: string, account: string) {
  return {
    name: name.trim() ? undefined : t('app.recipients.error_name'),
    routing: abaValid(routing) ? undefined : t('app.recipients.error_routing'),
    account: /^\d{4,17}$/.test(account) ? undefined : t('app.recipients.error_account'),
  };
}

/** The AE build (OG-022 R18): name and UAE IBAN; the IBAN error shows on the account line. */
export function ibanRecipientErrors(name: string, iban: string) {
  return {
    name: name.trim() ? undefined : t('app.recipients.error_name'),
    routing: undefined,
    account: uaeIbanValid(iban) ? undefined : t('app.recipients.error_iban'),
  };
}

export function AddRecipient({
  initialName = '',
  onAdded,
}: {
  initialName?: string;
  onAdded?(id: string): void;
}) {
  const { api } = useSession();
  const drafts = useDrafts();
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [routing, setRouting] = useState('');
  const [account, setAccount] = useState('');
  const [type, setType] = useState('CHECKING');
  const [errors, setErrors] = useState<ReturnType<typeof recipientErrors>>({
    name: undefined,
    routing: undefined,
    account: undefined,
  });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    const errs = IS_AE ? ibanRecipientErrors(name, account) : recipientErrors(name, routing, account);
    setErrors(errs);
    if (errs.name || errs.routing || errs.account) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api.createRecipient(
        IS_AE
          ? { kind: 'BUSINESS', name: name.trim(), iban: normaliseIban(account), accountType: 'CURRENT' }
          : {
              kind: 'BUSINESS',
              name: name.trim(),
              accountNumber: account,
              routingNumber: routing,
              accountType: type,
            },
      );
      setAccount('');
      setRouting('');
      setName('');
      toast.show(t('app.recipients.added', { name: r.name, screening: human(r.screening) }), 'success');
      await drafts.done(['RECIPIENT_ADD'], r.id);
      onAdded?.(r.id);
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <form className="fw-form" onSubmit={submit} noValidate data-testid="add-recipient">
      <Field label={t('app.recipients.name_label')} error={errors.name}>
        <Input data-testid="recipient-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {IS_AE ? (
        <Field
          label={t('app.recipients.iban_label')}
          hint={t('app.recipients.iban_hint')}
          error={errors.account}
        >
          <Input
            data-testid="recipient-iban"
            data-mask=""
            autoComplete="off"
            maxLength={29}
            value={account}
            onChange={(e) => setAccount(e.target.value.toUpperCase())}
          />
        </Field>
      ) : (
        <>
          <Field label={t('app.recipients.routing_label')} error={errors.routing}>
            <Input
              data-testid="recipient-routing"
              inputMode="numeric"
              autoComplete="off"
              maxLength={9}
              value={routing}
              onChange={(e) => setRouting(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label={t('app.recipients.account_number_label')} error={errors.account}>
            <Input
              data-testid="recipient-account"
              data-mask=""
              inputMode="numeric"
              autoComplete="off"
              value={account}
              onChange={(e) => setAccount(e.target.value.replace(/\D/g, ''))}
            />
          </Field>
          <Field label={t('app.recipients.account_type_label')}>
            <Select
              value={type}
              onChange={setType}
              options={[
                { value: 'CHECKING', label: t('app.recipients.checking') },
                { value: 'SAVINGS', label: t('app.recipients.savings') },
              ]}
            />
          </Field>
        </>
      )}
      {failure && <Notice status="failure">{failure}</Notice>}
      <div className="fw-actions">
        <Button type="submit" data-testid="recipient-save" disabled={busy}>
          {t('app.recipients.add')}
        </Button>
      </div>
    </form>
  );
}

/** The last payment to each recipient and how much reached them, from the latest payments. */
function paidByRecipient(payments: Payment[]) {
  const out = new Map<string, { count: number; last?: string; delivered: number; list: Payment[] }>();
  for (const p of payments) {
    if (!p.recipientId) continue;
    const e = out.get(p.recipientId) ?? { count: 0, delivered: 0, list: [] };
    e.count += 1;
    e.list.push(p);
    if (p.createdAt && (!e.last || p.createdAt > e.last)) e.last = p.createdAt;
    if (p.state === 'SETTLED' && p.amount.currency === REGION_CONFIG.currency)
      e.delivered += p.amount.amountMinor;
    out.set(p.recipientId, e);
  }
  return out;
}

/** One recipient in the side sheet: who, what they received, their account and their payments (design v7). */
function RecipientDetail({
  r,
  paid,
  manage,
  archiving,
  onArchive,
  onClose,
}: {
  r: Recipient;
  paid?: { count: number; delivered: number; list: Payment[] };
  manage: boolean;
  archiving: boolean;
  onArchive(): void;
  onClose(): void;
}) {
  const { can } = useSession();
  const navigate = useNavigate();
  return (
    <Drawer
      title={t('app.recipients.detail_title')}
      onClose={onClose}
      testId="recipient-drawer"
      footer={
        <>
          {manage && (
            <Button
              variant="secondary"
              aria-label={t('app.recipients.archive_named', { name: r.name })}
              disabled={archiving}
              onClick={onArchive}
            >
              {t('app.recipients.archive')}
            </Button>
          )}
          {can(Permission.PAYMENT_CREATE) && (
            <Button
              data-testid="recipient-send"
              onClick={() => navigate(`/payments/new?recipient=${encodeURIComponent(r.id)}`)}
            >
              {t('app.recipients.send')}
            </Button>
          )}
        </>
      }
    >
      <div className="fw-hero fw-rband">
        <Avatar name={r.name} size="lg" tone="soft" />
        <div>
          <p className="fw-rband__name">{r.name}</p>
          <p className="fw-rband__sub">
            {human(r.kind)} · {human(r.accountType)}
          </p>
        </div>
      </div>
      <dl className="fw-rstats">
        <div>
          <dt>{t('app.recipients.stat_payments')}</dt>
          <dd>{paid?.count ?? 0}</dd>
        </div>
        <div>
          <dt>{t('app.recipients.stat_delivered')}</dt>
          <dd data-mask="">
            {paid?.delivered
              ? formatMinor({ amountMinor: paid.delivered, currency: REGION_CONFIG.currency })
              : t('app.recipients.none_yet')}
          </dd>
        </div>
      </dl>
      <KeyValue
        items={[
          {
            label: t('app.recipients.col_account'),
            value: <AcctLast4 value={r.accountLast4} />,
          },
          ...(r.routingNumber
            ? [
                {
                  label: t('app.recipients.routing_label'),
                  value: <span data-mask="">{r.routingNumber}</span>,
                },
              ]
            : []),
          { label: t('app.recipients.account_type_label'), value: human(r.accountType) },
          {
            label: t('app.recipients.col_screening'),
            value: <StatusChip status={stateStatus(r.screening)}>{human(r.screening)}</StatusChip>,
          },
        ]}
      />
      <section aria-labelledby={`rp-${r.id}`}>
        <h3 id={`rp-${r.id}`} className="fw-pd__eyebrow">
          {t('app.recipients.payments_title')}
        </h3>
        {paid?.list.length ? (
          <ul className="fw-arows">
            {paid.list.map((p) => (
              <li key={p.id}>
                <Link className="fw-arow" to={`/payments/${p.id}`}>
                  <span className="fw-arow__text">
                    <span className="fw-arow__name">{p.reference ?? REGION_CONFIG.paymentRail(p.rail)}</span>
                    <span className="fw-arow__sub">{p.createdAt ? formatDate(p.createdAt) : ''}</span>
                  </span>
                  <span className="fw-arow__end">
                    <span className="og-money" data-mask="">
                      {formatMinor(p.amount)}
                    </span>
                    <StatusChip status={stateStatus(p.state)}>{paymentLabel(p.state)}</StatusChip>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fw-muted">{t('app.recipients.no_payments')}</p>
        )}
      </section>
    </Drawer>
  );
}

/**
 * Recipients (design v7): the saved count as a navy hero, the most paid, then every recipient in a table with search.
 * Adding one and a recipient's details open in the side sheet. `tabs` are the Payments tabs drawn under the title.
 */
export function RecipientsScreen({ tabs }: { tabs?: ReactNode } = {}) {
  const { api, can } = useSession();
  const drafts = useDrafts();
  const navigate = useNavigate();
  const [q] = useSearchParams();
  const [n, setN] = useState(0);
  const list = useAsync(() => api.recipients(), [api, n]);
  const payments = useAsync(
    () =>
      can(Permission.PAYMENT_VIEW)
        ? api.payments(null, 100).then(
            (p) => p.items,
            () => [] as Payment[],
          )
        : Promise.resolve([] as Payment[]),
    [api, n],
  );
  const paid = paidByRecipient(payments.status === 'success' ? payments.data : []);
  const [adding, setAdding] = useState(q.get('add') === '1');
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);
  const archiveInFlight = useRef(false);
  const manage = can(Permission.RECIPIENT_MANAGE);
  const sender = can(Permission.PAYMENT_CREATE);
  const archive = (id: string) => {
    if (archiveInFlight.current) return;
    archiveInFlight.current = true;
    setArchiving(id);
    setFailure(null);
    api
      .archiveRecipient(id)
      .then(() => drafts.done(['RECIPIENT_ARCHIVE'], id, { recipientId: id }))
      .then(
        () => {
          setOpen(null);
          setN((x) => x + 1);
        },
        (e) => setFailure(errorText(e)),
      )
      .finally(() => {
        archiveInFlight.current = false;
        setArchiving(null);
      });
  };
  const sendTo = (id: string) => navigate(`/payments/new?recipient=${encodeURIComponent(id)}`);
  return (
    <>
      <PageHeader
        title={t('app.recipients.title')}
        subtitle={t('app.recipients.subtitle')}
        actions={
          manage && (
            <Button data-testid="recipient-add" onClick={() => setAdding(true)}>
              {t('app.recipients.add')}
            </Button>
          )
        }
      />
      {tabs}
      {adding && manage && (
        <Drawer
          title={t('app.recipients.new_title')}
          onClose={() => setAdding(false)}
          testId="recipient-add-drawer"
        >
          <AddRecipient
            initialName={q.get('name') ?? ''}
            onAdded={() => {
              setAdding(false);
              setN((x) => x + 1);
            }}
          />
        </Drawer>
      )}
      {failure && <Notice status="failure">{failure}</Notice>}
      <Load state={list} label="recipients">
        {(rows) => {
          const needle = query.trim().toLowerCase();
          const shown = rows.filter((r) => !needle || r.name.toLowerCase().includes(needle));
          const top = [...rows]
            .filter((r) => paid.get(r.id)?.count)
            .sort((a, b) => (paid.get(b.id)?.count ?? 0) - (paid.get(a.id)?.count ?? 0))
            .slice(0, 4);
          const clear = rows.filter((r) => stateStatus(r.screening) === 'success').length;
          const current = rows.find((r) => r.id === open);
          const lastPaid = (id: string) => {
            const last = paid.get(id)?.last;
            return last ? formatDate(last) : null;
          };
          return (
            <div className="fw-ph">
              <section
                className="fw-hero fw-rhero"
                aria-labelledby="rc-hero-label"
                data-testid="recipients-hero"
              >
                <div className="fw-hero__in">
                  <div>
                    <h2 id="rc-hero-label" className="fw-hero__label">
                      {t('app.recipients.hero_label')}
                    </h2>
                    <p className="fw-hero__big">{rows.length}</p>
                    <p className="fw-hero__meta">
                      {t('app.recipients.hero_meta', { clear, checking: rows.length - clear })}
                    </p>
                  </div>
                  <div className="fw-avs" aria-hidden="true">
                    {rows.slice(0, 6).map((r) => (
                      <Avatar key={r.id} name={r.name} size="lg" tone="soft" />
                    ))}
                    {rows.length > 6 && <span className="fw-avs__more">+{rows.length - 6}</span>}
                  </div>
                </div>
              </section>
              {!needle && top.length > 0 && (
                <ul className="fw-fpays" aria-label={t('app.recipients.frequent')}>
                  {top.map((r) => (
                    <li key={r.id} className="fw-fpay">
                      <button
                        type="button"
                        className="fw-fpay__open"
                        aria-label={t('app.recipients.open_named', { name: r.name })}
                        onClick={() => setOpen(r.id)}
                      >
                        <Avatar name={r.name} tone="soft" />
                        <span className="fw-ncard__text">
                          <span className="fw-ncard__name">{r.name}</span>
                          <span className="fw-ncard__sub">
                            {lastPaid(r.id)
                              ? t('app.recipients.last_paid', { date: lastPaid(r.id) as string })
                              : t('app.recipients.not_paid')}
                          </span>
                        </span>
                      </button>
                      {sender && (
                        <button
                          type="button"
                          className="og-iconbutton fw-fpay__send"
                          aria-label={t('app.recipients.send_to', { name: r.name })}
                          onClick={() => sendTo(r.id)}
                        >
                          <Icon name="arrowUpRight" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <section className="fw-pp" aria-label={t('app.recipients.title')}>
                {rows.length ? (
                  <>
                    <div className="fw-rsearch">
                      <Input
                        type="search"
                        aria-label={t('app.recipients.search')}
                        placeholder={t('app.recipients.search')}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        data-testid="recipient-search"
                      />
                    </div>
                    <div className="fw-scroll-x">
                      <table className="fw-rtable">
                        <thead>
                          <tr>
                            <th scope="col">{t('app.recipients.col_name')}</th>
                            <th scope="col">{t('app.recipients.col_account')}</th>
                            <th scope="col" className="fw-rtable__hide">
                              {t('app.recipients.col_screening')}
                            </th>
                            <th scope="col" className="fw-rtable__hide fw-rtable__end">
                              {t('app.recipients.col_last_paid')}
                            </th>
                            <th scope="col" className="fw-rtable__end">
                              <span className="og-visually-hidden">{t('app.recipients.col_actions')}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody data-testid="recipients-list">
                          {shown.map((r) => (
                            <tr key={r.id} data-testid={`recipient-${r.id}`}>
                              <td>
                                <button
                                  type="button"
                                  className="fw-rname"
                                  aria-label={t('app.recipients.open_named', { name: r.name })}
                                  onClick={() => setOpen(r.id)}
                                >
                                  <Avatar name={r.name} size="sm" tone="soft" />
                                  <span>
                                    <span className="fw-rname__n">{r.name}</span>
                                    <span className="fw-rname__s">{human(r.kind)}</span>
                                  </span>
                                </button>
                              </td>
                              <td>
                                <span className="fw-mono">
                                  <AcctLast4 value={r.accountLast4} />
                                </span>
                                <span className="fw-rname__s">{human(r.accountType)}</span>
                              </td>
                              <td className="fw-rtable__hide">
                                <StatusChip status={stateStatus(r.screening)}>
                                  {human(r.screening)}
                                </StatusChip>
                              </td>
                              <td className="fw-rtable__hide fw-rtable__end fw-muted">
                                {lastPaid(r.id) ?? t('app.recipients.not_paid')}
                              </td>
                              <td className="fw-rtable__end">
                                {manage && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={t('app.recipients.archive_named', { name: r.name })}
                                    disabled={archiving !== null}
                                    onClick={() => archive(r.id)}
                                  >
                                    {t('app.recipients.archive')}
                                  </Button>
                                )}
                              </td>
                            </tr>
                          ))}
                          {!shown.length && (
                            <tr>
                              <td colSpan={5} className="fw-pp__empty">
                                {t('app.recipients.no_match', { query })}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <EmptyState title={t('app.recipients.empty_title')}>
                    {t('app.recipients.empty_text')}
                  </EmptyState>
                )}
              </section>
              <p className="fw-row__sub">{REGION_CONFIG.recipientsSubtitle}</p>
              {current && (
                <RecipientDetail
                  r={current}
                  paid={paid.get(current.id)}
                  manage={manage}
                  archiving={archiving !== null}
                  onArchive={() => archive(current.id)}
                  onClose={() => setOpen(null)}
                />
              )}
            </div>
          );
        }}
      </Load>
    </>
  );
}
