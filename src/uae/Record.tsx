import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Field, Input, Notice, PageHeader, Panel, StatusPill, TextArea } from '@ongem/design-system';
import { Select } from '../lib/Select';
import { useAsync } from '../lib/useAsync';
import { formatBankDate, formatDate, minorToDecimal } from '../lib/format';
import { parseAmount } from '../lib/amount';
import type { Application } from '../api/types';
import { has, t } from '../i18n';
import { useSession } from '../session';
import { RECORD_DOCUMENTS, REGION_CONFIG } from '../region';
import { DateInput, Load, currencyPrefix, PrefixedInput } from '../screens/common';
import {
  SELF_CERTIFICATION_DRAFT,
  uaeOf,
  type CompanyProfile,
  type CompanyRecordView,
  type Counterparty,
  type CorporateShareholder,
  type ExpectedVolumes,
  type IdentityDocumentInput,
  type Licence,
  type OwnerRecordView,
  type PartyCheckFailure,
  type Residency,
} from './api';
import { countriesOf, countryOf, useAction } from './common';

const MAX_ROWS = 20;
const blank = (v: string) => (v.trim() ? v.trim() : null);
const tToday = () => new Date().toISOString().slice(0, 10);

/** The sentence for one failed party check, in the reader's language; never the server's English. */
export function checkText(c: PartyCheckFailure, record: CompanyRecordView): string {
  const name = c.partyId
    ? (record.owners.find((o) => o.ownerId === c.partyId)?.name ?? t('app.record.check.company'))
    : t('app.record.check.company');
  const k = `app.record.check.${c.code}`;
  return has(k) ? t(k, { name }) : t('app.record.check.other', { name });
}

