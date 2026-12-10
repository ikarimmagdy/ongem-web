import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { StatusBadge } from '../status/StatusBadge';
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
import type { Payment, Recipient, RecipientAddress } from '../api/types';
import { formatDate, formatMinor } from '../lib/format';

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

/** The bank takes at most 35 characters per address line. */
export const ADDRESS_LINE_MAX = 35;

/**
 * OG-022 AE: the bank needs the payee's address in English letters (it refuses Arabic characters): line 1 required,
 * line 2 optional, each at most 35 printable ASCII characters.
 */
export function addressErrors(line1: string, line2: string) {
  const check = (v: string, required: boolean) => {
    const x = v.trim();
    if (!x) return required ? t('app.recipients.error_address_required') : undefined;
    if (x.length > ADDRESS_LINE_MAX) return t('app.recipients.error_address_length');
    return /^[\x20-\x7E]+$/.test(x) ? undefined : t('app.recipients.error_address_latin');
  };
  return { line1: check(line1, true), line2: check(line2, false) };
}

/** The address as sent: line 2 only when given. */
function addressOf(line1: string, line2: string): RecipientAddress {
  return { line1: line1.trim(), ...(line2.trim() ? { line2: line2.trim() } : {}) };
}

/** The address on one line, for the recipient's details. */
function addressText(a: RecipientAddress) {
  return [a.line1, a.line2, a.city, a.region, a.postalCode].filter((x) => x?.trim()).join(', ');
}

function AddressFields({
  line1,
  line2,
  setLine1,
  setLine2,
  errors,
}: {
  line1: string;
  line2: string;
  setLine1(v: string): void;
  setLine2(v: string): void;
  errors: ReturnType<typeof addressErrors>;
}) {
  return (
    <div className="fw-form" data-testid="recipient-address-form">
      <Field
        label={t('app.recipients.address_line1_label')}
        hint={t('app.recipients.address_hint')}
        error={errors.line1}
      >
        <Input
          data-testid="recipient-address-line1"
          autoComplete="off"
          dir="ltr"
          value={line1}
          onChange={(e) => setLine1(e.target.value)}
        />
      </Field>
      <Field label={t('app.recipients.address_line2_label')} error={errors.line2}>
        <Input
          data-testid="recipient-address-line2"
          autoComplete="off"
          dir="ltr"
          value={line2}
          onChange={(e) => setLine2(e.target.value)}
        />
      </Field>
    </div>
  );
}

