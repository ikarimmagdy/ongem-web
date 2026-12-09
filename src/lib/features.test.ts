import {
  FEATURE_KEYS,
  featureOfPath,
  featureOn,
  features,
  loadFeatures,
  navOn,
  parseFeatures,
  pathOn,
  setFeatures,
} from './features';

/** OG-101 (ADR-0060): the brand's feature flags in the founder web, and the contract with an older core. */

const answer = (body: unknown, ok = true, status = 200) =>
  (async () => ({ ok, status, json: async () => body })) as unknown as typeof fetch;

afterEach(() => setFeatures({}));

/** OG-022 T33: the UAE bank's capabilities stay off in a US build without an answer. */
const UAE_ONLY: readonly string[] = ['term_deposits', 'bill_payments', 'bank_cases'];

describe('OG-101 R6: the flags and what they hide', () => {
  it('AC_R6_1 a missing key is on, only an explicit false is off', () => {
    expect(FEATURE_KEYS).toHaveLength(18);
    FEATURE_KEYS.forEach((k) => expect(featureOn(k)).toBe(!UAE_ONLY.includes(k)));
    setFeatures({ cards: false, support: true });
    expect(featureOn('cards')).toBe(false);
    expect(featureOn('support')).toBe(true);
    expect(featureOn('spend')).toBe(true);
  });

  it('AC_R6_1 an answer keeps only true and false values', () => {
    expect(
      parseFeatures({ brand: 'harbor', version: 2, features: { cards: false, spend: 'no', x: 1 } }),
    ).toEqual({ cards: false });
    expect(parseFeatures({ brand: 'harbor' })).toBeNull();
    expect(parseFeatures({ features: [] })).toBeNull();
    expect(parseFeatures('nothing')).toBeNull();
  });

  it('AC_R6_2 each page and menu entry belongs to its feature, and plain banking to none', () => {
    expect(featureOfPath('/cards')).toBe('cards');
    expect(featureOfPath('/cards/crd_1')).toBe('cards');
    // G-633: the page also holds linking an account by hand and the requirement; only its top-up form is Add money's.
    expect(featureOfPath('/payments/top-up')).toBeNull();
    expect(featureOfPath('/payments/schedules')).toBe('scheduled_payments');
    expect(featureOfPath('/payments/abroad')).toBe('international_payments');
    expect(featureOfPath('/payments/convert')).toBe('currency_accounts');
    expect(featureOfPath('/get-paid/checkout/chk_1')).toBe('get_paid');
    expect(featureOfPath('/spend/exports')).toBe('spend_exports');
    expect(featureOfPath('/spend/me')).toBe('spend');
    expect(featureOfPath('/support/new')).toBe('support');
    expect(featureOfPath('/team')).toBe('team_invitations');
    [
      '/',
      '/accounts',
      '/payments',
      '/payments/new',
      '/payments/recipients',
      '/documents',
      '/settings',
    ].forEach((p) => expect(featureOfPath(p)).toBeNull());
    setFeatures({ cards: false, international_payments: false });
    expect(pathOn('/cards')).toBe(false);
    expect(pathOn('/accounts')).toBe(true);
    expect(navOn('cards')).toBe(false);
    expect(navOn('accounts')).toBe(true);
    // Payments abroad and conversions share a list: it stays while either is on.
    expect(pathOn('/payments/international')).toBe(true);
    expect(pathOn('/payments/abroad')).toBe(false);
    setFeatures({ international_payments: false, currency_accounts: false });
    expect(pathOn('/payments/international')).toBe(false);
    expect(pathOn('/payments/movements/mov_1')).toBe(false);
  });
});

