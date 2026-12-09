// content-check: data (sample UAE products, billers, deposits and record values the bank or the founder would give; sentences shown are content keys)
import { DemoApiError } from '../api/errors';
import type { Account, Amount, Card } from '../api/types';
import type { StepUpDetail } from '../api/demo';
import type {
  BankBillPayment,
  BillDue,
  BillPayment,
  Biller,
  BillerCategory,
  BookDeposit,
  CancelReason,
  CardLimits,
  CompanyProfile,
  CompanyRecordView,
  DepositChange,
  DepositProduct,
  EarlyClosureQuote,
  LinkedApplicationAnswer,
  Licence,
  MaturityAction,
  OwnerRecordRequest,
  OwnerRecordView,
  PartyCheckFailure,
  PayBill,
  SecondBankStart,
  SecondBankStatus,
  TermDeposit,
  TermDepositDetail,
  UaeBackend,
} from './api';

export interface DemoUaeDeps {
  log<T>(name: string, v: T): Promise<T>;
  stepUp(purpose: string, detail: StepUpDetail): Promise<void>;
  now(): string;
  accounts(): Account[];
  cards(): Card[];
  setCards(cards: Card[]): void;
  /** The company of the person in the demo, for the second bank status. */
  companyId(): string;
  /** The application's state: the record is changed only while it collects details. */
  applicationState(): string;
  /** The demo shows these capabilities (the AE build); otherwise every call answers as off for the brand. */
  active(): boolean;
  /** `second_bank_wait`: the other region has not received the link yet, so the first link attempt waits. */
  linkWaits(): boolean;
}

const aed = (amountMinor: number): Amount => ({ amountMinor, currency: 'AED' });
const OPS = 'acc_demo_ops';

const products = (): DepositProduct[] => [
  {
    id: 'tdp_demo_wakala',
    name: 'Business Wakala Deposit',
    basis: 'WAKALA',
    currency: 'AED',
    terms: ['1M', '3M', '6M', '12M'],
    minimum: aed(1_000_000),
    maximum: aed(500_000_000),
    expectedProfitRate: '3.10',
  },
  {
    id: 'tdp_demo_mudaraba',
    name: 'Business Mudaraba Deposit',
    basis: 'MUDARABA',
    currency: 'AED',
    terms: ['3M', '6M', '12M'],
    minimum: aed(2_500_000),
    maximum: null,
    expectedProfitRate: '2.75',
  },
];

const deposits = (): TermDeposit[] => [
  {
    id: 'tdp_demo_1',
    accountId: OPS,
    productName: 'Business Wakala Deposit',
    basis: 'WAKALA',
    principal: aed(10_000_000),
    term: '6M',
    state: 'ACTIVE',
    maturityAction: 'RENEW_WITH_PROFIT',
    payoutAccountId: null,
    startDate: '2026-09-01',
    maturityDate: '2027-03-01',
    expectedProfit: aed(155_000),
    expectedProfitRate: '3.10',
    createdAt: '2026-09-01T08:00:00Z',
    updatedAt: '2026-09-01T08:01:00Z',
  },
  {
    id: 'tdp_demo_2',
    accountId: OPS,
    productName: 'Business Mudaraba Deposit',
    basis: 'MUDARABA',
    principal: aed(5_000_000),
    term: '3M',
    state: 'UNKNOWN',
    maturityAction: 'CLOSE',
    payoutAccountId: OPS,
    startDate: null,
    maturityDate: null,
    expectedProfit: null,
    expectedProfitRate: '2.75',
    createdAt: '2026-10-29T14:52:00Z',
    updatedAt: '2026-10-29T14:52:00Z',
  },
];

const categories = (): BillerCategory[] => [
  { code: 'UTILITIES', name: 'Electricity and water' },
  { code: 'TELECOM', name: 'Telecom' },
  { code: 'TOLLS', name: 'Road tolls' },
];

