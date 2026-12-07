// G-172, G-432: the founder web's Clerk key and the Clerk host in its content security policy, per environment.
//
// The key is the founder instance's publishable key (VITE_CLERK_PUBLISHABLE_KEY); blank runs the demo only. A production
// build (VITE_ENVIRONMENT=production) stops unless the key is set, is a live key (pk_live_) and names a production
// Frontend API. No build takes a secret key. The build writes <outDir>/security-headers.json: security-headers.json with
// this build's Frontend API added to script-src and connect-src, and in production every Clerk development host removed,
// so the production CSP allows exactly the production instance and nothing hard coded.

/** Host suffixes of Clerk development instances. */
const DEVELOPMENT_HOSTS = ['.accounts.dev', '.lcl.dev', '.lclclerk.com'];

const isDevelopmentHost = (host) => DEVELOPMENT_HOSTS.some((s) => host.toLowerCase().endsWith(s));

export const isProduction = (env) => (env.VITE_ENVIRONMENT ?? '').trim().toLowerCase() === 'production';

/** The Frontend API host a publishable key names (`pk_<env>_<base64 of host$>`), or null when it is not one. */
export function clerkHost(key) {
  const encoded = (key ?? '').trim().replace(/^pk_(test|live)_/, '');
  if (!encoded || encoded === key) return null;
  let host;
  try {
    host = atob(encoded).replace(/\$$/, '');
  } catch {
    return null;
  }
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ? host.toLowerCase() : null;
}

/** The problems with [env]'s Clerk key; empty when the build may go on. */
export function clerkConfigErrors(env) {
  const key = (env.VITE_CLERK_PUBLISHABLE_KEY ?? '').trim();
  if (/^sk_/.test(key))
    return ['VITE_CLERK_PUBLISHABLE_KEY is a secret key; a build takes the publishable key only'];
  if (!isProduction(env)) return [];
  if (!key) return ['VITE_CLERK_PUBLISHABLE_KEY is not set (the founder production instance key)'];
  if (!key.startsWith('pk_live_'))
    return [
      'VITE_CLERK_PUBLISHABLE_KEY is not a production key (pk_live_), a production build refuses a test key',
    ];
  const host = clerkHost(key);
  if (!host) return ['VITE_CLERK_PUBLISHABLE_KEY is not a Clerk publishable key'];
  if (isDevelopmentHost(host))
    return [`VITE_CLERK_PUBLISHABLE_KEY names a Clerk development instance: ${host}`];
  return [];
}

/** [base] (security-headers.json) with this build's Clerk Frontend API, and no development instance in production. */
export function clerkHeaders(base, env) {
  const host = clerkHost(env.VITE_CLERK_PUBLISHABLE_KEY);
  const production = isProduction(env);
  const headers = structuredClone(base);
  const csp = headers.SecurityHeadersConfig.ContentSecurityPolicy;
  csp.ContentSecurityPolicy = csp.ContentSecurityPolicy.split(';')
    .map((d) => d.trim())
    .map((d) => {
      const [name, ...sources] = d.split(/\s+/);
      if (name !== 'script-src' && name !== 'connect-src') return d;
      const kept = production
        ? sources.filter(
            (s) => !/^https:\/\//.test(s) || !isDevelopmentHost(new URL(s.replace(/:\*$/, '')).hostname),
          )
        : sources;
      const add = host && !kept.includes(`https://${host}`) ? [`https://${host}`] : [];
      return [name, ...kept, ...add].join(' ');
    })
    .join('; ');
  return headers;
}