describe('OG-101 R4: reading the flags, and an older core', () => {
  it('AC_R4_2 the answer sets the flags, asked once at the public path with no credentials', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetcher = (async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return { ok: true, status: 200, json: async () => ({ brand: 'harbor', features: { spend: false } }) };
    }) as unknown as typeof fetch;
    const got = await loadFeatures('harbor', 'https://api.example.test/', fetcher, null);
    expect(got).toEqual({ spend: false });
    expect(featureOn('spend')).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe('https://api.example.test/v1/public/brand/features');
    expect(calls[0]![1]?.credentials).toBe('omit');
  });

  it('AC_R4_3 a core without the endpoint (404) leaves every feature on', async () => {
    setFeatures({ cards: false });
    await loadFeatures('harbor', '/api', answer({ code: 'not_found' }, false, 404), null);
    expect(features()).toEqual({});
    FEATURE_KEYS.forEach((k) => expect(featureOn(k)).toBe(!UAE_ONLY.includes(k)));
  });

  it('AC_R4_3 an answer that is not the contract, or no network, leaves every feature on', async () => {
    await loadFeatures('harbor', '/api', answer({ hello: 'world' }), null);
    expect(features()).toEqual({});
    const down = (async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    await loadFeatures('harbor', '/api', down, null);
    expect(features()).toEqual({});
  });

  it('AC_R4_4 the last answer for the brand holds until the next one, so an off feature does not flash', async () => {
    await loadFeatures('harbor', '/api', answer({ brand: 'harbor', features: { cards: false } }), null);
    setFeatures({});
    let release: (v: unknown) => void = () => undefined;
    const slow = (() => new Promise((r) => (release = r))) as unknown as typeof fetch;
    const pending = loadFeatures('harbor', '/api', slow, null);
    expect(featureOn('cards')).toBe(false);
    release({ ok: true, status: 200, json: async () => ({ brand: 'harbor', features: { cards: true } }) });
    await pending;
    expect(featureOn('cards')).toBe(true);
    // Another brand's kept flags are never used.
    setFeatures({});
    void loadFeatures('ongem', '/api', slow, null);
    expect(featureOn('cards')).toBe(true);
  });

  it("AC_R4_5 an override the server does not honour is not taken as the asked brand's flags", async () => {
    await loadFeatures('ongem', '/api', answer({ brand: 'ongem', features: { cards: false } }), 'harbor');
    expect(featureOn('cards')).toBe(true);
    const asked: string[] = [];
    const fetcher = (async (url: string) => {
      asked.push(url);
      return { ok: true, status: 200, json: async () => ({ brand: 'harbor', features: { cards: false } }) };
    }) as unknown as typeof fetch;
    await loadFeatures('ongem', '/api', fetcher, 'harbor');
    expect(asked[0]).toBe('/api/v1/public/brand/features?brand=harbor');
    expect(featureOn('cards')).toBe(false);
  });
});

describe('G-479: a production build shows only what core says is on', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('a missing key is off in a production build and on in a development build', () => {
    vi.stubEnv('VITE_ENVIRONMENT', 'production');
    FEATURE_KEYS.forEach((k) => expect(featureOn(k)).toBe(false));
    setFeatures({ cards: true });
    expect(featureOn('cards')).toBe(true);
    expect(featureOn('add_money')).toBe(false);
    expect(navOn('cards')).toBe(true);
    expect(navOn('exchange')).toBe(false);
    expect(pathOn('/payments/top-up')).toBe(true);
    expect(pathOn('/payments/abroad')).toBe(false);
    expect(pathOn('/payments/movements')).toBe(false);
    expect(pathOn('/accounts')).toBe(true);
    vi.stubEnv('VITE_ENVIRONMENT', '');
    expect(featureOn('add_money')).toBe(true);
  });

  it('no answer from core leaves every feature off in a production build', async () => {
    vi.stubEnv('VITE_ENVIRONMENT', 'production');
    await loadFeatures('ongem', '/api', answer(null, false, 404), null);
    FEATURE_KEYS.forEach((k) => expect(featureOn(k)).toBe(false));
    const down = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    await loadFeatures('ongem', '/api', down, null);
    expect(featureOn('international_payments')).toBe(false);
  });
});
