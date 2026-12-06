import { ApiError, errorText, onPlanRefusal, type PlanRefusal } from '../api/errors';
import { LiveOnGemApi } from '../api/live';
import { loadPublicCatalogue, plansNotOffered, plansOf } from '../plans/api';

interface Seen {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
}

function client(answer: (s: Seen, n: number) => Response = () => new Response('{}', { status: 200 })) {
  const seen: Seen[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const s = {
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: init.body,
    };
    seen.push(s);
    return answer(s, seen.length);
  }) as unknown as typeof fetch;
  let n = 0;
  const api = new LiveOnGemApi({
    baseUrl: '',
    fetchImpl,
    getToken: () => Promise.resolve('t'),
    reverify: () => Promise.resolve(true),
    newKey: () => `key-${++n}`,
    companyId: 'cmp_1',
  });
  return { api, seen, plans: plansOf(api) };
}

const problem = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify({ status, ...body }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });

const subscription = { plan: { key: 'pro', name: 'Pro', rank: 1 }, currency: 'USD', canManage: true };

describe('OG-106 subscription calls on the live client', () => {
  it('AC-R12.1 every call is the contract endpoint with its method, the company and the bearer', async () => {
    const { plans, seen } = client((s) =>
      s.url.endsWith('/invoices')
        ? new Response('{"items":[]}', { status: 200 })
        : new Response(JSON.stringify(subscription), { status: 200 }),
    );
    await plans.subscription();
    await plans.catalogue();
    await plans.preview({ planKey: 'ultra', termMonths: 12 });
    await plans.change({ planKey: 'ultra', termMonths: 12 });
    await plans.keepPlan();
    await plans.cancel();
    await plans.addAddOn('cards_pack_5');
    await plans.removeAddOn('sao/1');
    await plans.invoices();
    await plans.invoice('sin_1');
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /v1/subscription',
      'GET /v1/subscription/plans',
      'POST /v1/subscription/change/preview',
      'POST /v1/subscription/change',
      'DELETE /v1/subscription/pending-change',
      'POST /v1/subscription/cancel',
      'POST /v1/subscription/add-ons',
      'DELETE /v1/subscription/add-ons/sao%2F1',
      'GET /v1/subscription/invoices',
      'GET /v1/subscription/invoices/sin_1',
    ]);
    for (const s of seen) {
      expect(s.headers.Authorization).toBe('Bearer t');
      expect(s.headers['X-Company-Id']).toBe('cmp_1');
    }
    expect(JSON.parse(seen[3]!.body as string)).toEqual({ planKey: 'ultra', termMonths: 12, channel: 'WEB' });
    expect(JSON.parse(seen[6]!.body as string)).toEqual({ key: 'cards_pack_5' });
  });

  it('AC-R12.8 a cancel is previewed with cancel true; a plan change is previewed without it; fallbackPlan is read', async () => {
    const { plans, seen } = client((s) =>
      s.url.endsWith('/plans')
        ? new Response(JSON.stringify({ currency: 'USD', terms: [], plans: [], fallbackPlan: 'free' }), {
            status: 200,
          })
        : new Response('{}', { status: 200 }),
    );
    await plans.preview({ planKey: 'free', termMonths: 1, cancel: true });
    await plans.preview({ planKey: 'ultra', termMonths: 12 });
    expect(JSON.parse(seen[0]!.body as string)).toEqual({ planKey: 'free', termMonths: 1, cancel: true });
    expect(JSON.parse(seen[1]!.body as string)).toEqual({ planKey: 'ultra', termMonths: 12 });
    expect((await plans.catalogue()).fallbackPlan).toBe('free');
  });

  it('AC-R12.4 every write carries an Idempotency-Key, the caller’s own when it gives one; reads carry none', async () => {
    const { plans, seen } = client(() => new Response(JSON.stringify(subscription), { status: 200 }));
    await plans.subscription();
    await plans.change({ planKey: 'ultra', termMonths: 1 }, 'change-key');
    await plans.cancel('cancel-key');
    await plans.addAddOn('cards_pack_5', 'add-key');
    await plans.keepPlan();
    await plans.removeAddOn('sao_1');
    expect(seen[0]!.headers['Idempotency-Key']).toBeUndefined();
    expect(seen.slice(1, 4).map((s) => s.headers['Idempotency-Key'])).toEqual([
      'change-key',
      'cancel-key',
      'add-key',
    ]);
    expect(seen[4]!.headers['Idempotency-Key']).toBeTruthy();
    expect(seen[5]!.headers['Idempotency-Key']).toBeTruthy();
  });

  it('AC-R12.4 409 plan_does_not_fit and collection_failed keep the fields the API sent', async () => {
    const refusals = [{ allowance: 'cards', title: 'Cards', used: 7, limit: 2 }];
    const fit = client(() => problem(409, { code: 'plan_does_not_fit', refusals }));
    await expect(fit.plans.change({ planKey: 'free', termMonths: 1 })).rejects.toMatchObject({
      status: 409,
      code: 'plan_does_not_fit',
      body: { refusals },
    });
    const failed = client(() => problem(409, { code: 'collection_failed', reason: 'insufficient_funds' }));
    await expect(failed.plans.addAddOn('cards_pack_5')).rejects.toMatchObject({
      code: 'collection_failed',
      body: { reason: 'insufficient_funds' },
    });
  });

  it('AC-R12.9 404 plans_not_offered, the 404 of an older core and an answer that is no subscription all read as not offered', async () => {
    for (const answer of [
      () => problem(404, { code: 'plans_not_offered' }),
      () => new Response('<html>Not Found</html>', { status: 404 }),
      () => new Response('{}', { status: 200 }),
    ]) {
      const { plans } = client(answer);
      const e = await plans.subscription().catch((x: unknown) => x);
      expect(e).toBeInstanceOf(ApiError);
      expect(plansNotOffered(e)).toBe(true);
    }
    const down = client(() => problem(503, { code: 'provider_unavailable' }));
    expect(plansNotOffered(await down.plans.subscription().catch((x: unknown) => x))).toBe(false);
  });

  it('AC-R13.1 403 plan_upgrade_required with reason feature reaches the one handler for a write, with the feature', async () => {
    const heard: (PlanRefusal | null)[] = [];
    const stop = onPlanRefusal((r) => heard.push(r));
    try {
      const { api } = client(() =>
        problem(403, {
          code: 'plan_upgrade_required',
          detail: 'Spend management is not in your plan.',
          reason: 'feature',
          feature: 'spend',
          plan: 'pro',
        }),
      );
      const e = (await api
        .createInvite('cmp_1', { email: 'a@b.example', role: 'MEMBER' })
        .catch((x: unknown) => x)) as ApiError;
      expect(e.code).toBe('plan_upgrade_required');
      expect(e.plan).toEqual({ reason: 'feature', feature: 'spend', plan: 'pro' });
      expect(heard).toEqual([{ reason: 'feature', feature: 'spend', plan: 'pro' }]);
      expect(errorText(e)).toBe('Spend management is not part of your plan.');
      // A refused read is shown by the page that asked; it does not open the dialog.
      await api.cards().catch(() => undefined);
      expect(heard).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it('AC-R13.2 reason allowance carries the allowance, the limit and what is used, for each of the four actions', async () => {
    const heard: (PlanRefusal | null)[] = [];
    const stop = onPlanRefusal((r) => heard.push(r));
    try {
      const { api } = client(() =>
        problem(403, {
          code: 'plan_upgrade_required',
          detail: 'Your plan includes 10 cards.',
          reason: 'allowance',
          allowance: 'cards',
          limit: 10,
          used: 10,
          plan: 'pro',
        }),
      );
      const actions: (() => Promise<unknown>)[] = [
        () => api.createInvite('cmp_1', { email: 'a@b.example', role: 'MEMBER' }),
        () => api.openCurrencyAccount({ currency: 'EUR' }),
        () => api.createPayment({ fromAccountId: 'a', rail: 'ACH', amountMinor: 1, currency: 'USD' }),
        () =>
          api.call('POST', '/v1/spend/employees/emp_1/card', {
            json: { dateOfBirth: '1990-04-02' },
          }),
      ];
      for (const action of actions) {
        const e = (await action().catch((x: unknown) => x)) as ApiError;
        expect(e.plan).toEqual({ reason: 'allowance', allowance: 'cards', limit: 10, used: 10, plan: 'pro' });
        expect(errorText(e)).toBe('Your plan includes 10 cards and you have 10.');
      }
      expect(heard).toHaveLength(4);
    } finally {
      stop();
    }
  });

  it('AC-R13.1 the brand’s own flag keeps its answer: feature_disabled is not a plan refusal', async () => {
    const heard: unknown[] = [];
    const stop = onPlanRefusal((r) => heard.push(r));
    try {
      const { api } = client(() => problem(403, { code: 'feature_disabled', feature: 'cards' }));
      const e = (await api.setCardFrozen('c', true).catch((x: unknown) => x)) as ApiError;
      expect(e.code).toBe('feature_disabled');
      expect(e.plan).toBeNull();
      expect(heard).toEqual([]);
    } finally {
      stop();
    }
  });
});

describe('OG-106 the public catalogue', () => {
  it('AC-R14.1 GET /v1/public/brand/plans is asked without a token or cookies, with an allowed brand override', async () => {
    const calls: [string, RequestInit][] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(
        JSON.stringify({
          brand: 'harbor',
          currency: 'USD',
          terms: [{ months: 1 }],
          plans: [{ key: 'free' }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const c = await loadPublicCatalogue('https://api.example/', 'harbor', fetcher);
    expect(calls[0]![0]).toBe('https://api.example/v1/public/brand/plans?brand=harbor');
    expect(calls[0]![1].credentials).toBe('omit');
    expect(calls[0]![1].headers).toEqual({ Accept: 'application/json' });
    expect(c?.plans).toHaveLength(1);
    expect(c?.addOns).toEqual([]);
    const missing = (async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    expect(await loadPublicCatalogue('https://api.example', null, missing)).toBeNull();
  });
});
