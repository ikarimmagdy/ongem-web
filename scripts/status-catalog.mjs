// The founder status catalog with its words (production readiness, part 2): src/status/catalog.json plus the
// app.status.* entries of the US seed (English and Arabic), for ongem-app to align with.
// Usage: node scripts/status-catalog.mjs [out.json] [--region us|ae]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function buildFounderCatalog(root, region = 'us') {
  const catalog = JSON.parse(readFileSync(join(root, 'src/status/catalog.json'), 'utf8'));
  const seed = JSON.parse(readFileSync(join(root, 'content-seed', region, 'web_app.json'), 'utf8'));
  const words = new Map(seed.entries.map((e) => [e.key, { en: e.en, ar: e.ar }]));
  const pair = (k) => words.get(k) ?? null;
  const statuses = [];
  for (const [domain, states] of Object.entries(catalog.statuses)) {
    for (const [state, def] of Object.entries(states)) {
      const base = `app.status.${domain}.${state.toLowerCase()}`;
      statuses.push({
        key: `${domain}.${state}`,
        domain,
        state,
        kind: def.kind,
        tone: def.tone ?? null,
        label: pair(`${base}.label`),
        meaning: pair(`${base}.meaning`),
        waitingOn: def.waitingOn ?? null,
        waitingOnLabel: def.waitingOn ? pair(`app.status.waiting_on.${def.waitingOn}`) : null,
        next: pair(`${base}.next`),
        nextAction: def.action ? { label: pair(`${base}.action`), webRoute: def.action.to ?? null } : null,
        contentKeys: { label: `${base}.label`, meaning: `${base}.meaning`, next: `${base}.next` },
      });
    }
  }
  const ui = {};
  for (const k of [
    'info_button',
    'heading.meaning',
    'heading.waiting_on',
    'heading.next',
    'heading.next_action',
    'next_label',
    'close',
  ])
    ui[k] = pair(`app.status.${k}`);
  return {
    source: 'ongem-web src/status/catalog.json and content-seed/<region>/web_app.json app.status.*',
    region,
    domains: catalog.domains,
    kinds: {
      waiting:
        'waits on the bank, a review or a system: a soft pulse or slow ring, static with reduced motion',
      action:
        'the founder must act: an accent mark, a visible "Next: <action>" and one gentle nudge on first render',
      done: 'static',
      failed: 'static',
    },
    ui,
    statuses,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const out = args.find((a) => !a.startsWith('--')) ?? 'founder-status-catalog.json';
  const region = args.includes('--region') ? args[args.indexOf('--region') + 1] : 'us';
  const root = join(fileURLToPath(import.meta.url), '..', '..');
  writeFileSync(out, JSON.stringify(buildFounderCatalog(root, region), null, 2) + '\n');
  console.log(`status-catalog: ${out}`);
}
