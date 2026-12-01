import { useEffect, useRef, useState } from 'react';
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
  Card,
  Field,
  Input,
  Notice,
  PageHeader,
  StatusChip,
  Stepper,
  type Status,
} from '@ongem/design-system';
import { Select } from '../lib/Select';
import { Modal } from '../lib/ui';
import { t } from '../i18n';
import { useAsync } from '../lib/useAsync';
import { applicationLabel } from '../lib/states';
import { acceptedOwnerIds, IS_AE, type OwnerIdType } from '../region';

const ID_TEST = IS_AE ? 'id' : 'ssn';
import { useSession } from '../session';
import { Load, stateStatus } from './common';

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
    <Card title={t('app.onboarding.capture_title')}>
      <p>{t('app.onboarding.capture_intro')}</p>
      {capture && s && (
        <p data-testid="id-capture-status">
          <StatusChip status={s.status}>
            <span role="status" aria-live="polite">
              {s.text}
            </span>
          </StatusChip>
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
    </Card>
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
      <Card title={t('app.onboarding.docs_title')}>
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
                    <StatusChip status={s.status}>
                      <span data-testid={`document-status-${d.id}`}>{s.text}</span>
                    </StatusChip>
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
      </Card>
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

export function OnboardingScreen() {
  const { api } = useSession();
  const [n, setN] = useState(0);
  const refresh = () => setN((x) => x + 1);
  const apps = useAsync(() => api.applications(), [api, n]);
  const disclosures = useAsync(() => api.requiredDisclosures(), [api, n]);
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
          return (
            <>
              <Card
                title={
                  <>
                    {t('app.onboarding.status')}{' '}
                    <StatusChip status={stateStatus(app.state)}>
                      <span data-testid="application-state">{applicationLabel(app.state)}</span>
                    </StatusChip>
                  </>
                }
              >
                <Stepper
                  label={t('app.onboarding.steps')}
                  items={[
                    {
                      id: 'owners',
                      label: t('app.onboarding.step_owners'),
                      statusText: t(missing.length ? 'app.onboarding.to_do' : 'app.onboarding.done'),
                      status: missing.length ? 'pending' : 'success',
                      current: missing.length > 0,
                    },
                    {
                      id: 'confirm',
                      label: t('app.onboarding.confirm_details'),
                      statusText: t(
                        app.state === 'COLLECTING' ? 'app.onboarding.to_do' : 'app.onboarding.done',
                      ),
                      status: app.state === 'COLLECTING' ? 'pending' : 'success',
                    },
                    {
                      id: 'disclosures',
                      label: t('app.onboarding.disclosures'),
                      statusText: t(allAccepted ? 'app.onboarding.done' : 'app.onboarding.to_do'),
                      status: allAccepted ? 'success' : 'pending',
                    },
                    {
                      id: 'submit',
                      label: t('app.onboarding.submit'),
                      statusText: applicationLabel(app.state),
                      status: stateStatus(app.state),
                    },
                  ]}
                />
              </Card>
              {WAITING.includes(app.state) && (
                <Notice status="info">
                  <span role="status" aria-live="polite" data-testid="bank-waiting">
                    {t('app.onboarding.bank_waiting')}
                  </span>
                </Notice>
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
              <Card title={t('app.onboarding.owners')}>
                {threshold.status === 'success' && (
                  <p className="fw-hint" data-testid="owners-threshold">
                    {t('app.onboarding.owners_threshold', {
                      percent: String(threshold.data.collectAtOrAbove),
                    })}
                  </p>
                )}
                <ul className="fw-list">
                  {app.owners.map((o) => (
                    <li key={o.id} className="fw-row fw-row--stack" data-testid={`owner-row-${o.id}`}>
                      <span className="fw-row__main">
                        <strong>{o.name}</strong>
                        <span className="fw-row__sub">
                          {o.ownershipPercent}%{' '}
                          {o.idLast4 ? (
                            <span data-mask="">{t('app.onboarding.id_ending', { last4: o.idLast4 })}</span>
                          ) : missing.includes(o) ? (
                            t('app.onboarding.id_needed')
                          ) : (
                            t('app.onboarding.id_not_required')
                          )}
                        </span>
                      </span>
                      {missing.includes(o) && idTypes.length > 0 && (
                        <OwnerId app={app} ownerId={o.id} types={idTypes} onDone={refresh} />
                      )}
                    </li>
                  ))}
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
              </Card>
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
                <Button
                  data-testid="application-confirm"
                  disabled={busy || missing.length > 0 || overLimit}
                  onClick={() => act(() => api.confirmApplication(app.id))}
                >
                  {t('app.onboarding.confirm_details')}
                </Button>
              )}
              {app.state === 'READY_FOR_DISCLOSURES' && (
                <Card title={t('app.onboarding.disclosures')}>
                  <Disclosures list={discs} onDone={refresh} />
                  <Button
                    data-testid="application-submit"
                    disabled={busy || !allAccepted}
                    onClick={() => act(() => submitOnceRecorded(api, app.id))}
                  >
                    {t('app.onboarding.submit')}
                  </Button>
                </Card>
              )}
            </>
          );
        }}
      </Load>
    </>
  );
}
