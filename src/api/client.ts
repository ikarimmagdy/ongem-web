import type {
  Account,
  AccountsTotal,
  AssistantDraft,
  AssistantStreamEvent,
  AssistantTurn,
  Conversation,
  ApplicationDocument,
  ApplicationDocuments,
  IdCapture,
  IdDocument,
  RecordedEvent,
  RecordingSession,
  Application,
  Card,
  CardPage,
  CardWidgetKind,
  CardWidgetSession,
  CreatePayment,
  CreateTopUp,
  CreateSchedule,
  PaymentSchedule,
  FundingSource,
  FundingRequirement,
  AccountClosure,
  StaffDecision,
  LinkFundingSource,
  CreateRecipient,
  DisclosureEventView,
  DisclosureText,
  Me,
  OpenTicket,
  SupportOptions,
  Owner,
  OwnerIdentity,
  OwnerThreshold,
  OnboardingRules,
  Payment,
  PaymentPage,
  Recipient,
  RequiredDisclosure,
  Statement,
  StatementRef,
  ExportLink,
  ExportRequest,
  ExportRun,
  ExportFormat,
  TicketDetail,
  TicketSummary,
  Transaction,
  DeviceFilter,
  DevicePage,
  SecuritySummary,
  Inbox,
  InviteAccepted,
  InviteStatus,
  SignUpConsent,
  InviteCreated,
  InviteView,
  MyInvite,
  NotificationPreferences,
  SmsConsentAcceptance,
  SmsConsentText,
  PreferenceChange,
  CurrencyInfo,
  Corridor,
  CurrencyAccountOptions,
  ReceivingDetails,
  InternationalRecipient,
  CreateInternationalRecipient,
  CreateQuote,
  FxQuote,
  CreateMovement,
  Movement,
  MovementReceipt,
  PublicHandover,
  HandoverOpened,
  CardCandidate,
  IssueCard,
} from './types';
import type { Whereami } from './live';