const billers = (): Biller[] => [
  {
    id: 'blr_demo_power',
    name: 'City Power and Water',
    category: 'UTILITIES',
    currency: 'AED',
    inquiry: true,
    partial: true,
    minimum: aed(100),
    maximum: aed(5_000_000),
    fields: [
      {
        key: 'accountNumber',
        label: 'Contract account number',
        type: 'NUMBER',
        required: true,
        pattern: '^[0-9]{10}$',
        maxLength: 10,
        options: [],
      },
    ],
  },
  {
    id: 'blr_demo_mobile',
    name: 'Mobile Postpaid',
    category: 'TELECOM',
    currency: 'AED',
    inquiry: true,
    partial: false,
    minimum: null,
    maximum: null,
    fields: [
      {
        key: 'mobile',
        label: 'Mobile number',
        type: 'PHONE',
        required: true,
        pattern: '^05[0-9]{8}$',
        maxLength: 10,
        options: [],
      },
    ],
  },
  {
    id: 'blr_demo_toll',
    name: 'Road Toll Account',
    category: 'TOLLS',
    currency: 'AED',
    inquiry: false,
    partial: true,
    minimum: aed(5_000),
    maximum: aed(1_000_000),
    fields: [
      {
        key: 'plate',
        label: 'Plate number',
        type: 'TEXT',
        required: true,
        pattern: null,
        maxLength: 8,
        options: [],
      },
      {
        key: 'emirate',
        label: 'Emirate',
        type: 'SELECT',
        required: true,
        pattern: null,
        maxLength: null,
        options: [
          { value: 'DXB', label: 'Dubai' },
          { value: 'AUH', label: 'Abu Dhabi' },
          { value: 'SHJ', label: 'Sharjah' },
        ],
      },
    ],
  },
];

const payments = (): BillPayment[] => [
  {
    id: 'bpy_demo_1',
    accountId: OPS,
    billerId: 'blr_demo_power',
    billerName: 'City Power and Water',
    amount: aed(184_250),
    fields: { accountNumber: '2001458820' },
    state: 'COMPLETED',
    receipt: 'RCP88213',
    createdAt: '2026-10-20T10:15:00Z',
    updatedAt: '2026-10-20T10:16:00Z',
  },
  {
    id: 'bpy_demo_2',
    accountId: OPS,
    billerId: 'blr_demo_mobile',
    billerName: 'Mobile Postpaid',
    amount: aed(39_900),
    fields: { mobile: '0501234567' },
    state: 'UNKNOWN',
    receipt: null,
    createdAt: '2026-10-29T14:30:00Z',
    updatedAt: '2026-10-29T14:30:00Z',
  },
];

const company = (): CompanyProfile => ({
  legalForm: 'Limited Liability Company',
  industry: 'Wholesale trade',
  sector: 'Food and beverage',
  businessDescription: 'Imports and distributes dates and dried fruit to retailers in the UAE.',
  ownershipStructure: 'Two individual owners',
  vatNumber: '100123456700003',
  vatMissingReason: null,
  licence: {
    number: 'CN-4021187',
    issuingAuthority: 'Department of Economy and Tourism, Dubai',
    issuedOn: '2024-01-15',
    expiresOn: '2027-01-14',
  },
  expectedVolumes: {
    currency: 'AED',
    monthlyIncomingMinor: 45_000_000,
    monthlyIncomingCount: 60,
    monthlyOutgoingMinor: 38_000_000,
    monthlyOutgoingCount: 80,
    annualTurnoverMinor: 520_000_000,
    averageTransactionMinor: 600_000,
  },
  corporateShareholders: [],
  counterparties: [
    { name: 'Oasis Farms Co', country: 'SA', kind: 'SUPPLIER' },
    { name: 'Gulf Fresh Markets LLC', country: 'AE', kind: 'CUSTOMER' },
  ],
  noCounterpartiesReason: null,
});

