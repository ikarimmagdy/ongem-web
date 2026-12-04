// UX-A-01 (G-162): a production public site cannot ship without its legal texts. The four legal pages must be
// published in the `legal` channel in English and Arabic, and the footer disclosures must carry the approval the
// content API marks on them (`meta.approved` on `web.disclosures`). VITE_LEGAL_GATE is `strict` (the build stops) or
// `warn` (it reports); the default is strict for a production build and warn for any other build.

export const LEGAL_PAGES = ['terms', 'privacy', 'cookies', 'disclosures'];
const LOCALES = ['en', 'ar'];

const approved = (meta) => meta?.approved === true || meta?.approved === 'true';

/** What a production public site would be missing, from a content snapshot; empty when nothing is. */
export function legalGaps(snapshot) {
  const gaps = [];
  for (const l of LOCALES) {
    const legal = snapshot.locales?.[l]?.legal?.entries ?? {};
    for (const slug of LEGAL_PAGES)
      for (const part of ['title', 'body'])
        if (!String(legal[`legal.${slug}.${part}`] ?? '').trim())
          gaps.push(`legal.${slug}.${part} is not published in ${l}`);
    const meta = snapshot.locales?.[l]?.web_public?.meta?.['web.disclosures'];
    if (!approved(meta)) gaps.push(`web.disclosures has no approval in ${l}`);
  }
  return gaps;
}

/** `strict` or `warn` from VITE_LEGAL_GATE, else by environment. */
export function legalGateMode(env) {
  const set = (env.VITE_LEGAL_GATE ?? '').trim().toLowerCase();
  if (set === 'strict' || set === 'warn') return set;
  return (env.VITE_ENVIRONMENT ?? '').trim().toLowerCase() === 'production' ? 'strict' : 'warn';
}