function Checks({ record }: { record: CompanyRecordView }) {
  return (
    <Panel title={t('app.record.checks_title')} data-testid="record-checks">
      {record.checks.length ? (
        <ul className="fw-uae-checks">
          {record.checks.map((c, i) => (
            <li key={`${c.code}-${c.partyId ?? 'company'}-${i}`} data-testid={`record-check-${c.code}`}>
              {checkText(c, record)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="fw-uae-ok" data-testid="record-checks-ok">
          {t('app.record.checks_ok')}
        </p>
      )}
    </Panel>
  );
}

function Saved({ show }: { show: boolean }) {
  return show ? (
    <span role="status" className="fw-uae-ok">
      {t('app.uae.saved')}
    </span>
  ) : null;
}

// ---------- Licence

function LicencePanel({
  app,
  record,
  onSaved,
}: {
  app: Application;
  record: CompanyRecordView;
  onSaved(r: CompanyRecordView): void;
}) {
  const { api } = useSession();
  const l = record.company.licence ?? {};
  const [number, setNumber] = useState(l.number ?? '');
  const [authority, setAuthority] = useState(l.issuingAuthority ?? '');
  const [issued, setIssued] = useState(l.issuedOn ?? '');
  const [expires, setExpires] = useState(l.expiresOn ?? '');
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const order = !!issued && !!expires && expires <= issued;
  const expired = !!l.expiresOn && l.expiresOn <= tToday();
  const save = () => {
    if (order) return;
    const body: Licence = {
      number: blank(number),
      issuingAuthority: blank(authority),
      issuedOn: issued || null,
      expiresOn: expires || null,
    };
    void action.run(
      (key) => uaeOf(api).putLicence(app.id, body, key),
      (r) => {
        setSaved(true);
        onSaved(r);
      },
    );
  };
  return (
    <Panel title={t('app.record.section_licence')} data-testid="record-licence">
      {l.expiresOn &&
        (expired ? (
          <Notice status="failure">
            <span data-testid="licence-expired">
              {t('app.record.licence_expired', { date: formatBankDate(l.expiresOn) })}
            </span>
          </Notice>
        ) : (
          <p className="fw-uae-note" data-testid="licence-valid">
            {t('app.record.licence_expires_on', { date: formatBankDate(l.expiresOn) })}
          </p>
        ))}
      <div className="fw-uae-form fw-uae-form--2">
        <Field label={t('app.record.licence_number')}>
          <Input
            data-testid="licence-number"
            data-mask=""
            value={number}
            maxLength={200}
            onChange={(e) => setNumber(e.target.value)}
          />
        </Field>
        <Field label={t('app.record.licence_authority')}>
          <Input
            data-testid="licence-authority"
            value={authority}
            maxLength={200}
            onChange={(e) => setAuthority(e.target.value)}
          />
        </Field>
        <Field label={t('app.record.licence_issued')}>
          <DateInput data-testid="licence-issued" value={issued} onChange={setIssued} />
        </Field>
        <Field
          label={t('app.record.licence_expires')}
          error={order ? t('app.record.licence_dates_order') : undefined}
        >
          <DateInput data-testid="licence-expires" value={expires} onChange={setExpires} />
        </Field>
      </div>
      {app.state !== 'COLLECTING' && <p className="fw-uae-note">{t('app.record.licence_renew_note')}</p>}
      {action.error && <Notice status="failure">{action.error}</Notice>}
      <div className="fw-uae-actions">
        <Saved show={saved} />
        <Button data-testid="licence-save" disabled={action.busy || order} onClick={save}>
          {app.state === 'COLLECTING' ? t('app.uae.save') : t('app.record.licence_renew')}
        </Button>
      </div>
    </Panel>
  );
}

// ---------- Company

type VolumeKey = Exclude<keyof ExpectedVolumes, 'currency'>;
const MONEY: VolumeKey[] = [
  'monthlyIncomingMinor',
  'monthlyOutgoingMinor',
  'annualTurnoverMinor',
  'averageTransactionMinor',
];
const COUNTS: VolumeKey[] = ['monthlyIncomingCount', 'monthlyOutgoingCount'];
const VOLUME_LABEL: Record<VolumeKey, string> = {
  monthlyIncomingMinor: 'app.record.monthly_incoming',
  monthlyIncomingCount: 'app.record.monthly_incoming_count',
  monthlyOutgoingMinor: 'app.record.monthly_outgoing',
  monthlyOutgoingCount: 'app.record.monthly_outgoing_count',
  annualTurnoverMinor: 'app.record.annual_turnover',
  averageTransactionMinor: 'app.record.average_transaction',
};

function CompanyPanel({
  app,
  record,
  onSaved,
}: {
  app: Application;
  record: CompanyRecordView;
  onSaved(r: CompanyRecordView): void;
}) {
  const { api } = useSession();
  const c = record.company;
  const currency = c.expectedVolumes?.currency ?? REGION_CONFIG.currency;
  const locked = app.state !== 'COLLECTING';
  const [text, setText] = useState({
    legalForm: c.legalForm ?? '',
    industry: c.industry ?? '',
    sector: c.sector ?? '',
    businessDescription: c.businessDescription ?? '',
    ownershipStructure: c.ownershipStructure ?? '',
    vatNumber: c.vatNumber ?? '',
    vatMissingReason: c.vatMissingReason ?? '',
    noCounterpartiesReason: c.noCounterpartiesReason ?? '',
  });
  const [volumes, setVolumes] = useState<Record<VolumeKey, string>>(() => {
    const v = c.expectedVolumes;
    const out = {} as Record<VolumeKey, string>;
    for (const k of MONEY)
      out[k] = v?.[k] != null ? minorToDecimal({ amountMinor: v[k] as number, currency }) : '';
    for (const k of COUNTS) out[k] = v?.[k] != null ? String(v[k]) : '';
    return out;
  });
  const [holders, setHolders] = useState(
    c.corporateShareholders.map((h) => ({ ...h, country: h.country, percent: String(h.ownershipPercent) })),
  );
  const [parties, setParties] = useState(c.counterparties.map((p) => ({ ...p, country: p.country ?? '' })));
  const [touched, setTouched] = useState(false);
  const [saved, setSaved] = useState(false);
  const action = useAction();

  const vatBoth = !!text.vatNumber.trim() && !!text.vatMissingReason.trim();
  const volumeError = (k: VolumeKey): string | undefined => {
    const v = volumes[k].trim();
    if (!v) return undefined;
    if (COUNTS.includes(k)) return /^\d+$/.test(v) ? undefined : t('app.record.count_invalid');
    const r = parseAmount(v, currency);
    return r.ok && r.minor >= 0 ? undefined : t('app.record.amount_invalid');
  };
  const holderErrors = holders.map((h) => ({
    name: !h.legalName.trim() ? t('app.record.required') : undefined,
    country: !countryOf(h.country) ? t('app.record.country_invalid') : undefined,
    percent:
      !/^\d+$/.test(h.percent) || Number(h.percent) < 1 || Number(h.percent) > 100
        ? t('app.record.shareholder_percent_range')
        : undefined,
  }));
  const partyErrors = parties.map((p) => ({
    name: !p.name.trim() ? t('app.record.required') : undefined,
    country: p.country.trim() && !countryOf(p.country) ? t('app.record.country_invalid') : undefined,
  }));
  const invalid =
    vatBoth ||
    [...MONEY, ...COUNTS].some((k) => volumeError(k)) ||
    holderErrors.some((e) => e.name || e.country || e.percent) ||
    partyErrors.some((e) => e.name || e.country);

  const save = () => {
    setTouched(true);
    if (invalid) return;
    const expectedVolumes: ExpectedVolumes = { currency };
    for (const k of MONEY) {
      const r = parseAmount(volumes[k], currency);
      expectedVolumes[k] = r.ok ? r.minor : null;
    }
    for (const k of COUNTS) expectedVolumes[k] = volumes[k].trim() ? Number(volumes[k]) : null;
    const profile: CompanyProfile = {
      legalForm: blank(text.legalForm),
      industry: blank(text.industry),
      sector: blank(text.sector),
      businessDescription: blank(text.businessDescription),
      ownershipStructure: blank(text.ownershipStructure),
      vatNumber: blank(text.vatNumber),
      vatMissingReason: blank(text.vatMissingReason),
      licence: c.licence ?? null,
      expectedVolumes,
      corporateShareholders: holders.map((h): CorporateShareholder => ({
        legalName: h.legalName.trim(),
        country: countryOf(h.country)!,
        registrationNumber: blank(h.registrationNumber ?? ''),
        ownershipPercent: Number(h.percent),
      })),
      counterparties: parties.map((p): Counterparty => ({
        name: p.name.trim(),
        country: countryOf(p.country),
        kind: p.kind,
      })),
      noCounterpartiesReason: parties.length ? null : blank(text.noCounterpartiesReason),
    };
    void action.run(
      (key) => uaeOf(api).putCompany(app.id, profile, key),
      (r) => {
        setSaved(true);
        onSaved(r);
      },
    );
  };
  const textField = (k: keyof typeof text, label: string, long = false, error?: string) => (
    <Field label={t(label)} error={error}>
      {long ? (
        <TextArea
          data-testid={`company-${k}`}
          value={text[k]}
          disabled={locked}
          maxLength={4000}
          onChange={(e) => setText((x) => ({ ...x, [k]: e.target.value }))}
        />
      ) : (
        <Input
          data-testid={`company-${k}`}
          value={text[k]}
          disabled={locked}
          maxLength={200}
          onChange={(e) => setText((x) => ({ ...x, [k]: e.target.value }))}
        />
      )}
    </Field>
  );
  return (
    <>
      <Panel title={t('app.record.section_company')} data-testid="record-company">
        <div className="fw-uae-form fw-uae-form--2">
          <Field label={t('app.record.legal_form')} hint={t('app.record.legal_form_hint')}>
            <Input
              data-testid="company-legalForm"
              value={text.legalForm}
              disabled={locked}
              maxLength={200}
              onChange={(e) => setText((x) => ({ ...x, legalForm: e.target.value }))}
            />
          </Field>
          {textField('industry', 'app.record.industry')}
          {textField('sector', 'app.record.sector')}
          {textField('ownershipStructure', 'app.record.ownership_structure')}
          {textField(
            'vatNumber',
            'app.record.vat_number',
            false,
            touched && vatBoth ? t('app.record.vat_one_of') : undefined,
          )}
          {textField('vatMissingReason', 'app.record.vat_missing_reason')}
        </div>
        {textField('businessDescription', 'app.record.business_description', true)}
      </Panel>
      <Panel title={t('app.record.volumes_title')} data-testid="record-volumes">
        <div className="fw-uae-form fw-uae-form--2">
          {[...MONEY, ...COUNTS].map((k) => (
            <Field key={k} label={t(VOLUME_LABEL[k])} error={touched ? volumeError(k) : undefined}>
              {MONEY.includes(k) ? (
                <PrefixedInput
                  prefix={currencyPrefix()}
                  inputMode="decimal"
                  data-mask=""
                  data-testid={`volume-${k}`}
                  disabled={locked}
                  value={volumes[k]}
                  onChange={(e) => setVolumes((x) => ({ ...x, [k]: e.target.value }))}
                />
              ) : (
                <Input
                  inputMode="numeric"
                  data-testid={`volume-${k}`}
                  disabled={locked}
                  value={volumes[k]}
                  onChange={(e) => setVolumes((x) => ({ ...x, [k]: e.target.value }))}
                />
              )}
            </Field>
          ))}
        </div>
      </Panel>
      <Panel title={t('app.record.shareholders_title')} data-testid="record-shareholders">
        {!holders.length && <p className="fw-uae-note">{t('app.record.shareholders_none')}</p>}
        {holders.map((h, i) => (
          <div className="fw-uae-repeat" key={i} data-testid={`shareholder-${i}`}>
            <Field
              label={t('app.record.shareholder_name')}
              error={touched ? holderErrors[i]?.name : undefined}
            >
              <Input
                value={h.legalName}
                disabled={locked}
                onChange={(e) =>
                  setHolders((x) => x.map((y, j) => (j === i ? { ...y, legalName: e.target.value } : y)))
                }
              />
            </Field>
            <Field
              label={t('app.record.shareholder_country')}
              hint={t('app.uae.country_hint')}
              error={touched ? holderErrors[i]?.country : undefined}
            >
              <Input
                value={h.country}
                maxLength={2}
                disabled={locked}
                onChange={(e) =>
                  setHolders((x) => x.map((y, j) => (j === i ? { ...y, country: e.target.value } : y)))
                }
              />
            </Field>
            <Field label={t('app.record.shareholder_reg')}>
              <Input
                value={h.registrationNumber ?? ''}
                disabled={locked}
                onChange={(e) =>
                  setHolders((x) =>
                    x.map((y, j) => (j === i ? { ...y, registrationNumber: e.target.value } : y)),
                  )
                }
              />
            </Field>
            <Field
              label={t('app.record.shareholder_percent')}
              error={touched ? holderErrors[i]?.percent : undefined}
            >
              <Input
                inputMode="numeric"
                value={h.percent}
                disabled={locked}
                onChange={(e) =>
                  setHolders((x) => x.map((y, j) => (j === i ? { ...y, percent: e.target.value } : y)))
                }
              />
            </Field>
            {!locked && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setHolders((x) => x.filter((_, j) => j !== i))}
              >
                {t('app.uae.remove')}
              </Button>
            )}
          </div>
        ))}
        {!locked && holders.length < MAX_ROWS && (
          <Button
            variant="secondary"
            size="sm"
            data-testid="shareholder-add"
            onClick={() =>
              setHolders((x) => [
                ...x,
                { legalName: '', country: '', registrationNumber: '', ownershipPercent: 0, percent: '' },
              ])
            }
          >
            {t('app.record.add_shareholder')}
          </Button>
        )}
      </Panel>
      <Panel title={t('app.record.counterparties_title')} data-testid="record-counterparties">
        {parties.map((p, i) => (
          <div className="fw-uae-repeat" key={i} data-testid={`counterparty-${i}`}>
            <Field
              label={t('app.record.counterparty_name')}
              error={touched ? partyErrors[i]?.name : undefined}
            >
              <Input
                value={p.name}
                disabled={locked}
                onChange={(e) =>
                  setParties((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))
                }
              />
            </Field>
            <Field label={t('app.record.counterparty_kind')}>
              <Select
                value={p.kind}
                disabled={locked}
                onChange={(v) =>
                  setParties((x) =>
                    x.map((y, j) => (j === i ? { ...y, kind: v as Counterparty['kind'] } : y)),
                  )
                }
                options={[
                  { value: 'SUPPLIER', label: t('app.record.kind_supplier') },
                  { value: 'CUSTOMER', label: t('app.record.kind_customer') },
                ]}
              />
            </Field>
            <Field
              label={t('app.record.shareholder_country')}
              hint={t('app.uae.country_hint')}
              error={touched ? partyErrors[i]?.country : undefined}
            >
              <Input
                value={p.country}
                maxLength={2}
                disabled={locked}
                onChange={(e) =>
                  setParties((x) => x.map((y, j) => (j === i ? { ...y, country: e.target.value } : y)))
                }
              />
            </Field>
            {!locked && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setParties((x) => x.filter((_, j) => j !== i))}
              >
                {t('app.uae.remove')}
              </Button>
            )}
          </div>
        ))}
        {!locked && parties.length < MAX_ROWS && (
          <Button
            variant="secondary"
            size="sm"
            data-testid="counterparty-add"
            onClick={() => setParties((x) => [...x, { name: '', country: '', kind: 'SUPPLIER' }])}
          >
            {t('app.record.add_counterparty')}
          </Button>
        )}
        {!parties.length && textField('noCounterpartiesReason', 'app.record.no_counterparties_reason')}
        {action.error && <Notice status="failure">{action.error}</Notice>}
        {!locked && (
          <div className="fw-uae-actions">
            <Saved show={saved} />
            <Button data-testid="company-save" disabled={action.busy} onClick={save}>
              {t('app.uae.save')}
            </Button>
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------- Owners

interface DocRow {
  type: string;
  issuingCountry: string;
  number: string;
  numberLast4: string | null;
  issuedOn: string;
  expiresOn: string;
}

const docLabel = (type: string) =>
  has(`app.record.doc.${type.toLowerCase()}`)
    ? t(`app.record.doc.${type.toLowerCase()}`)
    : type.replace(/_/g, ' ').toLowerCase();

function OwnerPanel({
  app,
  owner,
  onSaved,
}: {
  app: Application;
  owner: OwnerRecordView;
  onSaved(r: CompanyRecordView): void;
}) {
  const { api } = useSession();
  const locked = app.state !== 'COLLECTING';
  const [nationality, setNationality] = useState(owner.nationality ?? '');
  const [birthCountry, setBirthCountry] = useState(owner.birthCountry ?? '');
  const [residency, setResidency] = useState<string>(owner.residency ?? '');
  const [signatory, setSignatory] = useState(owner.authorisedSignatory);
  const [docs, setDocs] = useState<DocRow[]>(
    owner.documents.map((d) => ({
      type: d.type,
      issuingCountry: d.issuingCountry,
      number: '',
      numberLast4: d.numberLast4 ?? null,
      issuedOn: d.issuedOn ?? '',
      expiresOn: d.expiresOn ?? '',
    })),
  );
  const [usPerson, setUsPerson] = useState(owner.usPerson == null ? '' : owner.usPerson ? 'yes' : 'no');
  const [citizenships, setCitizenships] = useState(owner.otherCitizenships.join(', '));
  const [taxResidencies, setTaxResidencies] = useState(owner.taxResidencies.join(', '));
  const [tin, setTin] = useState('');
  const [tinCountry, setTinCountry] = useState(owner.tinCountry ?? '');
  const [noTinReason, setNoTinReason] = useState(owner.noTinReason ?? '');
  const [confirmed, setConfirmed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [saved, setSaved] = useState(false);
  const action = useAction();

  const docErrors = docs.map((d, i) => ({
    country: !countryOf(d.issuingCountry) ? t('app.record.country_invalid') : undefined,
    dates:
      d.issuedOn && d.expiresOn && d.expiresOn <= d.issuedOn
        ? t('app.record.licence_dates_order')
        : undefined,
    duplicate: docs.some(
      (o, j) =>
        j < i && o.type === d.type && o.issuingCountry.toUpperCase() === d.issuingCountry.toUpperCase(),
    )
      ? t('app.record.doc_duplicate')
      : undefined,
  }));
  const countryError = (v: string) =>
    v.trim() && !countryOf(v) ? t('app.record.country_invalid') : undefined;
  const listError = (v: string) =>
    v.trim() && !countriesOf(v) ? t('app.record.country_invalid') : undefined;
  const invalid =
    docErrors.some((e) => e.country || e.dates || e.duplicate) ||
    !!countryError(nationality) ||
    !!countryError(birthCountry) ||
    !!countryError(tinCountry) ||
    !!listError(citizenships) ||
    !!listError(taxResidencies) ||
    !confirmed;

  const save = () => {
    setTouched(true);
    if (invalid) return;
    const documents: IdentityDocumentInput[] = docs.map((d) => ({
      type: d.type,
      issuingCountry: countryOf(d.issuingCountry)!,
      ...(d.number.trim() ? { number: d.number.trim() } : {}),
      issuedOn: d.issuedOn || null,
      expiresOn: d.expiresOn || null,
    }));
    void action.run(
      (key) =>
        uaeOf(api).putOwner(
          app.id,
          owner.ownerId,
          {
            nationality: countryOf(nationality),
            birthCountry: countryOf(birthCountry),
            residency: (residency || null) as Residency | null,
            documents,
            authorisedSignatory: signatory,
            usPerson: usPerson ? usPerson === 'yes' : null,
            otherCitizenships: countriesOf(citizenships) ?? [],
            taxResidencies: countriesOf(taxResidencies) ?? [],
            ...(tin.trim() ? { tin: tin.trim() } : {}),
            tinCountry: countryOf(tinCountry),
            noTinReason: blank(noTinReason),
            selfCertificationVersion: SELF_CERTIFICATION_DRAFT,
          },
          key,
        ),
      (r) => {
        // Numbers are never kept on screen after they are sent: the answer's last four replace them.
        const next = r.owners.find((o) => o.ownerId === owner.ownerId);
        if (next)
          setDocs(
            next.documents.map((d) => ({
              type: d.type,
              issuingCountry: d.issuingCountry,
              number: '',
              numberLast4: d.numberLast4 ?? null,
              issuedOn: d.issuedOn ?? '',
              expiresOn: d.expiresOn ?? '',
            })),
          );
        setTin('');
        setSaved(true);
        onSaved(r);
      },
    );
  };
  const setDoc = (i: number, patch: Partial<DocRow>) =>
    setDocs((x) => x.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <Panel title={owner.name} data-testid={`record-owner-${owner.ownerId}`}>
      <div className="fw-uae-inline">
        <StatusPill tone={owner.emailVerified ? 'success' : 'warning'}>
          {owner.emailVerified ? t('app.record.email_verified') : t('app.record.email_not_verified')}
        </StatusPill>
        <StatusPill tone={owner.mobileVerified ? 'success' : 'warning'}>
          {owner.mobileVerified ? t('app.record.mobile_verified') : t('app.record.mobile_not_verified')}
        </StatusPill>
      </div>
      <div className="fw-uae-form fw-uae-form--3">
        <Field
          label={t('app.record.nationality')}
          hint={t('app.uae.country_hint')}
          error={touched ? countryError(nationality) : undefined}
        >
          <Input
            data-testid="owner-nationality"
            maxLength={2}
            value={nationality}
            disabled={locked}
            onChange={(e) => setNationality(e.target.value)}
          />
        </Field>
        <Field
          label={t('app.record.birth_country')}
          hint={t('app.uae.country_hint')}
          error={touched ? countryError(birthCountry) : undefined}
        >
          <Input
            data-testid="owner-birth-country"
            maxLength={2}
            value={birthCountry}
            disabled={locked}
            onChange={(e) => setBirthCountry(e.target.value)}
          />
        </Field>
        <Field label={t('app.record.residency')}>
          <Select
            data-testid="owner-residency"
            value={residency}
            disabled={locked}
            onChange={setResidency}
            options={[
              { value: '', label: t('app.uae.not_given'), placeholder: true },
              { value: 'RESIDENT', label: t('app.record.residency_resident') },
              { value: 'NON_RESIDENT', label: t('app.record.residency_non_resident') },
            ]}
          />
        </Field>
      </div>
      <label className="fw-uae-check">
        <input
          type="checkbox"
          data-testid="owner-signatory"
          checked={signatory}
          disabled={locked}
          onChange={(e) => setSignatory(e.target.checked)}
        />
        <span>{t('app.record.owner_signatory')}</span>
      </label>

      <h3 className="fw-uae-h3">{t('app.record.documents_title')}</h3>
      {!docs.length && <p className="fw-uae-note">{t('app.record.documents_none')}</p>}
      {docs.map((d, i) => (
        <div className="fw-uae-repeat" key={i} data-testid={`owner-doc-${i}`}>
          <Field label={t('app.record.doc_type')} error={touched ? docErrors[i]?.duplicate : undefined}>
            <Select
              value={d.type}
              disabled={locked}
              onChange={(v) => setDoc(i, { type: v, numberLast4: null })}
              options={RECORD_DOCUMENTS.map(({ type }) => ({ value: type, label: docLabel(type) }))}
            />
          </Field>
          <Field
            label={t('app.record.doc_country')}
            hint={t('app.uae.country_hint')}
            error={touched ? docErrors[i]?.country : undefined}
          >
            <Input
              maxLength={2}
              value={d.issuingCountry}
              disabled={locked}
              onChange={(e) => setDoc(i, { issuingCountry: e.target.value })}
            />
          </Field>
          <Field
            label={t('app.record.doc_number')}
            hint={d.numberLast4 ? t('app.record.doc_number_kept', { last4: d.numberLast4 }) : undefined}
          >
            <Input
              data-mask=""
              autoComplete="off"
              data-testid={`owner-doc-number-${i}`}
              value={d.number}
              disabled={locked}
              onChange={(e) => setDoc(i, { number: e.target.value })}
            />
          </Field>
          <Field label={t('app.record.doc_issued')}>
            <DateInput value={d.issuedOn} disabled={locked} onChange={(v) => setDoc(i, { issuedOn: v })} />
          </Field>
          <Field label={t('app.record.doc_expires')} error={touched ? docErrors[i]?.dates : undefined}>
            <DateInput value={d.expiresOn} disabled={locked} onChange={(v) => setDoc(i, { expiresOn: v })} />
          </Field>
          {!locked && (
            <Button variant="ghost" size="sm" onClick={() => setDocs((x) => x.filter((_, j) => j !== i))}>
              {t('app.uae.remove')}
            </Button>
          )}
        </div>
      ))}
      {!locked && docs.length < MAX_ROWS && (
        <Button
          variant="secondary"
          size="sm"
          data-testid="owner-doc-add"
          onClick={() =>
            setDocs((x) => [
              ...x,
              {
                type: 'PASSPORT',
                issuingCountry: '',
                number: '',
                numberLast4: null,
                issuedOn: '',
                expiresOn: '',
              },
            ])
          }
        >
          {t('app.record.add_document')}
        </Button>
      )}

      <h3 className="fw-uae-h3">{t('app.record.section_tax')}</h3>
      <div className="fw-uae-form fw-uae-form--3">
        <Field label={t('app.record.us_person')}>
          <Select
            data-testid="owner-us-person"
            value={usPerson}
            disabled={locked}
            onChange={setUsPerson}
            options={[
              { value: '', label: t('app.uae.not_given'), placeholder: true },
              { value: 'no', label: t('app.uae.no') },
              { value: 'yes', label: t('app.uae.yes') },
            ]}
          />
        </Field>
        <Field
          label={t('app.record.other_citizenships')}
          hint={t('app.uae.countries_hint')}
          error={touched ? listError(citizenships) : undefined}
        >
          <Input
            data-testid="owner-citizenships"
            value={citizenships}
            disabled={locked}
            onChange={(e) => setCitizenships(e.target.value)}
          />
        </Field>
        <Field
          label={t('app.record.tax_residencies')}
          hint={t('app.uae.countries_hint')}
          error={touched ? listError(taxResidencies) : undefined}
        >
          <Input
            data-testid="owner-tax-residencies"
            value={taxResidencies}
            disabled={locked}
            onChange={(e) => setTaxResidencies(e.target.value)}
          />
        </Field>
        <Field
          label={t('app.record.tin')}
          hint={owner.tinLast4 ? t('app.record.tin_kept', { last4: owner.tinLast4 }) : undefined}
        >
          <Input
            data-mask=""
            autoComplete="off"
            data-testid="owner-tin"
            value={tin}
            disabled={locked}
            onChange={(e) => setTin(e.target.value)}
          />
        </Field>
        <Field
          label={t('app.record.tin_country')}
          hint={t('app.uae.country_hint')}
          error={touched ? countryError(tinCountry) : undefined}
        >
          <Input
            maxLength={2}
            data-testid="owner-tin-country"
            value={tinCountry}
            disabled={locked}
            onChange={(e) => setTinCountry(e.target.value)}
          />
        </Field>
        <Field label={t('app.record.no_tin_reason')}>
          <Input
            data-testid="owner-no-tin"
            value={noTinReason}
            maxLength={200}
            disabled={locked}
            onChange={(e) => setNoTinReason(e.target.value)}
          />
        </Field>
      </div>
      {owner.selfCertifiedAt && (
        <p className="fw-uae-note" data-testid="owner-selfcert-done">
          {t('app.record.selfcert_done', { date: formatDate(owner.selfCertifiedAt) })}
        </p>
      )}
      {!locked && (
        <>
          <p className="fw-uae-draft" data-testid="owner-selfcert-draft">
            {t('app.consent.placeholder')}
          </p>
          <label className="fw-uae-check">
            <input
              type="checkbox"
              data-testid="owner-selfcert"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>{t('app.record.selfcert_confirm')}</span>
          </label>
          {touched && !confirmed && <p className="fw-uae-error">{t('app.record.selfcert_needed')}</p>}
          {action.error && <Notice status="failure">{action.error}</Notice>}
          <div className="fw-uae-actions">
            <Saved show={saved} />
            <Button data-testid={`owner-save-${owner.ownerId}`} disabled={action.busy} onClick={save}>
              {t('app.uae.save')}
            </Button>
          </div>
        </>
      )}
    </Panel>
  );
}

function RecordBody({ app }: { app: Application }) {
  const { api } = useSession();
  const loaded = useAsync(() => uaeOf(api).record(app.id), [api, app.id]);
  const [latest, setLatest] = useState<CompanyRecordView | null>(null);
  return (
    <Load state={loaded} label="company record">
      {(first) => {
        const record = latest ?? first;
        return (
          <div className="fw-stack">
            {app.state !== 'COLLECTING' && <Notice status="info">{t('app.record.locked')}</Notice>}
            <Checks record={record} />
            <CompanyPanel app={app} record={first} onSaved={setLatest} />
            <LicencePanel app={app} record={first} onSaved={setLatest} />
            <h2 className="fw-uae-h2">{t('app.record.section_owners')}</h2>
            {first.owners.map((o) => (
              <OwnerPanel key={o.ownerId} app={app} owner={o} onSaved={setLatest} />
            ))}
          </div>
        );
      }}
    </Load>
  );
}

/** OG-022 T33 (core T29, T30): `/onboarding/record`, the company and owner details the bank opens the account from. */
export function RecordScreen() {
  const { api } = useSession();
  const apps = useAsync(() => api.applications(), [api]);
  return (
    <div className="fw-uae">
      <PageHeader
        title={t('app.record.title')}
        subtitle={t('app.record.intro')}
        actions={
          <Link className="og-btn og-btn--ghost og-btn--md" to="/onboarding">
            {t('app.uae.back')}
          </Link>
        }
      />
      <Load state={apps} label="application">
        {(list) =>
          list[0] ? (
            <RecordBody app={list[0]} />
          ) : (
            <Notice status="info">{t('app.onboarding.no_application')}</Notice>
          )
        }
      </Load>
    </div>
  );
}

/** On the application: the record's checks in short and the way in (UAE companies). */
export function RecordCard({ app }: { app: Application }) {
  const { api } = useSession();
  const record = useAsync(() => uaeOf(api).record(app.id), [api, app.id, app.state]);
  if (record.status === 'error') return null;
  const open = record.status === 'success' ? record.data.checks.length : 0;
  return (
    <Panel title={t('app.record.title')} data-testid="record-card">
      <p className="fw-uae-note">{t('app.record.card_text')}</p>
      {open > 0 && (
        <p className="fw-uae-error" data-testid="record-card-checks">
          {t('app.record.checks_open', { count: open })}
        </p>
      )}
      <Link className="og-btn og-btn--secondary og-btn--md" to="/onboarding/record" data-testid="record-open">
        {t('app.record.open')}
      </Link>
    </Panel>
  );
}