const owners = (): OwnerRecordView[] => [
  {
    ownerId: 'own_demo_dana',
    ref: 'o1',
    name: 'Layla Al Mansoori',
    nationality: 'AE',
    birthCountry: 'AE',
    residency: 'RESIDENT',
    documents: [
      {
        type: 'EMIRATES_ID',
        issuingCountry: 'AE',
        numberLast4: '7712',
        issuedOn: '2023-05-02',
        expiresOn: '2028-05-01',
      },
      {
        type: 'PASSPORT',
        issuingCountry: 'AE',
        numberLast4: '3390',
        issuedOn: '2022-02-10',
        expiresOn: '2032-02-09',
      },
    ],
    authorisedSignatory: true,
    emailVerified: true,
    mobileVerified: true,
    usPerson: false,
    otherCitizenships: [],
    taxResidencies: ['AE'],
    tinLast4: null,
    tinCountry: null,
    noTinReason: 'The UAE does not issue a personal tax number.',
    selfCertificationVersion: 'draft',
    selfCertifiedAt: '2026-10-28T09:12:00Z',
  },
  {
    ownerId: 'own_demo_lee',
    ref: 'o2',
    name: 'Omar Haddad',
    nationality: 'JO',
    birthCountry: 'JO',
    residency: 'RESIDENT',
    documents: [
      {
        type: 'PASSPORT',
        issuingCountry: 'JO',
        numberLast4: '4561',
        issuedOn: '2021-07-01',
        expiresOn: '2026-11-20',
      },
    ],
    authorisedSignatory: false,
    emailVerified: true,
    mobileVerified: false,
    usPerson: false,
    otherCitizenships: [],
    taxResidencies: ['AE'],
    tinLast4: null,
    tinCountry: null,
    noTinReason: null,
    selfCertificationVersion: null,
    selfCertifiedAt: null,
  },
];

const DAY = 86_400_000;

/** The party checks as ongem-core applies them with its default settings (age 18, 30 days of ID validity). */
function checks(
  owners: OwnerRecordView[],
  licence: Licence | null | undefined,
  now: string,
): PartyCheckFailure[] {
  const today = Date.parse(now);
  const out: PartyCheckFailure[] = [];
  for (const o of owners) {
    if (o.documents.some((d) => d.expiresOn && Date.parse(d.expiresOn) <= today + 30 * DAY))
      out.push({ code: 'document_expired', partyId: o.ownerId, message: '' });
    if (
      o.residency === 'RESIDENT' &&
      o.documents.length > 0 &&
      !o.documents.some((d) => d.type === 'EMIRATES_ID')
    )
      out.push({ code: 'document_not_for_residency', partyId: o.ownerId, message: '' });
    if (!(o.emailVerified && o.mobileVerified))
      out.push({ code: 'contact_not_verified', partyId: o.ownerId, message: '' });
  }
  if (licence?.expiresOn && Date.parse(licence.expiresOn) <= today)
    out.push({ code: 'licence_expired', partyId: null, message: '' });
  return out;
}

const addMonths = (iso: string, term: string): string | null => {
  const m = /^(\d+)([DM])$/.exec(term);
  if (!m) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (m[2] === 'M') d.setUTCMonth(d.getUTCMonth() + Number(m[1]));
  else d.setUTCDate(d.getUTCDate() + Number(m[1]));
  return d.toISOString().slice(0, 10);
};

/** OG-022 T33 in the demo: the AE company's record, second bank, term deposits, bill payments and bank card actions. */
export class DemoUae implements UaeBackend {
  private companyState = company();
  private ownersState = owners();
  private depositsState = deposits();
  private depositHistory = new Map<string, DepositChange[]>();
  private paymentsState = payments();
  private limitsState = new Map<string, CardLimits>();
  private consent: SecondBankStatus['consent'] = null;
  private link: SecondBankStatus['link'] = null;
  private linkTries = 0;
  private seq = 0;

  constructor(private readonly d: DemoUaeDeps) {}

