import type { OnGemApi } from '../api/client';
import { ApiError } from '../api/errors';
import type { Amount, Card } from '../api/types';

/**
 * OG-022 T33: the founder's calls for the UAE bank's capabilities (ongem-core 4f5d3e5, dbff0fe, dcd2021): the
 * provider-neutral company and owner record, a second bank in the other region, term deposits, bill payments and the
 * bank's card actions. Shapes as `hub/content/api/openapi.json`; money in minor units with its currency.
 */

// ---------- Company and owner record (T29, T30)

export interface Licence {
  number?: string | null;
  issuingAuthority?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

export interface ExpectedVolumes {
  currency: string;
  monthlyIncomingMinor?: number | null;
  monthlyIncomingCount?: number | null;
  monthlyOutgoingMinor?: number | null;
  monthlyOutgoingCount?: number | null;
  annualTurnoverMinor?: number | null;
  averageTransactionMinor?: number | null;
}

export interface CorporateShareholder {
  legalName: string;
  country: string;
  registrationNumber?: string | null;
  ownershipPercent: number;
}

export type CounterpartyKind = 'SUPPLIER' | 'CUSTOMER';

export interface Counterparty {
  name: string;
  country?: string | null;
  kind: CounterpartyKind;
}

export interface CompanyProfile {
  legalForm?: string | null;
  industry?: string | null;
  sector?: string | null;
  businessDescription?: string | null;
  ownershipStructure?: string | null;
  vatNumber?: string | null;
  vatMissingReason?: string | null;
  licence?: Licence | null;
  expectedVolumes?: ExpectedVolumes | null;
  corporateShareholders: CorporateShareholder[];
  counterparties: Counterparty[];
  noCounterpartiesReason?: string | null;
}

/** An identity document as the API answers it: never its number, only the last four. */
export interface IdentityDocumentView {
  type: string;
  issuingCountry: string;
  numberLast4?: string | null;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

export type Residency = 'RESIDENT' | 'NON_RESIDENT';

export interface OwnerRecordView {
  ownerId: string;
  ref: string;
  name: string;
  nationality?: string | null;
  birthCountry?: string | null;
  residency?: Residency | null;
  documents: IdentityDocumentView[];
  authorisedSignatory: boolean;
  emailVerified: boolean;
  mobileVerified: boolean;
  usPerson?: boolean | null;
  otherCitizenships: string[];
  taxResidencies: string[];
  tinLast4?: string | null;
  tinCountry?: string | null;
  noTinReason?: string | null;
  selfCertificationVersion?: string | null;
  selfCertifiedAt?: string | null;
}

export interface PartyCheckFailure {
  code: string;
  message: string;
  partyId?: string | null;
}

export interface CompanyRecordView {
  applicationId: string;
  companyId: string;
  company: CompanyProfile;
  owners: OwnerRecordView[];
  checks: PartyCheckFailure[];
}

/** A document as sent: a number left out keeps the one stored for the same type and country. */
export interface IdentityDocumentInput {
  type: string;
  issuingCountry: string;
  number?: string;
  issuedOn?: string | null;
  expiresOn?: string | null;
}

export interface OwnerRecordRequest {
  nationality?: string | null;
  birthCountry?: string | null;
  residency?: Residency | null;
  documents: IdentityDocumentInput[];
  authorisedSignatory: boolean;
  usPerson?: boolean | null;
  otherCitizenships: string[];
  taxResidencies: string[];
  tin?: string;
  tinCountry?: string | null;
  noTinReason?: string | null;
  selfCertificationVersion?: string | null;
}

/**
 * No approved self-certification text exists yet: the founder confirms against the placeholder, recorded with this
 * version, so the record says it was a draft.
 */
export const SELF_CERTIFICATION_DRAFT = 'draft';

// ---------- Second bank (T31)

export interface SecondBankConsentText {
  version: string;
  text: string;
  /** False while the text is a placeholder not approved by legal; a consent to it is a draft. */
  approved: boolean;
}

export interface SecondBankConsentView {
  id: string;
  textVersion: string;
  acceptedAt: string;
  categories: string[];
  targetRegion: string;
  targetBank: string;
  draft: boolean;
}

export interface SecondBankLinkView {
  linkId: string;
  /** ORIGIN: this company started it; LINKED: this company was opened by it. */
  role: string;
  /** STARTED: the other region has not taken the application yet; LINKED: it has. */
  state: string;
  targetRegion: string;
  targetBank?: string | null;
  apiBaseUrl: string;
}

export interface SecondBankStatus {
  companyId: string;
  enabled: boolean;
  targetRegion?: string | null;
  targetBank?: string | null;
  consentText: SecondBankConsentText;
  consent?: SecondBankConsentView | null;
  link?: SecondBankLinkView | null;
}

/** The start answer: kept in memory only, never stored, and sent unchanged to the other region. */
export interface SecondBankStart {
  linkId: string;
  targetRegion: string;
  targetBank?: string | null;
  apiBaseUrl: string;
  application: unknown;
}

export interface LinkedApplicationAnswer {
  companyId: string;
  linkId: string;
  region: string;
}

// ---------- Term deposits (T24)

export type DepositState = 'UNKNOWN' | 'PENDING' | 'ACTIVE' | 'MATURED' | 'CLOSED' | 'REJECTED';
export type MaturityAction = 'RENEW_WITH_PROFIT' | 'RENEW_PRINCIPAL' | 'CLOSE';
export const MATURITY_ACTIONS: MaturityAction[] = ['RENEW_WITH_PROFIT', 'RENEW_PRINCIPAL', 'CLOSE'];

export interface DepositProduct {
  id: string;
  name: string;
  /** WAKALA, MUDARABA or OTHER. */
  basis: string;
  currency: string;
  /** Terms offered: a number and D (days) or M (months). */
  terms: string[];
  minimum?: Amount | null;
  maximum?: Amount | null;
  /** Percent a year as decimal text, as the bank states it; not guaranteed. */
  expectedProfitRate?: string | null;
}

export interface TermDeposit {
  id: string;
  accountId: string;
  productName: string;
  basis: string;
  principal: Amount;
  term?: string | null;
  state: DepositState | string;
  maturityAction: MaturityAction | string;
  payoutAccountId?: string | null;
  startDate?: string | null;
  maturityDate?: string | null;
  expectedProfit?: Amount | null;
  expectedProfitRate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DepositChange {
  at: string;
  from?: string | null;
  to: string;
  actor: string;
  reason?: string | null;
}

export interface TermDepositDetail {
  deposit: TermDeposit;
  history: DepositChange[];
  bankAnswering: boolean;
  companyId: string;
  companyName?: string | null;
}

export interface BookDeposit {
  accountId: string;
  productId: string;
  amountMinor: number;
  currency: string;
  term: string;
  maturityAction: MaturityAction;
  payoutAccountId?: string;
}

export interface EarlyClosureQuote {
  depositId: string;
  asOf: string;
  principal: Amount;
  profit: Amount;
  charges?: Amount | null;
  payout: Amount;
}

// ---------- Bill payments (T25)

export type BillState = 'UNKNOWN' | 'PENDING' | 'COMPLETED' | 'FAILED' | 'REVERSED';

export interface BillerCategory {
  code: string;
  name: string;
}

export interface BillerField {
  key: string;
  label: string;
  /** TEXT, NUMBER, PHONE or SELECT. */
  type: string;
  required: boolean;
  pattern?: string | null;
  maxLength?: number | null;
  options: { value: string; label: string }[];
}

export interface Biller {
  id: string;
  name: string;
  category: string;
  currency: string;
  fields: BillerField[];
  /** The bank can tell the amount due before paying. */
  inquiry: boolean;
  /** An amount other than the amount due is accepted. */
  partial: boolean;
  minimum?: Amount | null;
  maximum?: Amount | null;
}

export interface BillDue {
  billerId: string;
  amountDue?: Amount | null;
  dueDate?: string | null;
  minimum?: Amount | null;
  maximum?: Amount | null;
  inquiryRef?: string | null;
}

export interface BillPayment {
  id: string;
  accountId: string;
  billerId: string;
  billerName: string;
  amount: Amount;
  fields: Record<string, string>;
  state: BillState | string;
  receipt?: string | null;
  failureCode?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillPaymentDetail {
  payment: BillPayment;
  bankAnswering: boolean;
  companyId: string;
  companyName?: string | null;
}

export interface BankBillPayment {
  amount: Amount;
  at?: string | null;
  billerName?: string | null;
  receipt?: string | null;
  state?: string | null;
  /** The OnGem payment, when it was made here. */
  paymentId?: string | null;
}

export interface PayBill {
  accountId: string;
  billerId: string;
  amountMinor: number;
  currency: string;
  fields: Record<string, string>;
  inquiryRef?: string;
}

// ---------- Cards (T23)

export type CancelReason = 'LOST' | 'STOLEN' | 'REQUESTED';
export const CANCEL_REASONS: CancelReason[] = ['LOST', 'STOLEN', 'REQUESTED'];
/** The limits a founder may change; the bank validates the amount against the product. */
export const CHANGEABLE_LIMITS = ['DAILY', 'MONTHLY'] as const;

export interface CardLimit {
  period: string;
  max?: Amount | null;
  used?: Amount | null;
  active: boolean;
}

export interface CardLimits {
  cardId: string;
  items: CardLimit[];
}

// ---------- Backend

export interface UaeBackend {
  record(applicationId: string): Promise<CompanyRecordView>;
  putCompany(applicationId: string, profile: CompanyProfile, key?: string): Promise<CompanyRecordView>;
  putLicence(applicationId: string, licence: Licence, key?: string): Promise<CompanyRecordView>;
  putOwner(
    applicationId: string,
    ownerId: string,
    owner: OwnerRecordRequest,
    key?: string,
  ): Promise<CompanyRecordView>;

