import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '../status/StatusBadge';
import { errorText } from '../api/errors';
import { ApiError } from '../api/errors';
import type { OnGemApi } from '../api/client';
import type {
  Application,
  ApplicationDocument,
  ApplicationDocumentRequest,
  ApplicationDocuments,
  IdCapture,
  IdDocument,
  RequiredDisclosure,
} from '../api/types';
import {
  Button,
  Field,
  Input,
  Notice,
  PageHeader,
  Panel,
  StatusChip,
  type Status,
} from '@ongem/design-system';
import { Select } from '../lib/Select';
import { Modal } from '../lib/ui';
import { t } from '../i18n';
import { useAsync } from '../lib/useAsync';
import { applicationLabel } from '../lib/states';
import { acceptedOwnerIds, IS_AE, type OwnerIdType } from '../region';
import { RecordCard } from '../uae/Record';

const ID_TEST = IS_AE ? 'id' : 'ssn';
import { useSession } from '../session';
import { Load } from './common';
import { Glyph } from './glyphs';
import './documents.css';
import './support.css';
import './onboarding.css';

/**
 * An owner's ID number, by the ID types the programme accepts that are issued in this region (OG-070
 * `identifiers.ownerIdTypes`; OG-022 R18 for the region's documents).
 */
function OwnerId({
  app,
  ownerId,
  types,
  onDone,
}: {
  app: Application;
  ownerId: string;
  types: OwnerIdType[];
  onDone(): void;
}) {
  const { api } = useSession();
  const [idType, setIdType] = useState(types[0]!.idType);
  const kind = types.find((x) => x.idType === idType) ?? types[0]!;
  const [number, setNumber] = useState('');
  const [issuer, setIssuer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const country = kind.country ?? issuer;
  const valid = kind.pattern.test(number) && /^[A-Z]{2}$/.test(country);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      // The number exists only in this request and is cleared from the field right after (OG-029 R3).
      await api.putOwnerIdentity(app.id, ownerId, { idType: kind.idType, number, country });
      setNumber('');
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fw-form">
      {types.length > 1 && (
        <Field label={t('app.onboarding.id_type')}>
          <Select
            data-testid={`owner-id-type-${ownerId}`}
            value={idType}
            onChange={(v) => {
              setIdType(v);
              setNumber('');
            }}
            options={types.map((x) => ({ value: x.idType, label: x.label }))}
          />
        </Field>
      )}
      <Field label={kind.label} hint={kind.hint}>
        <Input
          data-testid={`owner-${ID_TEST}-${ownerId}`}
          data-mask=""
          inputMode={kind.numeric ? 'numeric' : 'text'}
          autoComplete="off"
          maxLength={kind.maxLength}
          value={number}
          onChange={(e) =>
            setNumber(
              kind.numeric
                ? e.target.value.replace(/\D/g, '')
                : e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
            )
          }
        />
      </Field>
      {!kind.country && (
        <Field label={t('app.onboarding.issuing_country')} hint={t('app.onboarding.issuing_country_hint')}>
          <Input
            data-testid={`owner-id-country-${ownerId}`}
            autoComplete="off"
            maxLength={2}
            value={issuer}
            onChange={(e) => setIssuer(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
          />
        </Field>
      )}
      {error && <Notice status="failure">{error}</Notice>}
      <Button
        data-testid={`owner-${ID_TEST}-save-${ownerId}`}
        disabled={!valid || busy}
        onClick={() => void save()}
      >
        {t('app.onboarding.save')}
      </Button>
    </div>
  );
}

function Disclosures({ list, onDone }: { list: RequiredDisclosure[]; onDone(): void }) {
  const { api } = useSession();
  const [open, setOpen] = useState<{ d: RequiredDisclosure; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const once = async (f: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const read = (d: RequiredDisclosure) =>
    once(async () => {
      const doc = await api.disclosureText(d.versionId);
      await api.recordDisclosure(d.versionId, 'DISPLAYED');
      setOpen({ d, text: doc.text });
    });
  const accept = () =>
    once(async () => {
      if (!open) return;
      await api.recordDisclosure(open.d.versionId, 'ACKNOWLEDGED');
      setOpen(null);
      onDone();
    });
  return (
    <>
      <ul className="fw-list">
        {list.map((d) => (
          <li key={d.versionId} className="fw-row">
            <span>{d.title}</span>
            {d.acknowledged ? (
              <StatusChip status="success">{t('app.onboarding.accepted')}</StatusChip>
            ) : (
              <Button
                size="sm"
                data-testid={`disclosure-${d.versionId}`}
                disabled={busy}
                onClick={() => void read(d)}
              >
                {t('app.onboarding.read_and_accept')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && !open && <Notice status="failure">{error}</Notice>}
      <Modal
        open={Boolean(open)}
        title={open?.d.title ?? ''}
        onClose={() => setOpen(null)}
        footer={
          <Button data-testid="disclosure-accept" disabled={busy} onClick={() => void accept()}>
            {t('app.onboarding.i_accept')}
          </Button>
        }
      >
        <p>{open?.text}</p>
        {error && <Notice status="failure">{error}</Notice>}
      </Modal>
    </>
  );
}

const DOCUMENTS: Array<{ value: IdDocument; key: string }> = [
  { value: 'DRIVERS_LICENSE', key: 'app.onboarding.doc_drivers_license' },
  { value: 'PASSPORT', key: 'app.onboarding.doc_passport' },
  { value: 'ID_CARD', key: 'app.onboarding.doc_id_card' },
];

/** How often an unfinished capture is read again while this screen is open. */
export const ID_CAPTURE_POLL_MS = 5000;

/** The capture page the bank gave, only if it is an https address; anything else is never opened. */
export function safeCaptureUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** A capture's stage in words, the same as the app's (G-111). */
/** The capture's status key in the founder status catalog. */
export function captureState(c: IdCapture): string {
  if (c.stage === 'WAITING' || c.stage === 'CAPTURED') return c.stage;
  const k = (c.kycStatus ?? '').toUpperCase();
  return k === 'ACCEPTED' || k === 'REJECTED' ? k : 'REVIEWING';
}

export function captureStatus(c: IdCapture): { status: Status; text: string } {
  if (c.stage === 'WAITING') return { status: 'pending', text: t('app.onboarding.capture_waiting') };
  if (c.stage === 'CAPTURED') return { status: 'pending', text: t('app.onboarding.capture_captured') };
  const k = (c.kycStatus ?? '').toUpperCase();
  if (k === 'ACCEPTED') return { status: 'success', text: t('app.onboarding.capture_verified') };
  if (k === 'REJECTED') return { status: 'failure', text: t('app.onboarding.capture_rejected') };
  return { status: 'pending', text: t('app.onboarding.capture_reviewing') };
}

/**
 * G-111: the founder's own ID document capture while the bank is checking the application. "Capture in this browser"
 * gets the bank's capture page (a link that opens in a new tab, https only); "Text me the link" asks the bank to text it
 * to the phone it holds. The newest session is read again until the bank has answered.
 */
function IdCaptureCard({ app }: { app: Application }) {
  const { api } = useSession();
  const [document, setDocument] = useState<IdDocument>('DRIVERS_LICENSE');
  const [capture, setCapture] = useState<IdCapture | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let alive = true;
    api.idCaptures(app.id).then(
      (list) => alive && setCapture((c) => c ?? list[0] ?? null),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, app.id]);

  const check = async () => {
    if (!capture || inFlight.current) return;
    inFlight.current = true;
    try {
      setCapture(await api.idCapture(app.id, capture.id));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
    }
  };

  const done = capture?.stage === 'VERIFIED';
  const captureId = capture?.id;
  useEffect(() => {
    if (!captureId || done) return;
    const timer = setInterval(() => void check(), ID_CAPTURE_POLL_MS);
    return () => clearInterval(timer);
  }, [captureId, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (sendSms: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setLink(null);
    try {
      const c = await api.startIdCapture(app.id, document, sendSms);
      setCapture({ ...c, captureUrl: null });
      if (!sendSms) {
        const url = safeCaptureUrl(c.captureUrl);
        if (url) setLink(url);
        else if (c.captureUrl) setError(t('app.onboarding.capture_bad_url'));
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const s = capture ? captureStatus(capture) : null;
  return (
    <Panel title={t('app.onboarding.capture_title')}>
      <p>{t('app.onboarding.capture_intro')}</p>
      {capture && s && (
        <p data-testid="id-capture-status">
          <StatusBadge
            domain="id_capture"
            state={captureState(capture)}
            tone={s.status}
            label={
              <span role="status" aria-live="polite">
                {s.text}
              </span>
            }
          />
        </p>
      )}
      {capture?.smsRequested && !done && (
        <Notice status="info">
          <span data-testid="id-capture-sms-sent">{t('app.onboarding.capture_sms_sent')}</span>
        </Notice>
      )}
      {link && (
        <Notice status="info">
          <a data-testid="id-capture-open" href={link} target="_blank" rel="noopener noreferrer">
            {t('app.onboarding.capture_open')}
          </a>{' '}
          {t('app.onboarding.capture_open_note')}
        </Notice>
      )}
      {api.kind === 'demo' && capture && !capture.smsRequested && !link && !done && (
        <Notice status="info">{t('app.onboarding.capture_demo')}</Notice>
      )}
      {error && <Notice status="failure">{error}</Notice>}
      {!done && (
        <div className="fw-form">
          <Field label={t('app.onboarding.document')}>
            <Select
              data-testid="id-capture-document"
              value={document}
              options={DOCUMENTS.map((d) => ({ value: d.value, label: t(d.key) }))}
              onChange={(v) => setDocument(v as IdDocument)}
            />
          </Field>
          <Button data-testid="id-capture-browser" disabled={busy} onClick={() => void start(false)}>
            {t('app.onboarding.capture_browser')}
          </Button>
          <Button
            variant="secondary"
            data-testid="id-capture-sms"
            disabled={busy}
            onClick={() => void start(true)}
          >
            {t('app.onboarding.capture_sms')}
          </Button>
          {capture && (
            <Button variant="secondary" data-testid="id-capture-check" onClick={() => void check()}>
              {t('app.onboarding.capture_check')}
            </Button>
          )}
        </div>
      )}
    </Panel>
  );
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const DOCUMENT_ACCEPT = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';

function documentKind(kind: string): string {
  if (kind === 'FORMATION') return t('app.onboarding.docs_kind_formation');
  if (kind === 'ADDRESS_PROOF') return t('app.onboarding.docs_kind_address');
  if (kind === 'IDENTITY') return t('app.onboarding.docs_kind_identity');
  if (kind === 'TAX_ID') return t('app.onboarding.docs_kind_tax');
  return t('app.onboarding.docs_kind_other');
}

function documentStatus(d: ApplicationDocument): { status: Status; text: string } {
  if (d.status === 'SENT_TO_BANK') return { status: 'success', text: t('app.onboarding.docs_status_sent') };
  if (d.status === 'ACCEPTED') return { status: 'success', text: t('app.onboarding.docs_status_accepted') };
  if (d.status === 'REJECTED') return { status: 'failure', text: t('app.onboarding.docs_status_rejected') };
  if (d.status === 'REPLACED') return { status: 'neutral', text: t('app.onboarding.docs_status_replaced') };
  return { status: 'pending', text: t('app.onboarding.docs_status_scanning') };
}

/** The API's refusal of a file, in the founder's words; any other error keeps the API's own text. */
function documentError(e: unknown): string {
  const code = e instanceof ApiError ? e.code : '';
  if (code === 'document_type_not_allowed') return t('app.onboarding.docs_error_type');
  if (code === 'document_too_large') return t('app.onboarding.docs_error_large');
  if (code === 'document_unreadable' || code === 'document_empty')
    return t('app.onboarding.docs_error_unreadable');
  if (code === 'document_encrypted') return t('app.onboarding.docs_error_encrypted');
  if (code === 'document_active_content') return t('app.onboarding.docs_error_active');
  if (code === 'document_rejected') return t('app.onboarding.docs_error_rejected');
  if (code === 'document_scanning_unavailable') return t('app.onboarding.docs_error_unavailable');
  if (code === 'document_request_closed') return t('app.onboarding.docs_error_closed');
  return errorText(e);
}

/** One file field with its upload button: the file is checked for size here and for everything else by the API. */
function DocumentUpload({
  testId,
  label,
  onSend,
}: {
  testId: string;
  label: string;
  onSend: (file: File) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (busy) return;
    if (!file) return setError(t('app.onboarding.docs_error_choose'));
    if (file.size > MAX_DOCUMENT_BYTES) return setError(t('app.onboarding.docs_error_large'));
    setBusy(true);
    setError(null);
    try {
      await onSend(file);
      setFile(null);
    } catch (e) {
      setError(documentError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fw-form">
      <Field label={t('app.onboarding.docs_choose')} hint={t('app.onboarding.docs_formats')}>
        <input
          data-testid={`${testId}-file`}
          type="file"
          accept={DOCUMENT_ACCEPT}
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError(null);
          }}
        />
      </Field>
      {busy && (
        <p className="fw-hint" role="status" aria-live="polite" data-testid={`${testId}-progress`}>
          <progress aria-label={t('app.onboarding.docs_uploading')} /> {t('app.onboarding.docs_uploading')}
        </p>
      )}
      {error && (
        <Notice status="failure">
          <span data-testid={`${testId}-error`}>{error}</span>
        </Notice>
      )}
      <Button data-testid={`${testId}-send`} disabled={busy} onClick={() => void send()}>
        {label}
      </Button>
    </div>
  );
}

/**
 * OG-109: the documents asked for on the application. Each open request has its own upload; the file goes to the API,
 * which reads its type from the bytes, checks it and passes it to the bank. A document this company uploaded that the
 * bank does not have yet can be replaced. Nothing here reads a document back.
 */
function DocumentsCard({ app, sent, onSent }: { app: Application; sent: boolean; onSent: () => void }) {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const docs = useAsync<ApplicationDocuments>(
    () => api.applicationDocuments(app.id),
    [api, app.id, app.state, n],
  );
  const cardRef = useRef<HTMLDivElement>(null);
  // The notification "A document is needed" links to /onboarding/documents: bring the card into view.
  useEffect(() => {
    if (window.location.pathname.endsWith('/documents') && docs.status === 'success')
      cardRef.current?.scrollIntoView?.({ block: 'start' });
  }, [docs.status]);
  if (docs.status !== 'success') return null;
  const open = docs.data.requests.filter((r) => r.state === 'OPEN');
  const shown = docs.data.documents.filter((d) => d.status !== 'REPLACED');
  if (open.length === 0 && shown.length === 0) return null;
  // The screen keeps "received" (it reloads the application, which mounts this card again).
  const done = () => {
    setN((x) => x + 1);
    onSent();
  };
  const about = (r: ApplicationDocumentRequest | ApplicationDocument, ownerName?: string | null) =>
    r.ownerId
      ? t('app.onboarding.docs_for_owner', {
          name: ownerName ?? app.owners.find((o) => o.id === r.ownerId)?.name ?? '',
        })
      : t('app.onboarding.docs_for_company');
  return (
    <div ref={cardRef} data-testid="documents-card">
      <Panel title={t('app.onboarding.docs_title')}>
        {open.length > 0 && <p className="fw-hint">{t('app.onboarding.docs_intro')}</p>}
        {sent && (
          <Notice status="success">
            <span data-testid="document-received">{t('app.onboarding.docs_received')}</span>
          </Notice>
        )}
        <ul className="fw-list">
          {open.map((r) => (
            <li key={r.id} className="fw-row fw-row--stack" data-testid={`document-request-${r.id}`}>
              <span className="fw-row__main">
                <strong>{documentKind(r.kind)}</strong>
                <span className="fw-row__sub">{about(r, r.ownerName)}</span>
                <span className="fw-row__sub">{r.message}</span>
              </span>
              <DocumentUpload
                testId={`document-request-${r.id}`}
                label={t('app.onboarding.docs_upload')}
                onSend={async (file) => {
                  await api.uploadApplicationDocument(app.id, r.id, file);
                  done();
                }}
              />
            </li>
          ))}
        </ul>
        {shown.length > 0 && (
          <>
            <p className="fw-hint">{t('app.onboarding.docs_uploaded_list')}</p>
            <ul className="fw-list">
              {shown.map((d) => {
                const s = documentStatus(d);
                return (
                  <li key={d.id} className="fw-row fw-row--stack" data-testid={`document-${d.id}`}>
                    <span className="fw-row__main">
                      <strong>{documentKind(d.kind)}</strong>
                      <span className="fw-row__sub">
                        <span data-mask="">{d.name}</span> · {about(d)}
                      </span>
                    </span>
                    <StatusBadge
                      domain="document"
                      state={d.status}
                      tone={s.status}
                      label={<span data-testid={`document-status-${d.id}`}>{s.text}</span>}
                    />
                    {d.replaceable && (
                      <DocumentUpload
                        testId={`document-replace-${d.id}`}
                        label={t('app.onboarding.docs_replace')}
                        onSend={async (file) => {
                          await api.replaceApplicationDocument(app.id, d.id, file);
                          done();
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}

/** States in which the bank is deciding (the app's "The bank's review" step). */
const WAITING = ['SUBMITTED', 'VERIFYING', 'PENDING_BANK', 'IN_REVIEW', 'MORE_INFO', 'EDD'];
/**
 * Submit. The founder's acceptances are recorded at the bank a moment after they are made, and the API refuses the
 * submit until then (409 disclosure_not_accepted), so a founder who accepted everything is not told to accept again:
 * wait until the bank has every acceptance, then submit once more.
 */
export async function submitOnceRecorded(api: OnGemApi, id: string, waitMs = 1000, tries = 20) {
  try {
    return await api.submitApplication(id);
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'disclosure_not_accepted') throw e;
    let list = await api.requiredDisclosures();
    if (!list.every((d) => d.acknowledged)) throw e;
    for (let i = 0; i < tries && !list.every((d) => d.recorded); i++) {
      await new Promise((r) => setTimeout(r, waitMs));
      list = await api.requiredDisclosures();
    }
    return api.submitApplication(id);
  }
}

/** One line of the side list: what the application still asks for, done or not. */
interface Ask {
  id: string;
  name: string;
  sub?: string;
  done: boolean;
}

/** The hero's four steps, each done, current (the first not done) or still to come. */
function HeroSteps({ steps }: { steps: Array<{ id: string; label: string; done: boolean }> }) {
  const current = steps.findIndex((x) => !x.done);
  return (
    <ol className="fw-ob-steps" aria-label={t('app.onboarding.steps')} data-testid="application-steps">
      {steps.map((x, i) => {
        const state = x.done ? 'ok' : i === current ? 'on' : '';
        return (
          <li
            key={x.id}
            className={state ? `is-${state}` : undefined}
            aria-current={i === current ? 'step' : undefined}
            data-testid={`application-step-${x.id}`}
          >
            <i aria-hidden="true">{x.done ? <Glyph name="check" size={14} /> : i + 1}</i>
            <span>{x.label}</span>
            <span className="og-visually-hidden">
              {t(x.done ? 'app.onboarding.done' : 'app.onboarding.to_do')}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function AskList({ asks }: { asks: Ask[] }) {
  const done = asks.filter((a) => a.done).length;
  const all = done === asks.length;
  return (
    <Panel title={t('app.onboarding.asks_title')} className="fw-ob-aside" data-testid="application-asks">
      <div className="fw-ob-count">
        <span>{t(all ? 'app.onboarding.asks_all_set' : 'app.onboarding.asks_progress')}</span>
        <b>{t('app.onboarding.asks_count', { done: String(done), total: String(asks.length) })}</b>
      </div>
      <div
        className="fw-ob-bar"
        role="progressbar"
        aria-label={t('app.onboarding.asks_progress')}
        aria-valuemin={0}
        aria-valuemax={asks.length}
        aria-valuenow={done}
      >
        <i style={{ inlineSize: `${asks.length ? Math.round((done / asks.length) * 100) : 0}%` }} />
      </div>
      <ul className="fw-ob-req">
        {asks.map((a) => (
          <li key={a.id} className={a.done ? 'is-done' : undefined} data-testid={`application-ask-${a.id}`}>
            <span className="fw-ob-req__d" aria-hidden="true">
              <Glyph name="check" size={12} />
            </span>
            <div>
              <div className="fw-ob-req__n">
                {a.name}
                <span className="og-visually-hidden">
                  {' '}
                  {t(a.done ? 'app.onboarding.done' : 'app.onboarding.to_do')}
                </span>
              </div>
              {a.sub && <div className="fw-ob-req__s">{a.sub}</div>}
            </div>
          </li>
        ))}
      </ul>
      <p className="fw-ob-aside__note">{t('app.onboarding.asks_note')}</p>
    </Panel>
  );
}

/** OG-022 T33: the company and owner record the UAE bank opens the account from (an AE build or an AE company). */
const RECORD_SHOWN = (region: string) => IS_AE || region === 'AE';

export function OnboardingScreen() {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const refresh = () => setN((x) => x + 1);
  const apps = useAsync(() => api.applications(), [api, n]);
  const disclosures = useAsync(() => api.requiredDisclosures(), [api, n]);
  // The company's name for the hero, from the person's memberships; the hero says "Your company" without it.
  const me = useAsync(() => api.me(), [api]);
  // OG-069: the share at or above which owners are listed and verified, as configured in ongem-core.
  const threshold = useAsync(() => api.ownerThreshold(), [api]);
  // OG-070: the onboarding rules in force (ID types, owner limit), configuration in ongem-core.
  const rules = useAsync(() => api.onboardingRules(), [api]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [documentSent, setDocumentSent] = useState(false);
  const inFlight = useRef(false);
  const act = (f: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    f()
      .then(refresh, (e) => setError(errorText(e)))
      .finally(() => {
        inFlight.current = false;
        setBusy(false);
      });
  };
  return (
    <>
      <PageHeader title={t('app.onboarding.title')} subtitle={t('app.onboarding.subtitle')} />
      <Load state={apps} label="application">
        {(list) => {
          const app = list[0];
          if (!app) return <Notice status="info">{t('app.onboarding.no_application')}</Notice>;
          const missing = app.owners.filter((o) => app.requirements.includes(`owner_id_missing:${o.id}`));
          const discs = disclosures.status === 'success' ? disclosures.data : [];
          const idTypes =
            rules.status === 'success' ? acceptedOwnerIds(rules.data.identifiers.ownerIdTypes) : [];
          const maxOwners = rules.status === 'success' ? rules.data.ownerLimits.maxOwners : null;
          const overLimit = maxOwners !== null && app.owners.length > maxOwners;
          const allAccepted = discs.every((d) => d.acknowledged);
          const confirmed = app.state !== 'COLLECTING';
          const sent = !['COLLECTING', 'READY_FOR_DISCLOSURES'].includes(app.state);
          const company =
            me.status === 'success'
              ? me.data.memberships.find((m) => m.companyId === app.companyId)?.companyName
              : undefined;
          const steps = [
            { id: 'owners', label: t('app.onboarding.step_owners'), done: missing.length === 0 },
            { id: 'confirm', label: t('app.onboarding.confirm_details'), done: confirmed },
            {
              id: 'disclosures',
              label: t('app.onboarding.disclosures'),
              done: confirmed && disclosures.status === 'success' && allAccepted,
            },
            { id: 'submit', label: t('app.onboarding.submit'), done: sent },
          ];
          const asks: Ask[] = [
            ...app.owners.map((o) => ({
              id: `owner-${o.id}`,
              name: t('app.onboarding.ask_owner', { name: o.name }),
              sub: t('app.onboarding.ask_owner_sub', { percent: String(o.ownershipPercent) }),
              done: !missing.includes(o),
            })),
            {
              id: 'confirm',
              name: t('app.onboarding.confirm_details'),
              sub: t('app.onboarding.ask_confirm_sub'),
              done: confirmed,
            },
            ...discs.map((d) => ({
              id: `disclosure-${d.versionId}`,
              name: d.title,
              sub: t('app.onboarding.ask_disclosure_sub'),
              done: d.acknowledged,
            })),
            {
              id: 'submit',
              name: t('app.onboarding.submit'),
              sub: t('app.onboarding.ask_submit_sub'),
              done: sent,
            },
          ];
          const doneCount = asks.filter((a) => a.done).length;
          return (
            <>
              <section className="fw-ob-hero" aria-labelledby="ob-hero-company">
                <div className="fw-ob-hero__in">
                  <svg className="fw-ob-hero__art" viewBox="0 0 300 300" aria-hidden="true">
                    <circle cx="150" cy="150" r="140" />
                    <circle cx="150" cy="150" r="104" />
                    <circle cx="150" cy="150" r="68" />
                  </svg>
                  <div className="fw-ob-hero__copy">
                    <p className="fw-help-hero__lbl">{t('app.onboarding.hero_label')}</p>
                    <h2 id="ob-hero-company" className="fw-ob-hero__co">
                      {company || t('app.onboarding.hero_company')}
                    </h2>
                    <div className="fw-ob-hero__stats">
                      <span className="fw-ob-stat">
                        {t('app.onboarding.status')}{' '}
                        <StatusBadge
                          domain="application"
                          state={app.state}
                          label={<b data-testid="application-state">{applicationLabel(app.state)}</b>}
                        />
                      </span>
                      <span className="fw-ob-stat">
                        <Glyph name="doc" size={14} />
                        {t('app.onboarding.hero_done', {
                          done: String(doneCount),
                          total: String(asks.length),
                        })}
                      </span>
                      <span className="fw-ob-stat">
                        <Glyph name="users" size={14} />
                        {t('app.onboarding.hero_owners', { count: String(app.owners.length) })}
                      </span>
                    </div>
                  </div>
                  <HeroSteps steps={steps} />
                </div>
              </section>
              <div className="fw-ob">
                <div className="fw-ob__main">
                  {WAITING.includes(app.state) && (
                    <div className="fw-ob-note fw-ob-note--info">
                      <Glyph name="clock" size={16} />
                      <span role="status" aria-live="polite" data-testid="bank-waiting">
                        {t('app.onboarding.bank_waiting')}
                      </span>
                    </div>
                  )}
                  {error && <Notice status="failure">{error}</Notice>}
                  <DocumentsCard
                    app={app}
                    sent={documentSent}
                    onSent={() => {
                      setDocumentSent(true);
                      refresh();
                    }}
                  />
                  {WAITING.includes(app.state) && <IdCaptureCard app={app} />}
                  {RECORD_SHOWN(api.region) && <RecordCard app={app} />}
                  <Panel title={t('app.onboarding.owners')} className="fw-ob-owners">
                    {threshold.status === 'success' && (
                      <p className="fw-ob-lead" data-testid="owners-threshold">
                        {t('app.onboarding.owners_threshold', {
                          percent: String(threshold.data.collectAtOrAbove),
                        })}
                      </p>
                    )}
                    <ul className="fw-ob-people">
                      {app.owners.map((o) => {
                        const needs = missing.includes(o);
                        return (
                          <li key={o.id} className="fw-ob-owner" data-testid={`owner-row-${o.id}`}>
                            <div className="fw-ob-owner__top">
                              <span className="fw-ob-owner__av" aria-hidden="true">
                                {o.name
                                  .split(/\s+/)
                                  .filter(Boolean)
                                  .slice(0, 2)
                                  .map((w) => w[0])
                                  .join('')
                                  .toUpperCase()}
                              </span>
                              <span className="fw-ob-owner__t">
                                <strong>{o.name}</strong>
                                <span className="fw-ob-owner__s">
                                  {o.ownershipPercent}%{' '}
                                  {o.idLast4 ? (
                                    <span data-mask="">
                                      {t('app.onboarding.id_ending', { last4: o.idLast4 })}
                                    </span>
                                  ) : needs ? (
                                    t('app.onboarding.id_needed')
                                  ) : (
                                    t('app.onboarding.id_not_required')
                                  )}
                                </span>
                              </span>
                              <StatusBadge domain="onboarding_step" state={needs ? 'TO_DO' : 'DONE'} />
                            </div>
                            {needs && idTypes.length > 0 && (
                              <OwnerId app={app} ownerId={o.id} types={idTypes} onDone={refresh} />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {missing.length > 0 && rules.status !== 'loading' && idTypes.length === 0 && (
                      <Notice
                        status="failure"
                        action={
                          <Button variant="secondary" onClick={rules.reload}>
                            {t('app.common.try_again')}
                          </Button>
                        }
                      >
                        <span data-testid="owner-id-types-unavailable">
                          {t('app.onboarding.id_types_unavailable')}
                        </span>
                      </Notice>
                    )}
                  </Panel>
                  {app.state === 'COLLECTING' && overLimit && (
                    <Notice status="failure">
                      <span data-testid="owner-limit">
                        {t('app.onboarding.owner_limit', {
                          max: String(maxOwners),
                          count: String(app.owners.length),
                        })}
                      </span>
                    </Notice>
                  )}
                  {app.state === 'COLLECTING' && (
                    <div className="fw-ob-actions">
                      <Button
                        data-testid="application-confirm"
                        disabled={busy || missing.length > 0 || overLimit}
                        onClick={() => act(() => api.confirmApplication(app.id))}
                      >
                        {t('app.onboarding.confirm_details')}
                      </Button>
                    </div>
                  )}
                  {app.state === 'READY_FOR_DISCLOSURES' && (
                    <Panel title={t('app.onboarding.disclosures')}>
                      <Disclosures list={discs} onDone={refresh} />
                      <div className="fw-ob-actions">
                        <Button
                          data-testid="application-submit"
                          disabled={busy || !allAccepted}
                          onClick={() => act(() => submitOnceRecorded(api, app.id))}
                        >
                          {t('app.onboarding.submit')}
                        </Button>
                      </div>
                    </Panel>
                  )}
                </div>
                <AskList asks={asks} />
              </div>
            </>
          );
        }}
      </Load>
    </>
  );
}