  private on() {
    if (!this.d.active()) throw new DemoApiError(403, 'feature_disabled');
  }

  private id(prefix: string) {
    this.seq += 1;
    return `${prefix}_demo_new_${this.seq}`;
  }

  private view(): CompanyRecordView {
    return {
      applicationId: 'app_demo_northwind',
      companyId: this.d.companyId(),
      company: this.companyState,
      owners: this.ownersState,
      checks: checks(this.ownersState, this.companyState.licence, this.d.now()),
    };
  }

  private collecting() {
    if (this.d.applicationState() !== 'COLLECTING') throw new DemoApiError(409, 'invalid_state');
  }

  record = async () => {
    this.on();
    return this.d.log('record', this.view());
  };

  putCompany = async (_app: string, profile: CompanyProfile) => {
    this.on();
    this.collecting();
    this.companyState = { ...profile, licence: profile.licence ?? this.companyState.licence };
    return this.d.log('putCompany', this.view());
  };

  putLicence = async (_app: string, licence: Licence) => {
    this.on();
    this.companyState = { ...this.companyState, licence };
    return this.d.log('putLicence', this.view());
  };

  putOwner = async (_app: string, ownerId: string, body: OwnerRecordRequest) => {
    this.on();
    this.collecting();
    const was = this.ownersState.find((o) => o.ownerId === ownerId);
    if (!was) throw new DemoApiError(404, 'not_found');
    const documents = body.documents.map((doc) => {
      const kept = was.documents.find((x) => x.type === doc.type && x.issuingCountry === doc.issuingCountry);
      // Only the last four of a number come back, as from ongem-core.
      return {
        type: doc.type,
        issuingCountry: doc.issuingCountry,
        numberLast4: doc.number ? doc.number.slice(-4) : (kept?.numberLast4 ?? null),
        issuedOn: doc.issuedOn ?? null,
        expiresOn: doc.expiresOn ?? null,
      };
    });
    const next: OwnerRecordView = {
      ...was,
      nationality: body.nationality ?? null,
      birthCountry: body.birthCountry ?? null,
      residency: body.residency ?? null,
      documents,
      authorisedSignatory: body.authorisedSignatory,
      usPerson: body.usPerson ?? null,
      otherCitizenships: body.otherCitizenships,
      taxResidencies: body.taxResidencies,
      tinLast4: body.tin ? body.tin.slice(-4) : was.tinLast4,
      tinCountry: body.tinCountry ?? null,
      noTinReason: body.noTinReason ?? null,
      selfCertificationVersion: body.selfCertificationVersion ?? was.selfCertificationVersion,
      selfCertifiedAt: body.selfCertificationVersion ? this.d.now() : was.selfCertifiedAt,
    };
    this.ownersState = this.ownersState.map((o) => (o.ownerId === ownerId ? next : o));
    return this.d.log('putOwner', this.view());
  };

  private status(): SecondBankStatus {
    return {
      companyId: this.d.companyId(),
      enabled: true,
      targetRegion: 'US',
      targetBank: 'PARTNER',
      consentText: {
        version: 'second-bank-placeholder-1',
        text: 'Placeholder consent text. Legal has not approved it, so an agreement to it is recorded as a draft.',
        approved: false,
      },
      consent: this.consent,
      link: this.link,
    };
  }

  secondBank = async () => {
    this.on();
    return this.d.log('secondBank', this.status());
  };

  consentSecondBank = async (textVersion: string) => {
    this.on();
    this.consent = {
      id: 'sbc_demo_1',
      textVersion,
      acceptedAt: this.d.now(),
      categories: ['COMPANY', 'OWNERS'],
      targetRegion: 'US',
      targetBank: 'PARTNER',
      draft: true,
    };
    return this.d.log('consentSecondBank', this.status());
  };