  secondBank(): Promise<SecondBankStatus>;
  consentSecondBank(textVersion: string): Promise<SecondBankStatus>;
  startSecondBank(key?: string): Promise<SecondBankStart>;
  /** In the other region, with the person's session: 409 `second_bank_link_unknown` until the link arrives there. */
  linkSecondBank(start: SecondBankStart, key?: string): Promise<LinkedApplicationAnswer>;

  deposits(): Promise<TermDeposit[]>;
  depositProducts(accountId: string): Promise<DepositProduct[]>;
  deposit(id: string): Promise<TermDepositDetail>;
  bookDeposit(body: BookDeposit, key?: string): Promise<TermDeposit>;
  earlyClosureQuote(id: string): Promise<EarlyClosureQuote>;
  closeDeposit(id: string, payoutAccountId?: string, key?: string): Promise<TermDeposit>;
  setMaturity(
    id: string,
    action: MaturityAction,
    payoutAccountId?: string,
    key?: string,
  ): Promise<TermDeposit>;

  billCategories(accountId: string): Promise<BillerCategory[]>;
  billers(accountId: string, category?: string): Promise<Biller[]>;
  inquireBill(accountId: string, billerId: string, fields: Record<string, string>): Promise<BillDue>;
  payBill(body: PayBill, key?: string): Promise<BillPayment>;
  billPayments(): Promise<BillPayment[]>;
  billPayment(id: string): Promise<BillPaymentDetail>;
  bankBillPayments(accountId: string, days?: number): Promise<BankBillPayment[]>;

