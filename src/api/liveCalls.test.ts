import { LiveOnGemApi } from './live';
import spec from './openapi-paths.json';

/** Calls every method of the live client against a recording fetch and checks each against ongem-core's OpenAPI paths. */
async function record() {
  const calls: Array<{ method: string; path: string }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ method: init.method ?? 'GET', path: url.split('?')[0]! });
    const page =
      (url.startsWith('/v1/recipients?') ||
        url.endsWith('/invites') ||
        /\/v1\/(currencies|corridors|international-recipients)$/.test(url)) &&
      (init.method ?? 'GET') === 'GET';
    const handover = url.startsWith('/v1/public/handover/');
    // OG-111 R10: the streamed turn answers server-sent events that end with the turn.
    if (url.endsWith('/messages/stream')) return new Response('event:turn\ndata:{}\n\n', { status: 200 });
    const body = page ? '{"items":[]}' : handover ? '{"companyName":"c","state":"open"}' : '{}';
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
  const api = new LiveOnGemApi({
    baseUrl: '',
    fetchImpl,
    getToken: () => Promise.resolve('t'),
    reverify: () => Promise.resolve(true),
  });
  const file = new File(['x'], 'x.pdf', { type: 'application/pdf' });
  await Promise.all([
    api.me(),
    api.accounts(),
    api.account('a'),
    api.transactions('a', 20),
    api.statements('a'),
    api.statement('a', '2026-09'),
    api.requestExport('a', { month: '2026-10', format: 'CSV' }),
    api.exports('a'),
    api.exportRun('a', 'e'),
    api.exportLink('a', 'e'),
    api.recipients(),
    api.createRecipient({
      kind: 'BUSINESS',
      name: 'n',
      accountNumber: '1234',
      routingNumber: '021000021',
      accountType: 'CHECKING',
    }),
    api.archiveRecipient('r'),
    api.updateRecipient('r', {
      kind: 'BUSINESS',
      name: 'n',
      iban: '',
      accountType: 'CURRENT',
      reason: 'moved',
      address: { line1: 'Office 1' },
    }),
    api.payments(null),
    api.payment('p'),
    api.createPayment({ fromAccountId: 'a', rail: 'ACH', amountMinor: 1, currency: 'USD' }),
    api.sendPayment('p'),
    api.approvePayment('p'),
    api.rejectPayment('p'),
    api.fundingSources(),
    api.fundingSource('f'),
    api.linkFundingSource({
      accountId: 'a',
      method: 'MANUAL',
      accountNumber: '1234',
      routingNumber: '021000021',
      accountType: 'CHECKING',
      ownerName: 'n',
    }),
    api.removeFundingSource('f'),
    // G-633, G-634, G-638.
    api.fundingRequirement(),
    api.accountClosure('a'),
    api.staffDecisions(),
    api.schedules(),
    api.schedule('s'),
    api.createSchedule({
      fromAccountId: 'a',
      recipientId: 'r',
      rail: 'ACH',
      amountMinor: 1,
      currency: 'USD',
      frequency: 'MONTHLY',
      interval: 1,
      startDate: '2026-12-01',
    }),
    api.pauseSchedule('s'),
    api.resumeSchedule('s'),
    api.cancelSchedule('s'),
    api.createTopUp({ fundingSourceId: 'f', toAccountId: 'a', amountMinor: 1, currency: 'USD' }),
    api.cards(),
    api.card('c'),
    api.setCardFrozen('c', true),
    api.setCardFrozen('c', false),
    api.applications(),
    api.application('x'),
    api.putOwnerIdentity('x', 'o', { idType: 'SSN', number: '1', country: 'US' }),
    api.confirmApplication('x'),
    api.submitApplication('x'),
    api.startIdCapture('x', 'PASSPORT', false),
    api.idCaptures('x'),
    api.idCapture('x', 'c'),
    api.requiredDisclosures(),
    api.disclosureText('d'),
    api.recordDisclosure('d', 'DISPLAYED'),
    api.tickets(),
    api.ticket('t'),
    api.openTicket({ subject: 's', category: 'OTHER', body: 'b' }),
    api.supportOptions(),
    api.replyToTicket('t', 'b'),
    api.attachToTicket('t', file),
    api.startConversation('WEB'),
    api.sendAssistantMessage('c', 'hi'),
    api.streamAssistantMessage('c', 'hi', () => undefined),
    api.rateAssistantTurn('t', 'UP'),
    api.confirmAssistantDraft('d', 'p'),
    api.abandonAssistantDraft('d'),
    api.startRecording('WEB'),
    api.recordEvents('s', []),
    api.notifications({ unread: true, limit: 1 }),
    api.readNotification('n'),
    api.readAllNotifications(),
    api.notificationPreferences(),
    api.setNotificationPreferences([{ kind: 'PAYMENT_SENT', email: true }]),
    api.smsConsent('en'),
    api.setSmsNumber('+15551234567', { key: 'notice.sms_consent.text', version: 1, language: 'en' }),
    api.verifySmsNumber('123456'),
    api.invites('c'),
    api.createInvite('c', { email: 'x@example.com', role: 'VIEWER' }),
    api.revokeInvite('c', 'i'),
    api.acceptInvite('tok'),
    // OG-054 multi-currency.
    api.currencies(),
    api.corridors(),
    api.corridor('c'),
    api.currencyAccountOptions(),
    api.openCurrencyAccount({ currency: 'EUR' }),
    api.receivingDetails('a'),
    api.internationalRecipients(),
    api.internationalRecipient('r'),
    api.createInternationalRecipient({
      kind: 'BUSINESS',
      name: 'n',
      country: 'DE',
      currency: 'EUR',
      scheme: 'IBAN',
      iban: 'DE89370400440532013000',
    }),
    api.archiveInternationalRecipient('r'),
    api.createQuote({ sellCurrency: 'USD', buyCurrency: 'EUR', side: 'BUY', amountMinor: 1 }),
    api.acceptQuote('q'),
    api.movements(),
    api.movement('m'),
    api.createMovement({ intent: 'CONVERT', fromAccountId: 'a', toAccountId: 'b', quoteId: 'q' }),
    api.submitMovement('m'),
    api.approveMovement('m'),
    api.rejectMovement('m'),
    api.cancelMovement('m'),
    api.requoteMovement('m', 'q'),
    api.movementReceipt('m'),
    // OG-108 founder handover.
    api.publicHandover('hnd_0123456789abcdef0123456789abcdef'),
    api.openHandover('hnd_0123456789abcdef0123456789abcdef'),
  ]);
  return calls;
}

function served(call: { method: string; path: string }) {
  const paths = spec as Record<string, string[]>;
  return Object.entries(paths).some(([template, verbs]) => {
    const re = new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`);
    return re.test(call.path) && verbs.includes(call.method.toLowerCase());
  });
}

describe('every live call is an ongem-core endpoint (OG-030 R8)', () => {
  it('every_live_call_is_in_the_openapi_AC_R8_1', async () => {
    const calls = await record();
    expect(calls).toHaveLength(98);
    expect(calls.filter((c) => !served(c))).toEqual([]);
  });
});
