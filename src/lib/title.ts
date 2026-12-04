/**
 * The page owns the browser title (UX-A-06, G-192). The design system's branding writes the brand name as the title
 * whenever a theme is applied, which runs after the page has named itself; the page's title is put back whenever
 * anything else writes over it.
 */
let owned: string | null = null;
let watching = false;

export function setPageTitle(title: string) {
  owned = title;
  if (document.title !== title) document.title = title;
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  new MutationObserver(() => {
    if (owned !== null && document.title !== owned) document.title = owned;
  }).observe(document.head, { subtree: true, childList: true, characterData: true });
}