  activateCard(id: string, key?: string): Promise<Card>;
  cancelCard(id: string, reason: CancelReason, key?: string): Promise<Card>;
  cardLimits(id: string): Promise<CardLimits>;
  setCardLimit(
    id: string,
    period: string,
    maxMinor: number,
    currency: string,
    key?: string,
  ): Promise<CardLimits>;
}

const q = encodeURIComponent;

export const uaePaths = {
  record: (app: string) => `/v1/onboarding/applications/${q(app)}/record`,
  recordCompany: (app: string) => `/v1/onboarding/applications/${q(app)}/record/company`,
  recordLicence: (app: string) => `/v1/onboarding/applications/${q(app)}/record/licence`,
  recordOwner: (app: string, owner: string) =>
    `/v1/onboarding/applications/${q(app)}/record/owners/${q(owner)}`,
  secondBank: '/v1/second-bank',
  secondBankConsent: '/v1/second-bank/consent',
  secondBankStart: '/v1/second-bank/applications',
  secondBankLinked: '/v1/second-bank/linked-applications',
  deposits: '/v1/term-deposits',
  depositProducts: (account: string) => `/v1/term-deposits/products?accountId=${q(account)}`,
  deposit: (id: string) => `/v1/term-deposits/${q(id)}`,
  depositQuote: (id: string) => `/v1/term-deposits/${q(id)}/early-closure-quote`,
  depositClose: (id: string) => `/v1/term-deposits/${q(id)}/close`,
  depositMaturity: (id: string) => `/v1/term-deposits/${q(id)}/maturity`,
  bills: '/v1/bill-payments',
  billCategories: (account: string) => `/v1/bill-payments/categories?accountId=${q(account)}`,
  billers: (account: string, category?: string) =>
    `/v1/bill-payments/billers?accountId=${q(account)}${category ? `&category=${q(category)}` : ''}`,
  billInquiry: '/v1/bill-payments/inquiries',
  bill: (id: string) => `/v1/bill-payments/${q(id)}`,
  bankBills: (account: string, days: number) =>
    `/v1/bill-payments/bank-history?accountId=${q(account)}&days=${days}`,
  cardActivate: (id: string) => `/v1/cards/${q(id)}/activate`,
  cardCancel: (id: string) => `/v1/cards/${q(id)}/cancel`,
  cardLimits: (id: string) => `/v1/cards/${q(id)}/limits`,
};

/** The bank's history the screen reads: the last 30 days (the API takes 1 to 90). */
export const BANK_HISTORY_DAYS = 30;

type Body = { json: unknown } | undefined;
type Caller = {
  call<T>(method: string, path: string, body?: Body, accept?: string, idempotencyKey?: string): Promise<T>;
};

/** The other region's API for the same person: the live client's region switch, or a client on the start's base. */
type RegionSwitch = {
  forBase?(baseUrl: string, region: string): Caller | null;
};

/** An address the second bank start may send the founder's browser to: https only, never a page of another kind. */
export function safeApiBase(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash
      ? u.origin + u.pathname.replace(/\/$/, '')
      : null;
  } catch {
    return null;
  }
}

const list = <T>(v: T[] | { items?: T[] } | null | undefined): T[] =>
  Array.isArray(v) ? v : (v?.items ?? []);

/** The live endpoints: bearer, the company, an Idempotency-Key on every write, step-up retried by the client. */
export class LiveUae implements UaeBackend {
  constructor(private readonly api: Caller & RegionSwitch) {}

