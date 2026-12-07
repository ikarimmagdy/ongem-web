import { readFileSync } from 'node:fs';
import type { HeadersPolicy } from '../../scripts/acceptance-headers.mjs';
import { clerkConfigErrors, clerkHeaders, clerkHost } from '../../scripts/clerk-check.mjs';

/** pk_<env>_ then base64 of the Frontend API host and a trailing $, as Clerk issues them. */
const key = (env: 'test' | 'live', host: string) => `pk_${env}_${btoa(`${host}$`)}`;
const DEV = 'obliging-hermit-8825.clerk.accounts.dev';
const base = () => JSON.parse(readFileSync('security-headers.json', 'utf8')) as HeadersPolicy;
const directives = (h: HeadersPolicy) =>
  Object.fromEntries(
    h.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy.split(';')
      .map((d) => d.trim().split(/\s+/))
      .map(([k, ...v]) => [k, v]),
  ) as Record<string, string[]>;

describe('Clerk key and CSP per environment (G-172, G-432)', () => {
  it('G-172 a development build may run without a key (demo) or with a test key', () => {
    expect(clerkConfigErrors({})).toEqual([]);
    expect(clerkConfigErrors({ VITE_CLERK_PUBLISHABLE_KEY: key('test', DEV) })).toEqual([]);
    expect(clerkHost(key('test', DEV))).toBe(DEV);
    expect(clerkHost('not-a-key')).toBeNull();
  });

  it('G-172 a production build refuses no key, a test key, a development instance and a malformed key', () => {
    const production = { VITE_ENVIRONMENT: 'production' };
    expect(clerkConfigErrors(production)).toEqual([expect.stringContaining('not set')]);
    expect(clerkConfigErrors({ ...production, VITE_CLERK_PUBLISHABLE_KEY: key('test', DEV) })).toEqual([
      expect.stringContaining('pk_live_'),
    ]);
    expect(
      clerkConfigErrors({ ...production, VITE_CLERK_PUBLISHABLE_KEY: key('live', 'x.clerk.accounts.dev') }),
    ).toEqual([expect.stringContaining('development instance')]);
    expect(clerkConfigErrors({ ...production, VITE_CLERK_PUBLISHABLE_KEY: 'pk_live_%%%' })).toEqual([
      expect.stringContaining('not a Clerk publishable key'),
    ]);
    expect(
      clerkConfigErrors({
        ...production,
        VITE_CLERK_PUBLISHABLE_KEY: key('live', 'clerk.founder.example.com'),
      }),
    ).toEqual([]);
  });

  it('G-172 no build takes a secret key', () => {
    for (const env of [{}, { VITE_ENVIRONMENT: 'production' }])
      expect(clerkConfigErrors({ ...env, VITE_CLERK_PUBLISHABLE_KEY: 'sk_live_abc' })).toEqual([
        expect.stringContaining('secret key'),
      ]);
  });

  it('G-432 the checked-in policy names no undecided production host', () => {
    expect(JSON.stringify(base())).not.toContain('clerk.ongem.com');
  });

  it('G-432 a production build allows its own instance only, never a development one', () => {
    const live = 'clerk.founder.example.com';
    const d = directives(
      clerkHeaders(base(), { VITE_ENVIRONMENT: 'production', VITE_CLERK_PUBLISHABLE_KEY: key('live', live) }),
    );
    for (const name of ['script-src', 'connect-src']) {
      expect(d[name]).toContain(`https://${live}`);
      expect((d[name] ?? []).some((s) => s.includes('accounts.dev'))).toBe(false);
    }
    // Everything else in the policy is unchanged.
    expect(d['connect-src']).toContain('https://*.protect.clerk.com:*');
    expect(d['frame-ancestors']).toEqual(["'none'"]);
  });

  it('G-432 a development build keeps the dev instance and adds its own key host', () => {
    const d = directives(
      clerkHeaders(base(), { VITE_CLERK_PUBLISHABLE_KEY: key('test', 'other.clerk.accounts.dev') }),
    );
    expect(d['script-src']).toEqual(
      expect.arrayContaining([`https://${DEV}`, 'https://other.clerk.accounts.dev']),
    );
    expect(directives(clerkHeaders(base(), {}))).toEqual(directives(base()));
  });
});
