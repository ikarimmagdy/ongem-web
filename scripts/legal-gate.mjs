// UX-A-01 (G-162): a production public site cannot ship without its legal texts. The four legal pages must be
// published in the `legal` channel in English and Arabic, and they and the footer disclosures must carry the approval the
// content API marks on them (`meta.approved` on each `legal.<page>.title|body` and each `web.disclosures.<n>` entry;
// ongem-core sends false until the legal and bank approval marks it). VITE_LEGAL_GATE is `strict` (the build stops) or
// `warn` (it reports); the default is strict for a production build and warn for any other build.

export const LEGAL_PAGES = ['terms', 'privacy', 'cookies', 'disclosures'];
const LOCALES = ['en', 'ar'];

const approved = (meta) => meta?.approved === true || meta?.approved === 'true';

/** The footer disclosure lines (`web.disclosures.1`, `.2`, ...), not the draft note that stands in for them. */
export const disclosureKeys = (keys) =>
  keys.filter((k) => k.startsWith('web.disclosures.') && k !== 'web.disclosures.note');

/** What a production public site would be missing, from a content snapshot; empty when nothing is. */
export function legalGaps(snapshot) {
  const gaps = [];
  for (const l of LOCALES) {
    const legal = snapshot.locales?.[l]?.legal?.entries ?? {};
    const legalMeta = snapshot.locales?.[l]?.legal?.meta ?? {};
    for (const slug of LEGAL_PAGES)
      for (const part of ['title', 'body']) {
        const key = `legal.${slug}.${part}`;
        if (!String(legal[key] ?? '').trim()) gaps.push(`${key} is not published in ${l}`);
        else if (!approved(legalMeta[key])) gaps.push(`${key} has no approval in ${l}`);
      }
    const web = snapshot.locales?.[l]?.web_public ?? {};
    const lines = disclosureKeys(Object.keys(web.entries ?? {}));
    if (!lines.length || lines.some((k) => !approved(web.meta?.[k])))
      gaps.push(`web.disclosures has no approval in ${l}`);
  }
  return gaps;
}

/** `strict` or `warn` from VITE_LEGAL_GATE, else by environment. */
export function legalGateMode(env) {
  const set = (env.VITE_LEGAL_GATE ?? '').trim().toLowerCase();
  if (set === 'strict' || set === 'warn') return set;
  return (env.VITE_ENVIRONMENT ?? '').trim().toLowerCase() === 'production' ? 'strict' : 'warn';
}