  private get = <T>(path: string) => this.api.call<T>('GET', path);
  private send = <T>(method: string, path: string, json?: unknown, key?: string) =>
    this.api.call<T>(method, path, json === undefined ? undefined : { json }, undefined, key);

  record = (app: string) => this.get<CompanyRecordView>(uaePaths.record(app));
  putCompany = (app: string, profile: CompanyProfile, key?: string) =>
    this.send<CompanyRecordView>('PUT', uaePaths.recordCompany(app), profile, key);
  putLicence = (app: string, licence: Licence, key?: string) =>
    this.send<CompanyRecordView>('PUT', uaePaths.recordLicence(app), licence, key);
  putOwner = (app: string, owner: string, body: OwnerRecordRequest, key?: string) =>
    this.send<CompanyRecordView>('PUT', uaePaths.recordOwner(app, owner), body, key);

  secondBank = () => this.get<SecondBankStatus>(uaePaths.secondBank);
  consentSecondBank = (textVersion: string) =>
    this.send<SecondBankStatus>('POST', uaePaths.secondBankConsent, { accepted: true, textVersion });
  startSecondBank = (key?: string) => this.send<SecondBankStart>('POST', uaePaths.secondBankStart, {}, key);
  linkSecondBank = (start: SecondBankStart, key?: string) => {
    const base = safeApiBase(start.apiBaseUrl);
    const other = base ? this.api.forBase?.(base, start.targetRegion) : null;
    if (!other) return Promise.reject(new ApiError(409, 'second_bank_unavailable'));
    return other.call<LinkedApplicationAnswer>(
      'POST',
      uaePaths.secondBankLinked,
      { json: { linkId: start.linkId, application: start.application } },
      undefined,
      key,
    );
  };