  startSecondBank = async () => {
    this.on();
    if (!this.consent) throw new DemoApiError(409, 'second_bank_consent_required');
    this.link ??= {
      linkId: 'lnk_demo0123456789abcdef0123',
      role: 'ORIGIN',
      state: 'STARTED',
      targetRegion: 'US',
      targetBank: 'PARTNER',
      apiBaseUrl: 'https://api-us.example.com',
    };
    const start: SecondBankStart = {
      linkId: this.link.linkId,
      targetRegion: 'US',
      targetBank: 'PARTNER',
      apiBaseUrl: this.link.apiBaseUrl,
      application: { company: { legalName: 'Dune Trading LLC' } },
    };
    return this.d.log('startSecondBank', start);
  };

  linkSecondBank = async (start: SecondBankStart) => {
    this.on();
    this.linkTries += 1;
    if (this.d.linkWaits() && this.linkTries === 1) throw new DemoApiError(409, 'second_bank_link_unknown');
    if (this.link) this.link = { ...this.link, state: 'LINKED' };
    const answer: LinkedApplicationAnswer = {
      companyId: 'cmp_demo_us_link',
      linkId: start.linkId,
      region: 'US',
    };
    return this.d.log('linkSecondBank', answer);
  };

  deposits = async () => {
    this.on();
    return this.d.log('deposits', this.depositsState);
  };

  depositProducts = async (accountId: string) => {
    this.on();
    if (!this.d.accounts().some((a) => a.id === accountId)) throw new DemoApiError(404, 'account_not_found');
    return this.d.log('depositProducts', products());
  };

  deposit = async (id: string) => {
    this.on();
    const deposit = this.depositsState.find((x) => x.id === id);
    if (!deposit) throw new DemoApiError(404, 'deposit_not_found');
    const detail: TermDepositDetail = {
      deposit,
      history: this.depositHistory.get(id) ?? [
        {
          at: deposit.createdAt,
          from: null,
          to: deposit.state === 'UNKNOWN' ? 'UNKNOWN' : 'PENDING',
          actor: 'founder',
        },
        ...(deposit.state === 'ACTIVE'
          ? [{ at: deposit.updatedAt, from: 'PENDING', to: 'ACTIVE', actor: 'bank' }]
          : []),
      ],
      bankAnswering: deposit.state !== 'UNKNOWN',
      companyId: this.d.companyId(),
      companyName: 'Dune Trading LLC',
    };
    return this.d.log('deposit', detail);
  };

