import type { PillTone } from '@ongem/design-system';
import { has, t } from '../i18n';
import data from './catalog.json';

/**
 * The founder status catalog (production readiness, part 2): every status a founder sees, its kind, who it waits on
 * and the founder's next action. The structure is `catalog.json`; every word is a content entry
 * `app.status.<domain>.<state>.label|meaning|next|action` in both seeds. Explanations state only what the code knows:
 * no timelines and no bank behaviour beyond what ongem-core's state machines say. `npm run status:catalog` writes the
 * catalog with its words in English and Arabic for ongem-app.
 */
export type StatusKind = 'waiting' | 'action' | 'done' | 'failed';
export type WaitingOn = 'bank' | 'review' | 'system' | 'you' | 'other_person';

export interface StatusDef {
  kind: StatusKind;
  tone?: PillTone;
  waitingOn?: WaitingOn;
  /** The founder's next action; `to` is the screen it opens (absent: the action is on the page the status is on). */
  action?: { to?: string };
}

export const STATUS_CATALOG = data.statuses as Record<string, Record<string, StatusDef>>;
export type StatusDomain = keyof typeof data.statuses;
export const STATUS_DOMAINS = Object.keys(STATUS_CATALOG) as StatusDomain[];

const KIND_TONE: Record<StatusKind, PillTone> = {
  waiting: 'info',
  action: 'warning',
  done: 'success',
  failed: 'danger',
};

export function statusDef(domain: StatusDomain, state: string): StatusDef | undefined {
  return STATUS_CATALOG[domain]?.[state.toUpperCase()];
}

export const statusTone = (def: StatusDef): PillTone => def.tone ?? KIND_TONE[def.kind];

const base = (domain: string, state: string) => `app.status.${domain}.${state.toLowerCase()}`;

/** The words of one status in the reader's language; `action` only when the status has one. */
export function statusWords(domain: StatusDomain, state: string) {
  const def = statusDef(domain, state);
  if (!def) return undefined;
  const k = base(domain, state);
  return {
    label: t(`${k}.label`),
    meaning: t(`${k}.meaning`),
    next: t(`${k}.next`),
    waitingOn: def.waitingOn ? t(`app.status.waiting_on.${def.waitingOn}`) : undefined,
    action: def.action && has(`${k}.action`) ? t(`${k}.action`) : undefined,
  };
}

/** The label of a status from the catalog, else the word the screen already uses. */
export function statusLabel(domain: StatusDomain, state: string, fallback: string): string {
  return statusDef(domain, state) ? t(`${base(domain, state)}.label`) : fallback;
}