const NO_ADDRESS_ERRORS = { line1: undefined, line2: undefined };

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
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [addrErrors, setAddrErrors] = useState<ReturnType<typeof addressErrors>>(NO_ADDRESS_ERRORS);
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
    const addr = IS_AE ? addressErrors(line1, line2) : NO_ADDRESS_ERRORS;
    setAddrErrors(addr);
    if (errs.name || errs.routing || errs.account || addr.line1 || addr.line2) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api.createRecipient(
        IS_AE
          ? {
              kind: 'BUSINESS',
              name: name.trim(),
              iban: normaliseIban(account),
              accountType: 'CHECKING',
              address: addressOf(line1, line2),
            }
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
      setLine1('');
      setLine2('');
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
      ) : null}
      {IS_AE ? (
        <AddressFields
          line1={line1}
          line2={line2}
          setLine1={setLine1}
          setLine2={setLine2}
          errors={addrErrors}
        />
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

/**
 * OG-022 AE: change a recipient's name or address (the bank needs an address before it pays). ongem-core keeps a new
 * version with the reason; a blank IBAN keeps the current account.
 */
function EditRecipient({ r, onDone, onCancel }: { r: Recipient; onDone(): void; onCancel(): void }) {
  const { api } = useSession();
  const toast = useToast();
  const [name, setName] = useState(r.name);
  const [line1, setLine1] = useState(r.address?.line1 ?? '');
  const [line2, setLine2] = useState(r.address?.line2 ?? '');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ name?: string; reason?: string }>({});
  const [addrErrors, setAddrErrors] = useState<ReturnType<typeof addressErrors>>(NO_ADDRESS_ERRORS);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    const errs = {
      name: name.trim() ? undefined : t('app.recipients.error_name'),
      reason: reason.trim() ? undefined : t('app.recipients.error_reason'),
    };
    const addr = addressErrors(line1, line2);
    setErrors(errs);
    setAddrErrors(addr);
    if (errs.name || errs.reason || addr.line1 || addr.line2) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const changed = await api.updateRecipient(r.id, {
        kind: r.kind,
        name: name.trim(),
        iban: '',
        accountType: r.accountType,
        address: addressOf(line1, line2),
        reason: reason.trim(),
      });
      toast.show(t('app.recipients.edited', { name: changed.name }), 'success');
      onDone();
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <form className="fw-form" onSubmit={submit} noValidate data-testid="recipient-edit-form">
      <Field label={t('app.recipients.name_label')} error={errors.name}>
        <Input data-testid="recipient-edit-name" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <AddressFields
        line1={line1}
        line2={line2}
        setLine1={setLine1}
        setLine2={setLine2}
        errors={addrErrors}
      />
      <Field label={t('app.recipients.reason_label')} error={errors.reason}>
        <Input
          data-testid="recipient-edit-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      {failure && <Notice status="failure">{failure}</Notice>}
      <div className="fw-actions">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          {t('app.common.cancel')}
        </Button>
        <Button type="submit" data-testid="recipient-edit-save" disabled={busy}>
          {t('app.recipients.edit_save')}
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
  editing = false,
  onEdited,
}: {
  r: Recipient;
  paid?: { count: number; delivered: number; list: Payment[] };
  manage: boolean;
  archiving: boolean;
  onArchive(): void;
  onClose(): void;
  /** OG-022 AE: open on the edit form (a payment failed for want of an address). */
  editing?: boolean;
  onEdited?(): void;
}) {
  const { can } = useSession();
  const navigate = useNavigate();
  const canEdit = IS_AE && manage;
  const [edit, setEdit] = useState(editing && canEdit);
  if (edit)
    return (
      <Drawer title={t('app.recipients.edit_title')} onClose={onClose} testId="recipient-drawer">
        <EditRecipient
          r={r}
          onCancel={() => setEdit(false)}
          onDone={() => {
            setEdit(false);
            onEdited?.();
          }}
        />
      </Drawer>
    );
  return (
    <Drawer
      title={t('app.recipients.detail_title')}
      onClose={onClose}
      testId="recipient-drawer"
      footer={
        <>
          {canEdit && (
            <Button
              variant="secondary"
              data-testid="recipient-edit"
              aria-label={t('app.recipients.edit_named', { name: r.name })}
              onClick={() => setEdit(true)}
            >
              {t('app.recipients.edit')}
            </Button>
          )}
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
          ...(r.address?.line1
            ? [
                {
                  label: t('app.recipients.address_label'),
                  value: (
                    <span data-testid="recipient-address" data-mask="" dir="ltr">
                      {addressText(r.address)}
                    </span>
                  ),
                },
              ]
            : []),
          {
            label: t('app.recipients.col_screening'),
            value: <StatusBadge domain="recipient" state={r.screening} />,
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
                    <StatusBadge domain="payment" state={p.state} explain={false} />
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
  const editId = q.get('edit');
  const [open, setOpen] = useState<string | null>(editId);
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
                                <StatusBadge domain="recipient" state={r.screening} />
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
                  key={current.id}
                  r={current}
                  paid={paid.get(current.id)}
                  manage={manage}
                  archiving={archiving !== null}
                  onArchive={() => archive(current.id)}
                  onClose={() => setOpen(null)}
                  editing={current.id === editId}
                  onEdited={() => setN((x) => x + 1)}
                />
              )}
            </div>
          );
        }}
      </Load>
    </>
  );
}