  deposits = async () => list(await this.get<{ items?: TermDeposit[] } | TermDeposit[]>(uaePaths.deposits));
  depositProducts = (account: string) => this.get<DepositProduct[]>(uaePaths.depositProducts(account));
  deposit = (id: string) => this.get<TermDepositDetail>(uaePaths.deposit(id));
  bookDeposit = (body: BookDeposit, key?: string) =>
    this.send<TermDeposit>('POST', uaePaths.deposits, body, key);
  earlyClosureQuote = (id: string) => this.get<EarlyClosureQuote>(uaePaths.depositQuote(id));
  closeDeposit = (id: string, payoutAccountId?: string, key?: string) =>
    this.send<TermDeposit>(
      'POST',
      uaePaths.depositClose(id),
      payoutAccountId ? { payoutAccountId } : {},
      key,
    );
  setMaturity = (id: string, action: MaturityAction, payoutAccountId?: string, key?: string) =>
    this.send<TermDeposit>(
      'PUT',
      uaePaths.depositMaturity(id),
      payoutAccountId ? { action, payoutAccountId } : { action },
      key,
    );

  billCategories = (account: string) => this.get<BillerCategory[]>(uaePaths.billCategories(account));
  billers = (account: string, category?: string) => this.get<Biller[]>(uaePaths.billers(account, category));
  inquireBill = (accountId: string, billerId: string, fields: Record<string, string>) =>
    this.send<BillDue>('POST', uaePaths.billInquiry, { accountId, billerId, fields });
  payBill = (body: PayBill, key?: string) => this.send<BillPayment>('POST', uaePaths.bills, body, key);
  billPayments = async () => list(await this.get<{ items?: BillPayment[] } | BillPayment[]>(uaePaths.bills));
  billPayment = (id: string) => this.get<BillPaymentDetail>(uaePaths.bill(id));
  bankBillPayments = (account: string, days = BANK_HISTORY_DAYS) =>
    this.get<BankBillPayment[]>(uaePaths.bankBills(account, days));

  activateCard = (id: string, key?: string) =>
    this.send<Card>('POST', uaePaths.cardActivate(id), undefined, key);
  cancelCard = (id: string, reason: CancelReason, key?: string) =>
    this.send<Card>('POST', uaePaths.cardCancel(id), { reason }, key);
  cardLimits = (id: string) => this.get<CardLimits>(uaePaths.cardLimits(id));
  setCardLimit = (id: string, period: string, maxMinor: number, currency: string, key?: string) =>
    this.send<CardLimits>('PUT', uaePaths.cardLimits(id), { period, maxMinor, currency }, key);
}

/** A demo client without these capabilities answers as a brand that has them off. */
const off = new Proxy({} as UaeBackend, {
  get: () => () => Promise.reject(new ApiError(403, 'feature_disabled')),
});

const live = new WeakMap<OnGemApi, UaeBackend>();

/** The UAE capability calls of [api]: the live client's endpoints, or the demo's sample data. */
export function uaeOf(api: OnGemApi): UaeBackend {
  if (api.kind === 'live') {
    let u = live.get(api);
    if (!u) {
      u = new LiveUae(api as unknown as Caller & RegionSwitch);
      live.set(api, u);
    }
    return u;
  }
  return (api as unknown as { uae?: UaeBackend }).uae ?? off;
}

/** A new Idempotency-Key for one action; a retry of the same action reuses it. */
export const newKey = (): string => crypto.randomUUID();