/** The customer API as the founder web uses it: call for call the same as ongem-app's OnGemApi.kt. */
export interface OnGemApi {
  readonly kind: 'demo' | 'live';
  /** The company every call of this client runs in (X-Company-Id, G-69); null is the person's default company. */
  readonly companyId: string | null;
  /** A new client for [companyId], so nothing the screens loaded for the previous company is reused (G-69). */
  forCompany(companyId: string | null): OnGemApi;
  /** OG-023 R12: the region whose API this client calls (US or AE). */
  readonly region: string;
  /**
   * The same person on [region]'s API, in their default company there; null when this build knows no API for that
   * region. The client's own region answers itself.
   */
  forRegion(region: string): OnGemApi | null;
  /**
   * OG-022 R2, R25: where the person's company lives, asked before anything else on a region that may not know the
   * person; it writes nothing and binds no device. No company and no region means that region does not hold them.
   */
  whereami(): Promise<Whereami>;
  /** OG-023 R6: the company's invitations, newest first (member:invite). */
  invites(companyId: string): Promise<InviteView[]>;
  /** A role no wider than the caller's; the token and link come back this once. 409 invite_exists. */
  createInvite(companyId: string, request: { email: string; role: string }): Promise<InviteCreated>;
  revokeInvite(companyId: string, inviteId: string): Promise<InviteView>;
  /** UX-A-19: the invite link's state and company, asked without a token, cookies or a device. */
  inviteStatus(token: string): Promise<InviteStatus>;
  /** OG-023 R7: 410 invite_not_valid, 403 invite_email_mismatch, 409 membership_limit. */
  acceptInvite(token: string): Promise<InviteAccepted>;
  /** OG-023 4.5: invitations waiting for the person's verified email in this region, oldest first (no company). */
  myInvites(): Promise<MyInvite[]>;
  /** OG-023 4.6: accepts one of them; 410 invite_not_valid, 409 membership_limit, 409 invalid_transition. */
  acceptMyInvite(inviteId: string): Promise<InviteAccepted>;
  /**
   * OG-108: what a handover link names (`GET /v1/public/handover/{ref}`), asked without a token, cookies or a device.
   * 404 `not_found` for a link the API does not know.
   */
  publicHandover(ref: string): Promise<PublicHandover>;
  /**
   * OG-108: opens the handed-over application for the signed-in founder. 404 `not_found`, 409
   * `handover_email_mismatch` (signed in with another email than the one the partner named), 409 `handover_ended`.
   */
  openHandover(ref: string): Promise<HandoverOpened>;
  me(): Promise<Me>;
  /**
   * FA-029, Web A-23: the person's bound devices (GET /v1/devices), newest first, one page. `state` DEFAULT (the
   * default) hides devices signed out long ago; ALL lists every one. `total` is how many matched.
   */
  devices(query?: { state?: DeviceFilter; offset?: number; limit?: number }): Promise<DevicePage>;
  /** UX-A-03: the latest acceptance recorded at sign-up; null when none was recorded (404 not_found). */
  signUpConsent(): Promise<SignUpConsent | null>;
  /** UX-A-03: records the terms and privacy versions accepted and the recording choice, right after sign-up. */
  recordSignUpConsent(consent: Omit<SignUpConsent, 'acceptedAt'>): Promise<SignUpConsent>;
  /** FA-029: signs a device out for good (DELETE /v1/devices/{id}); its next call is refused. */
  revokeDevice(id: string): Promise<void>;
  /** FA-029, FA-055: the authenticator, the last sign-in and recent sign-ins of the person. */
  securitySummary(): Promise<SecuritySummary>;
  accounts(): Promise<Account[]>;
  /** OG-049: the indicative total across currencies, for display only; asked only when the accounts differ in currency. */
  accountsTotal(): Promise<AccountsTotal>;
  account(id: string): Promise<Account>;
  /** Newest first; the API pages by limit (1 to 100), so the next page asks for a longer list. */
  transactions(accountId: string, limit: number): Promise<Transaction[]>;
  statements(accountId: string): Promise<StatementRef[]>;
  statement(accountId: string, period: string): Promise<Statement>;
  /** OG-024: queues an export of the account's posted activity; 202 with the run (QUEUED). Needs export:create. */
  requestExport(accountId: string, request: ExportRequest): Promise<ExportRun>;
  /** Newest first, without links. */
  exports(accountId: string): Promise<ExportRun[]>;
  /** One run; a DONE run carries a fresh 15 minute link. */
  exportRun(accountId: string, runId: string): Promise<ExportRun>;
  /** A fresh link to a DONE run's file (429 rate_limited over the hourly limit). */
  exportLink(accountId: string, runId: string): Promise<ExportLink>;
  recipients(): Promise<Recipient[]>;
  /** Step-up: a 403 reverification_required is answered before this returns. */
  createRecipient(request: CreateRecipient): Promise<Recipient>;
  archiveRecipient(id: string): Promise<Recipient>;
  /** recipient:manage and step-up (recipient); a new version with the reason. */
  updateRecipient(id: string, request: CreateRecipient): Promise<Recipient>;
  payments(cursor?: string | null, limit?: number): Promise<PaymentPage>;
  payment(id: string): Promise<Payment>;
  /** G-638: every decision the brand's staff made on the company's payments, newest first. */
  staffDecisions(): Promise<StaffDecision[]>;
  createPayment(request: CreatePayment): Promise<Payment>;
  /** Step-up, the same Idempotency-Key on the retry. */
  sendPayment(id: string): Promise<Payment>;
  /** A second person approves a payment waiting in PENDING_APPROVAL (not its maker); step-up. */
  approvePayment(id: string): Promise<Payment>;
  /** A second person declines it; it ends REJECTED and nothing moves. FA-037: an optional reason the requester sees. */
  rejectPayment(id: string, reason?: string): Promise<Payment>;
  /** FA-034: the PDF receipt of a payment that has left (409 receipt_unavailable before). */
  paymentReceipt(id: string): Promise<Blob>;
  /** G-40: the company's own accounts at other banks, not removed, newest first. */
  fundingSources(): Promise<FundingSource[]>;
  /** G-633: whether a verified account of the company's own at another bank is required now, and whether it has one. */
  fundingRequirement(): Promise<FundingRequirement>;
  /** G-634, G-635: the account's closure status, its held balance and the last closure notice. */
  accountClosure(accountId: string): Promise<AccountClosure>;
  /** One, read again at the bank: an UNVERIFIED one becomes VERIFIED once the bank holds it so. */
  fundingSource(id: string): Promise<FundingSource>;
  /** Step-up. Typed in, so it starts UNVERIFIED. */
  linkFundingSource(request: LinkFundingSource): Promise<FundingSource>;
  /** Step-up. A top-up already sent is not affected. */
  removeFundingSource(id: string): Promise<FundingSource>;
  /** Step-up. An ACH debit from a VERIFIED funding source; the answer is the payment, often PENDING_APPROVAL. */
  createTopUp(request: CreateTopUp): Promise<Payment>;
  /** G-120: the company's scheduled payments, newest first, without their runs. */
  schedules(): Promise<PaymentSchedule[]>;
  /** One schedule with its latest runs. */
  schedule(id: string): Promise<PaymentSchedule>;
  /** Step-up. ACH only until the bank confirms scheduled internal transfers (Q-128). */
  createSchedule(request: CreateSchedule): Promise<PaymentSchedule>;
  pauseSchedule(id: string): Promise<PaymentSchedule>;
  /** Step-up. Active again from today; dates passed while paused are not made. */
  resumeSchedule(id: string): Promise<PaymentSchedule>;
  cancelSchedule(id: string): Promise<PaymentSchedule>;
  cards(cursor?: string | null): Promise<CardPage>;
  card(id: string): Promise<Card>;
  /** OG-013-R1: the owners a card can be issued for. */
  cardCandidates(): Promise<CardCandidate[]>;
  /** OG-013-R1: issues a virtual card at the bank (step-up first, once per Idempotency-Key). */
  issueCard(r: IssueCard): Promise<Card>;
  setCardFrozen(id: string, frozen: boolean): Promise<Card>;
  /** Step-up: a five minute token for the bank's card widget; never stored. */
  cardWidget(id: string, kind: CardWidgetKind): Promise<CardWidgetSession>;
  applications(): Promise<Application[]>;
  /** OG-069: the beneficial owner threshold in force (configuration in ongem-core, never a number in the client). */
  ownerThreshold(): Promise<OwnerThreshold>;
  /** OG-070: every onboarding rule in force (configuration in ongem-core, never a number or list in the client). */
  onboardingRules(): Promise<OnboardingRules>;
  application(id: string): Promise<Application>;
  putOwnerIdentity(applicationId: string, ownerId: string, identity: OwnerIdentity): Promise<Owner>;
  confirmApplication(id: string): Promise<Application>;
  submitApplication(id: string): Promise<Application>;
  /** OG-109: the documents asked for on the application and the documents on it. */
  applicationDocuments(applicationId: string): Promise<ApplicationDocuments>;
  /** OG-109: one file for an open request; the API reads its type from the bytes and checks it before storing it. */
  uploadApplicationDocument(
    applicationId: string,
    requestId: string,
    file: File,
  ): Promise<ApplicationDocument>;
  /** OG-109: a new file in place of a document this company uploaded that the bank does not have yet. */
  replaceApplicationDocument(
    applicationId: string,
    documentId: string,
    file: File,
  ): Promise<ApplicationDocument>;
  /**
   * G-111: starts the caller's own ID capture; `captureUrl` is in this answer only. With [sendSms] the bank also texts
   * the link to the phone it holds.
   */
  startIdCapture(applicationId: string, document: IdDocument, sendSms: boolean): Promise<IdCapture>;
  /** The caller's own capture sessions, newest first. */
  idCaptures(applicationId: string): Promise<IdCapture[]>;
  /** One session, its status read again from the bank. */
  idCapture(applicationId: string, captureId: string): Promise<IdCapture>;
  requiredDisclosures(): Promise<RequiredDisclosure[]>;
  disclosureText(versionId: string): Promise<DisclosureText>;
  recordDisclosure(versionId: string, kind: string): Promise<DisclosureEventView>;
  tickets(): Promise<TicketSummary[]>;
  ticket(id: string): Promise<TicketDetail>;
  openTicket(request: OpenTicket): Promise<TicketDetail>;
  supportOptions(): Promise<SupportOptions>;
  replyToTicket(id: string, body: string): Promise<TicketDetail>;
  attachToTicket(id: string, file: File): Promise<TicketDetail>;
  // OG-014: the person's notices and notification choices; nothing here moves money, so no step-up.
  /** Newest first, in the company the person acts in; `unread` only unread ones. */
  notifications(opts?: { unread?: boolean; limit?: number }): Promise<Inbox>;
  readNotification(id: string): Promise<Inbox>;
  readAllNotifications(): Promise<Inbox>;
  notificationPreferences(): Promise<NotificationPreferences>;
  /** 422 mandatory_kind when email is turned off for a mandatory kind. */
  setNotificationPreferences(kinds: PreferenceChange[]): Promise<NotificationPreferences>;
  /** OG-014: the unread count for the badge (cheap; asked on focus and page change). */
  unreadCount(): Promise<number>;
  /** OG-014: the effective choices in this company, each kind with its `source`. */
  companyNotificationPreferences(): Promise<NotificationPreferences>;
  /** This company's override for the kinds listed; 422 mandatory_kind. */
  setCompanyNotificationPreferences(kinds: PreferenceChange[]): Promise<NotificationPreferences>;
  /** Removes this company's override for [kind], or for every kind; answers the effective choices. */
  resetCompanyNotificationPreferences(kind?: string): Promise<NotificationPreferences>;
  /** OG-024: the export formats this region offers. */
  exportFormats(): Promise<ExportFormat[]>;
  /** OG-033 R10: the person's language for notices (PUT /v1/me/preferences). */
  setLocale(locale: 'en' | 'ar'): Promise<void>;
  /** OG-075: the SMS consent text in [language] (English when that language has none published). */
  smsConsent(language: 'en' | 'ar'): Promise<SmsConsentText>;
  /**
   * International form (E.164) with the consent text accepted; a 6-digit code is sent to it. 422 sms_consent_required or
   * sms_consent_outdated, 429 sms_code_limit (OG-071).
   */
  setSmsNumber(number: string, consent: SmsConsentAcceptance): Promise<NotificationPreferences>;
  /** 422 sms_code_invalid, sms_code_expired or sms_consent_required, 429 sms_code_locked. */
  verifySmsNumber(code: string): Promise<NotificationPreferences>;
  // OG-031: the assistant (reads and drafts only) and screen and action recording.
  startConversation(channel: string, recordingSessionId?: string | null): Promise<Conversation>;
  sendAssistantMessage(conversationId: string, text: string): Promise<AssistantTurn>;
  /** OG-111 R10: the same turn, streamed: [onEvent] sees each read and the reply's words before the turn returns. */
  streamAssistantMessage(
    conversationId: string,
    text: string,
    onEvent: (e: AssistantStreamEvent) => void,
  ): Promise<AssistantTurn>;
  rateAssistantTurn(turnId: string, rating: 'UP' | 'DOWN'): Promise<AssistantTurn>;
  /** The founder did the drafted action in the normal screen; step-up for money, card and recipient kinds. */
  confirmAssistantDraft(draftId: string, resultRef: string): Promise<AssistantDraft>;
  abandonAssistantDraft(draftId: string): Promise<AssistantDraft>;
  startRecording(platform: string, appVersion?: string): Promise<RecordingSession>;
  recordEvents(sessionId: string, events: RecordedEvent[]): Promise<{ stored: number }>;
  // OG-054 multi-currency: every feature shows only when the API says it is on.
  /** The currencies OnGem accepts with their minor units; amounts are formatted and parsed with these. */
  currencies(): Promise<CurrencyInfo[]>;
  /** The corridors the company can send abroad on now (payment:view); none means sending abroad is off. */
  corridors(): Promise<Corridor[]>;
  corridor(id: string): Promise<Corridor>;
  /** Which currency accounts can be opened; `enabled` false hides opening one. */
  currencyAccountOptions(): Promise<CurrencyAccountOptions>;
  /** Owners (account:open), step-up (account_open). 409 currency_account_exists, 503 account_open_pending. */
  openCurrencyAccount(request: { currency: string; nickname?: string | null }): Promise<Account>;
  /** The full local details of an account, each read audited; 404 receiving_details_unavailable. */
  receivingDetails(accountId: string): Promise<ReceivingDetails>;
  internationalRecipients(): Promise<InternationalRecipient[]>;
  internationalRecipient(id: string): Promise<InternationalRecipient>;
  /** recipient:manage and step-up (recipient). */
  createInternationalRecipient(request: CreateInternationalRecipient): Promise<InternationalRecipient>;
  archiveInternationalRecipient(id: string): Promise<InternationalRecipient>;
  createQuote(request: CreateQuote): Promise<FxQuote>;
  /** Step-up (payment). */
  acceptQuote(id: string): Promise<FxQuote>;
  movements(): Promise<Movement[]>;
  movement(id: string): Promise<Movement>;
  createMovement(request: CreateMovement): Promise<Movement>;
  /** Step-up: limits, then PENDING_APPROVAL or RUNNING. */
  submitMovement(id: string): Promise<Movement>;
  /** A second person (payment:approve), step-up. */
  approveMovement(id: string): Promise<Movement>;
  rejectMovement(id: string): Promise<Movement>;
  /** Step-up. Before the legs run, or while it waits for a new quote. */
  cancelMovement(id: string): Promise<Movement>;
  /** AWAITING_QUOTE: a new accepted quote for the same conversion; step-up. */
  requoteMovement(id: string, quoteId: string): Promise<Movement>;
  movementReceipt(id: string): Promise<MovementReceipt>;
}

