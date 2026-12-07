// `npm run build`: the content snapshot, the client build, then the prerender of the first screen. `-- --outDir <dir>`
// builds into another folder, for example `VITE_REGION=AE npm run build -- --outDir dist-uae` (OG-022 R18).
//
// Content (OG-033): every text is pulled from the target environment's API (GET /v1/public/content/{channel} for
// every public channel, English and Arabic). ONGEM_CONTENT_API overrides the region's default API. If the API cannot
// be reached the build stops; `-- --content-snapshot <file>` (or ONGEM_CONTENT_SNAPSHOT) builds from a snapshot file
// instead, such as one made from the seed by `npm run content:snapshot` for CI and tests.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, loadEnv } from 'vite';
import { DEFAULT_API, fetchSnapshot, LOCALES, PUBLIC_CHANNELS, regionOf } from './content.mjs';
import { siteConfigErrors } from './site-check.mjs';
import { clerkConfigErrors, clerkHeaders } from './clerk-check.mjs';
import { legalGaps, legalGateMode } from './legal-gate.mjs';

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const outDir = arg('--outDir') ?? 'dist';
const region = regionOf();

// PS-014: a production build stops when its public site URLs are missing or point at development hosts.
const buildEnv = { ...loadEnv('production', process.cwd(), 'VITE_'), ...process.env };
// OG-100: the local sign-in exists for the unified local platform only, never in a production build.
if (buildEnv.VITE_LOCAL_IDENTITY === 'true' && buildEnv.VITE_ENVIRONMENT === 'production') {
  console.error('identity: VITE_LOCAL_IDENTITY is for local builds only; a production build refuses it.');
  process.exit(1);
}

// G-172: a production build stops without the founder production instance's live key; no build takes a secret key.
const clerkErrors = clerkConfigErrors(buildEnv);
if (clerkErrors.length) {
  for (const e of clerkErrors) console.error(`clerk: ${e}`);
  process.exit(1);
}

const siteErrors = siteConfigErrors(buildEnv);
if (siteErrors.length) {
  for (const e of siteErrors) console.error(`site: ${e}`);
  console.error(
    'site: a production build needs the public URLs of both regions (VITE_SITE_URL, VITE_OTHER_SITE_URL).',
  );
  process.exit(1);
}

let file = arg('--content-snapshot') ?? process.env.ONGEM_CONTENT_SNAPSHOT;
if (file) {
  file = resolve(file);
  const snap = JSON.parse(readFileSync(file, 'utf8'));
  if (snap.region !== region)
    throw new Error(`content: snapshot ${file} is for region ${snap.region}, this build is ${region}`);
  for (const l of LOCALES)
    for (const c of PUBLIC_CHANNELS)
      if (!snap.locales?.[l]?.[c]) throw new Error(`content: snapshot ${file} has no ${c} in ${l}`);
  console.log(`content: snapshot ${file} (${snap.source})`);
} else {
  const api = process.env.ONGEM_CONTENT_API || DEFAULT_API[region];
  let snap;
  try {
    snap = await fetchSnapshot(api, region);
  } catch (e) {
    console.error(`\ncontent: could not pull the content snapshot from ${api}: ${e.message}`);
    console.error(
      'content: the build stops rather than ship without text. Set ONGEM_CONTENT_API, or build from a',
    );
    console.error(
      'content: snapshot file: npm run content:snapshot && npm run build -- --content-snapshot <file>\n',
    );
    process.exit(1);
  }
  mkdirSync('node_modules/.tmp', { recursive: true });
  file = resolve(`node_modules/.tmp/content-snapshot-${region}.json`);
  writeFileSync(file, JSON.stringify(snap));
  console.log(`content: snapshot pulled from ${api}`);
}
process.env.ONGEM_CONTENT_SNAPSHOT = file;

// UX-A-01: a production build stops while a legal page is unpublished or the footer disclosures are not approved.
{
  const gaps = legalGaps(JSON.parse(readFileSync(file, 'utf8')));
  const mode = legalGateMode(buildEnv);
  for (const g of gaps) console[mode === 'strict' ? 'error' : 'warn'](`legal: ${g}`);
  if (gaps.length && mode === 'strict') {
    console.error(
      'legal: the public site does not ship without its approved legal texts (VITE_LEGAL_GATE=strict).',
    );
    process.exit(1);
  }
  if (!gaps.length) console.log('legal: the legal pages and disclosures are published and approved');
}

// OG-055: Get paid is on in a development build of the US region unless VITE_ACCEPTANCE_ENABLED says otherwise (blank or
// false is off); a production build and an AE build keep it off unless set. The dev deploy runs plain `npm run build`.
const production = buildEnv.VITE_ENVIRONMENT === 'production';
if (buildEnv.VITE_ACCEPTANCE_ENABLED === undefined && !production && region === 'us')
  process.env.VITE_ACCEPTANCE_ENABLED = 'true';
const acceptance = process.env.VITE_ACCEPTANCE_ENABLED === 'true' && region === 'us';
console.log(`acceptance: Get paid ${acceptance ? 'on' : 'off'}`);

await build({ build: { outDir } });
// G-432: this build's headers, with its own Clerk Frontend API (ongem-infra deploys production from this file).
const headers = clerkHeaders(JSON.parse(readFileSync('security-headers.json', 'utf8')), buildEnv);
writeFileSync(`${outDir}/security-headers.json`, `${JSON.stringify(headers, null, 2)}\n`);
console.log(`${outDir}/security-headers.json`);
// With Get paid on, the headers policy that allows the card form's frames and API sits beside the build.
if (acceptance && outDir === 'dist')
  (await import('./acceptance-headers.mjs')).writeAcceptanceHeaders('sandbox', headers);
await import('./prerender.mjs');
