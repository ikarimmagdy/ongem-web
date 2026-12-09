// content-check: data (feature keys of ongem-core's catalogue; no text a customer reads)
import { useSyncExternalStore } from 'react';
import { isProduction } from '../public/site';
import { brandOverride } from './brand';
import { IS_AE } from '../region';

/**
 * Feature flags per brand (OG-101, ADR-0060): what ongem-core answers at `GET /v1/public/brand/features` for the brand
 * of this site. A feature that is off has no menu entry, tab, button or page here, and a direct link to it lands on
 * Home like any path that does not exist. The API refuses it whatever the web shows.
 *
 * The contract with an older core: a key that is missing, an answer that cannot be read and no answer at all (404, no
 * network) each mean "on" in a development build, so a core that has not been upgraded loses nothing. In a production
 * build (`VITE_ENVIRONMENT=production`) they mean "off": only what core answers as on is shown (G-479).
 */
export const FEATURE_KEYS = [
  'cards',
  'add_money',
  'scheduled_payments',
  'international_payments',
  'currency_accounts',
  'statements',
  'exports',
  'get_paid',
  'pay_links',
  'spend',
  'spend_exports',
  'assistant',
  'support',
  'team_invitations',
  'partner_api',
  'term_deposits',
  'bill_payments',
  'bank_cases',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export type FeatureFlags = Readonly<Record<string, boolean>>;

const NONE: FeatureFlags = Object.freeze({});
let current: FeatureFlags = NONE;
const listeners = new Set<() => void>();

/**
 * OG-022 T33: the UAE bank's capabilities, off in ongem-core's catalogue unless a brand switches them on. Without an
 * answer they are on only in a development build for the UAE, so a US build never shows them by default.
 */
const UAE_FEATURES: ReadonlySet<string> = new Set(['term_deposits', 'bill_payments', 'bank_cases']);

/** Whether [key] is on: core's answer, else on in a development build and off in a production build (G-479). */
export const featureOn = (key: FeatureKey, flags: FeatureFlags = current): boolean =>
  flags[key] ?? (!isProduction() && (!UAE_FEATURES.has(key) || IS_AE));

export const features = (): FeatureFlags => current;

export function setFeatures(next: FeatureFlags) {
  const same =
    Object.keys(next).length === Object.keys(current).length &&
    Object.entries(next).every(([k, v]) => current[k] === v);
  if (same) return;
  current = Object.freeze({ ...next });
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The flags for a component, rendered again when ongem-core's answer arrives. */
export const useFeatures = (): FeatureFlags => useSyncExternalStore(subscribe, features, features);

/** The `features` map of an answer: only true and false values are kept; anything else is no answer for that key. */
export function parseFeatures(body: unknown): FeatureFlags | null {
  if (typeof body !== 'object' || body === null) return null;
  const map = (body as { features?: unknown }).features;
  if (typeof map !== 'object' || map === null || Array.isArray(map)) return null;
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(map)) if (typeof v === 'boolean') out[k] = v;
  return out;
}

const CACHE_KEY = 'ongem.features';

/** The flags kept from the last answer for [brand], so a feature that is off does not flash on a reload. */
function remembered(brand: string): FeatureFlags | null {
  try {
    const kept = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { brand?: string } | null;
    return kept && kept.brand === brand ? parseFeatures(kept) : null;
  } catch {
    return null;
  }
}

function remember(brand: string, flags: FeatureFlags) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ brand, features: flags }));
  } catch {
    // No storage: the flags are asked again on the next load.
  }
}

function forget() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // Nothing kept.
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL?.trim() || '/api-dev';

/**
 * Reads `GET /v1/public/brand/features` once at start, with the brand (`?brand=` passes an allowed override through).
 * Until it answers, the flags kept from the last answer for [brandId] hold; when it cannot answer, everything is on in
 * a development build and off in a production build.
 */
export async function loadFeatures(
  brandId: string,
  base: string = API_BASE,
  fetcher: typeof fetch = fetch,
  override: string | null = brandOverride(),
): Promise<FeatureFlags> {
  const kept = remembered(override ?? brandId);
  if (kept) setFeatures(kept);
  try {
    const q = override ? `?brand=${encodeURIComponent(override)}` : '';
    const res = await fetcher(`${base.replace(/\/$/, '')}/v1/public/brand/features${q}`, {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const body: unknown = await res.json();
      const next = parseFeatures(body);
      const answered = (body as { brand?: unknown } | null)?.brand;
      // A server that does not allow the override answers its own brand: its flags are not the asked brand's.
      if (next && (!override || answered === override)) {
        setFeatures(next);
        remember(typeof answered === 'string' ? answered : brandId, next);
        return next;
      }
    }
    // An older core has no such endpoint, or the answer is not one: everything is on (off in production), nothing stale is kept.
    setFeatures(NONE);
    forget();
  } catch {
    // Unreachable server: what was kept stays; with nothing kept, everything is on (off in production).
  }
  return current;
}

/**
 * The feature a signed-in path belongs to, or null for a path that is plain banking. `/payments/top-up` belongs to none:
 * it also holds linking an account by hand and the G-633 requirement, which stay while Add money is off; its top-up form
 * is hidden there instead.
 */
const PATH_FEATURES: [RegExp, FeatureKey][] = [
  [/^\/cards(\/|$)/, 'cards'],
  [/^\/payments\/schedules(\/|$)/, 'scheduled_payments'],
  [/^\/payments\/abroad(\/|$)/, 'international_payments'],
  [/^\/payments\/convert(\/|$)/, 'currency_accounts'],
  [/^\/get-paid(\/|$)/, 'get_paid'],
  [/^\/spend\/exports(\/|$)/, 'spend_exports'],
  [/^\/spend(\/|$)/, 'spend'],
  [/^\/support(\/|$)/, 'support'],
  [/^\/team(\/|$)/, 'team_invitations'],
  [/^\/deposits(\/|$)/, 'term_deposits'],
  [/^\/bills(\/|$)/, 'bill_payments'],
];

export const featureOfPath = (pathname: string): FeatureKey | null =>
  PATH_FEATURES.find(([re]) => re.test(pathname))?.[1] ?? null;

/** Payments abroad and conversions share a list: it exists while either feature is on. */
export const movementsOn = (flags: FeatureFlags = current): boolean =>
  featureOn('international_payments', flags) || featureOn('currency_accounts', flags);

const MOVEMENTS_PATH = /^\/payments\/(international|movements)(\/|$)/;

/** Whether the page at [pathname] exists for this brand. */
export const pathOn = (pathname: string, flags: FeatureFlags = current): boolean => {
  if (MOVEMENTS_PATH.test(pathname)) return movementsOn(flags);
  const f = featureOfPath(pathname);
  return f === null || featureOn(f, flags);
};

/** The feature behind a side bar, tab bar or More entry (`nav.ts` ids), where it has one. */
export const NAV_FEATURES: Readonly<Record<string, FeatureKey>> = {
  cards: 'cards',
  exchange: 'currency_accounts',
  get_paid: 'get_paid',
  spend: 'spend',
  support: 'support',
  team: 'team_invitations',
  deposits: 'term_deposits',
  bills: 'bill_payments',
};

export const navOn = (id: string, flags: FeatureFlags = current): boolean => {
  const f = NAV_FEATURES[id];
  return !f || featureOn(f, flags);
};