/** What a company role may do, mirroring ongem-core's Role (identity/access/Access.kt) and ongem-app's Permissions. */
export const Permission = {
  ACCOUNT_VIEW: 'account:view',
  PAYMENT_VIEW: 'payment:view',
  PAYMENT_CREATE: 'payment:create',
  PAYMENT_APPROVE: 'payment:approve',
  RECIPIENT_MANAGE: 'recipient:manage',
  CARD_MANAGE: 'card:manage',
  /** OG-013-R1: issue a virtual card for one of the company's owners. */
  CARD_ISSUE: 'card:issue',
  ONBOARDING_MANAGE: 'onboarding:manage',
  MEMBER_INVITE: 'member:invite',
  /** OG-024: export an account's activity; OWNER only (ongem-core seeds it for OWNER alone). */
  EXPORT_CREATE: 'export:create',
  /** OG-054: open a currency account; OWNER only. */
  ACCOUNT_OPEN: 'account:open',
  /** OG-087 spend: an employee's own card, expenses and receipts. */
  SPEND_OWN: 'spend:own',
  SPEND_VIEW: 'spend:view',
  SPEND_MANAGE: 'spend:manage',
  SPEND_APPROVE: 'spend:approve',
  SPEND_EXPORT: 'spend:export',
} as const;

