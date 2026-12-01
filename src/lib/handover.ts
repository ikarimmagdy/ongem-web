/**
 * OG-108: the founder handover link, `/start/<ref>`. A formation partner hands a company over and the founder opens
 * the link, signs up or signs in, and continues that company's application. The ref only routes: it signs nobody in
 * and grants nothing, and the API opens the application only for the verified email the partner named.
 */

/** The link's path; the ref is its one segment. */
export const HANDOVER_PATH = /^\/start\/([^/]+)\/?$/;

/** A ref as the API makes it (`hnd_` and 32 hex characters); the demo's sample refs carry words after `hnd_demo`. */
const REF = /^hnd_[A-Za-z0-9_]{4,64}$/;

export const isHandoverRef = (ref: string): boolean => REF.test(ref);

export const handoverPath = (ref: string): string => `/start/${encodeURIComponent(ref)}`;

/** The ref of a handover path; null for any other path and for a segment that is not a ref. */
export function handoverRefOf(pathname: string): string | null {
  const segment = HANDOVER_PATH.exec(pathname)?.[1];
  if (!segment) return null;
  try {
    const ref = decodeURIComponent(segment);
    return isHandoverRef(ref) ? ref : null;
  } catch {
    return null;
  }
}

/**
 * The ref waits here while the founder signs up or signs in, and is picked up once they are signed in. sessionStorage
 * is acceptable for it: the ref is a routing value, not a secret and not a credential, it lasts for this tab only and
 * it is removed as soon as the application opens or the link turns out to be unusable. Nothing else is stored: no
 * token, no email address and nothing about the company.
 */
const KEY = 'ongem.handover';

export function keepHandover(ref: string): void {
  if (!isHandoverRef(ref)) return;
  try {
    sessionStorage.setItem(KEY, ref);
  } catch {
    /* storage blocked: the founder opens the link again after signing in */
  }
}

export function pendingHandover(): string | null {
  try {
    const ref = sessionStorage.getItem(KEY);
    return ref && isHandoverRef(ref) ? ref : null;
  } catch {
    return null;
  }
}

export function clearHandover(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked: nothing was kept */
  }
}