  bookDeposit = async (body: BookDeposit) => {
    this.on();
    const product = products().find((p) => p.id === body.productId);
    if (!product) throw new DemoApiError(404, 'product_not_found');
    if (
      body.amountMinor <= 0 ||
      (product.minimum && body.amountMinor < product.minimum.amountMinor) ||
      (product.maximum && body.amountMinor > product.maximum.amountMinor) ||
      !product.terms.includes(body.term)
    )
      throw new DemoApiError(422, 'validation_failed');
    await this.d.stepUp('deposit', { action: 'deposit_book', amount: aed(body.amountMinor) });
    const now = this.d.now();
    const deposit: TermDeposit = {
      id: this.id('tdp'),
      accountId: body.accountId,
      productName: product.name,
      basis: product.basis,
      principal: { amountMinor: body.amountMinor, currency: body.currency },
      term: body.term,
      state: 'ACTIVE',
      maturityAction: body.maturityAction,
      payoutAccountId: body.payoutAccountId ?? null,
      startDate: now.slice(0, 10),
      maturityDate: addMonths(now, body.term),
      expectedProfit: null,
      expectedProfitRate: product.expectedProfitRate ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.depositsState = [deposit, ...this.depositsState];
    return this.d.log('bookDeposit', deposit);
  };

  private active(id: string) {
    const deposit = this.depositsState.find((x) => x.id === id);
    if (!deposit) throw new DemoApiError(404, 'deposit_not_found');
    if (deposit.state !== 'ACTIVE') throw new DemoApiError(409, 'deposit_not_active');
    return deposit;
  }

  earlyClosureQuote = async (id: string) => {
    this.on();
    const deposit = this.active(id);
    const profit = aed(41_300);
    const charges = aed(5_000);
    const quote: EarlyClosureQuote = {
      depositId: id,
      asOf: this.d.now().slice(0, 10),
      principal: deposit.principal,
      profit,
      charges,
      payout: aed(deposit.principal.amountMinor + profit.amountMinor - charges.amountMinor),
    };
    return this.d.log('earlyClosureQuote', quote);
  };

  private change(id: string, to: Partial<TermDeposit>, reason: string) {
    const was = this.active(id);
    const next = { ...was, ...to, updatedAt: this.d.now() };
    this.depositsState = this.depositsState.map((x) => (x.id === id ? next : x));
    if (to.state && to.state !== was.state)
      this.depositHistory.set(id, [
        ...(this.depositHistory.get(id) ?? []),
        { at: next.updatedAt, from: was.state, to: to.state, actor: 'founder', reason },
      ]);
    return next;
  }

  closeDeposit = async (id: string, payoutAccountId?: string) => {
    this.on();
    const deposit = this.active(id);
    await this.d.stepUp('deposit', { action: 'deposit_close', amount: deposit.principal });
    return this.d.log(
      'closeDeposit',
      this.change(
        id,
        { state: 'CLOSED', payoutAccountId: payoutAccountId ?? deposit.accountId },
        'early closure',
      ),
    );
  };

  setMaturity = async (id: string, action: MaturityAction, payoutAccountId?: string) => {
    this.on();
    const deposit = this.active(id);
    await this.d.stepUp('deposit', { action: 'deposit_maturity', amount: deposit.principal });
    return this.d.log(
      'setMaturity',
      this.change(id, { maturityAction: action, payoutAccountId: payoutAccountId ?? null }, 'maturity'),
    );
  };

  billCategories = async () => {
    this.on();
    return this.d.log('billCategories', categories());
  };

  billers = async (_account: string, category?: string) => {
    this.on();
    return this.d.log(
      'billers',
      billers().filter((b) => !category || b.category === category),
    );
  };

  inquireBill = async (_account: string, billerId: string, fields: Record<string, string>) => {
    this.on();
    const biller = billers().find((b) => b.id === billerId);
    if (!biller) throw new DemoApiError(404, 'biller_not_found');
    if (!biller.inquiry) throw new DemoApiError(409, 'inquiry_unavailable');
    if (Object.values(fields).some((v) => v.endsWith('0000'))) throw new DemoApiError(404, 'bill_not_found');
    const due: BillDue = {
      billerId,
      amountDue: biller.id === 'blr_demo_power' ? aed(127_640) : aed(39_900),
      dueDate: '2026-11-12',
      minimum: biller.minimum ?? null,
      maximum: biller.maximum ?? null,
      inquiryRef: `inq_demo_${billerId}`,
    };
    return this.d.log('inquireBill', due);
  };

  payBill = async (body: PayBill) => {
    this.on();
    const biller = billers().find((b) => b.id === body.billerId);
    if (!biller) throw new DemoApiError(404, 'biller_not_found');
    if (body.amountMinor <= 0) throw new DemoApiError(422, 'validation_failed');
    await this.d.stepUp('bill', { action: 'bill_pay', amount: aed(body.amountMinor), payee: biller.name });
    const now = this.d.now();
    const payment: BillPayment = {
      id: this.id('bpy'),
      accountId: body.accountId,
      billerId: biller.id,
      billerName: biller.name,
      amount: { amountMinor: body.amountMinor, currency: body.currency },
      fields: body.fields,
      state: 'COMPLETED',
      receipt: `RCP${90000 + this.seq}`,
      createdAt: now,
      updatedAt: now,
    };
    this.paymentsState = [payment, ...this.paymentsState];
    return this.d.log('payBill', payment);
  };

  billPayments = async () => {
    this.on();
    return this.d.log('billPayments', this.paymentsState);
  };

  billPayment = async (id: string) => {
    this.on();
    const payment = this.paymentsState.find((p) => p.id === id);
    if (!payment) throw new DemoApiError(404, 'bill_payment_not_found');
    return this.d.log('billPayment', {
      payment,
      bankAnswering: payment.state !== 'UNKNOWN',
      companyId: this.d.companyId(),
      companyName: 'Dune Trading LLC',
    });
  };

  bankBillPayments = async () => {
    this.on();
    const rows: BankBillPayment[] = [
      ...this.paymentsState
        .filter((p) => p.state === 'COMPLETED')
        .map((p) => ({
          amount: p.amount,
          at: p.updatedAt,
          billerName: p.billerName,
          receipt: p.receipt,
          state: 'COMPLETED',
          paymentId: p.id,
        })),
      {
        amount: aed(25_000),
        at: '2026-10-05T07:40:00Z',
        billerName: 'Road Toll Account',
        receipt: 'RCP77105',
        state: 'COMPLETED',
        paymentId: null,
      },
    ];
    return this.d.log('bankBillPayments', rows);
  };

  private card(id: string) {
    const card = this.d.cards().find((c) => c.id === id);
    if (!card) throw new DemoApiError(404, 'card_not_found');
    return card;
  }

  private setCard(next: Card) {
    this.d.setCards(this.d.cards().map((c) => (c.id === next.id ? next : c)));
    return next;
  }

  /** Card activation and cancellation are the bank's card actions in every region; only limits are the UAE bank's. */
  activateCard = async (id: string) => {
    const card = this.card(id);
    if (!card.activationRequired) throw new DemoApiError(409, 'card_not_awaiting_activation');
    await this.d.stepUp('card', { action: 'card_activate', last4: card.last4 });
    return this.d.log(
      'activateCard',
      this.setCard({ ...card, state: 'ACTIVE', activationRequired: false, updatedAt: this.d.now() }),
    );
  };

  cancelCard = async (id: string, reason: CancelReason) => {
    const card = this.card(id);
    if (!['ACTIVE', 'FROZEN', 'PENDING'].includes(card.state)) throw new DemoApiError(409, 'card_not_active');
    if (!reason) throw new DemoApiError(422, 'validation_failed');
    await this.d.stepUp('card', { action: 'card_cancel', last4: card.last4 });
    return this.d.log('cancelCard', this.setCard({ ...card, state: 'CANCELLED', updatedAt: this.d.now() }));
  };

  private limits(id: string): CardLimits {
    return (
      this.limitsState.get(id) ?? {
        cardId: id,
        items: [
          { period: 'DAILY', max: aed(2_000_000), used: aed(345_000), active: true },
          { period: 'MONTHLY', max: aed(15_000_000), used: aed(4_120_000), active: true },
          { period: 'TRANSACTION', max: aed(1_000_000), used: null, active: true },
        ],
      }
    );
  }

  cardLimits = async (id: string) => {
    if (!this.d.active()) throw new DemoApiError(409, 'limits_unavailable');
    this.card(id);
    return this.d.log('cardLimits', this.limits(id));
  };

  setCardLimit = async (id: string, period: string, maxMinor: number, currency: string) => {
    this.on();
    const card = this.card(id);
    if (card.state !== 'ACTIVE') throw new DemoApiError(409, 'card_not_active');
    if (!['DAILY', 'MONTHLY'].includes(period) || maxMinor <= 0)
      throw new DemoApiError(422, 'validation_failed');
    await this.d.stepUp('card', { action: 'card_limit', last4: card.last4 });
    const next: CardLimits = {
      cardId: id,
      items: this.limits(id).items.map((l) =>
        l.period === period ? { ...l, max: { amountMinor: maxMinor, currency } } : l,
      ),
    };
    this.limitsState.set(id, next);
    return this.d.log('setCardLimit', next);
  };
}