/** The permissions a FROZEN, CLOSING or CLOSED company keeps (OG-023 R13): reading only. */
export const READ_ONLY = new Set<string>([
  Permission.ACCOUNT_VIEW,
  Permission.PAYMENT_VIEW,
  Permission.SPEND_VIEW,
]);

/** The roles, widest first, as ongem-core's Role lists them. */
export const ROLES = ['OWNER', 'ADMIN', 'APPROVER', 'MEMBER', 'VIEWER'] as const;

/** The roles [role] may invite to (OG-023 R6): those granting nothing [role] does not hold. */
export function invitableRoles(role: string | null | undefined): string[] {
  const mine = permissionsOf(role);
  return ROLES.filter((r) => [...permissionsOf(r)].every((p) => mine.has(p)));
}

export function permissionsOf(role: string | null | undefined): Set<string> {
  const p = Permission;
  switch ((role ?? '').toUpperCase()) {
    case 'OWNER':
      return new Set(Object.values(p));
    case 'ADMIN':
      return new Set([
        p.MEMBER_INVITE,
        p.RECIPIENT_MANAGE,
        p.PAYMENT_CREATE,
        p.PAYMENT_VIEW,
        p.CARD_MANAGE,
        p.ACCOUNT_VIEW,
        p.SPEND_OWN,
        p.SPEND_VIEW,
        p.SPEND_MANAGE,
        p.SPEND_EXPORT,
      ]);
    case 'APPROVER':
      return new Set([p.PAYMENT_APPROVE, p.PAYMENT_VIEW, p.ACCOUNT_VIEW, p.SPEND_VIEW, p.SPEND_APPROVE]);
    case 'MEMBER':
      return new Set([p.PAYMENT_CREATE, p.PAYMENT_VIEW, p.RECIPIENT_MANAGE, p.ACCOUNT_VIEW]);
    case 'VIEWER':
      return new Set([p.ACCOUNT_VIEW, p.PAYMENT_VIEW, p.SPEND_VIEW]);
    // OG-087: an employee with a company card sees their own spend and nothing else.
    case 'EMPLOYEE':
      return new Set([p.SPEND_OWN]);
    default:
      return new Set();
  }
}
