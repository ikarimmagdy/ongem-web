// content-check: data (feature keys and paths; no text a customer reads)
import { useSyncExternalStore } from 'react';
import type { PlanRefusal } from '../api/errors';
import { featureOfPath, NAV_FEATURES } from '../lib/features';
import type { Subscription } from './api';

/**
 * OG-106: the company's subscription as the shell read it (`GET /v1/subscription`, once per company), and the upgrade
 * prompt waiting to be shown. No subscription means the brand sells no plans, or the answer is not in yet: then there
 * is no plan page, no menu entry and nothing is gated.
 */
export interface PlanState {
  subscription: Subscription | null;
  /** The shell has its answer (a subscription, or none because plans are not offered or could not be read). */
  known: boolean;
  prompt: PlanRefusal | null;
  /** Set while a prompt is open, so two refusals of one action show one dialog. */
  promptOpen: boolean;
}

let current: PlanState = { subscription: null, known: false, prompt: null, promptOpen: false };
const listeners = new Set<() => void>();

function set(next: Partial<PlanState>) {
  current = { ...current, ...next };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const read = () => current;

export const usePlan = (): PlanState => useSyncExternalStore(subscribe, read, read);

export const subscriptionNow = (): Subscription | null => current.subscription;

export function setSubscription(subscription: Subscription | null) {
  if (subscription !== current.subscription || !current.known) set({ subscription, known: true });
}

/** Opens the upgrade prompt for [refusal]; an unreadable refusal still opens it, with the general wording. */
export function raiseUpgrade(refusal: PlanRefusal | null) {
  set({ prompt: refusal, promptOpen: true });
}

export function dismissUpgrade() {
  if (current.promptOpen) set({ prompt: null, promptOpen: false });
}

export function resetPlan() {
  current = { subscription: null, known: false, prompt: null, promptOpen: false };
  listeners.forEach((l) => l());
}

export const PLAN_PATH = '/settings/plan';

/** Whether the plan page and its menu entry exist: the brand sells plans and the company's subscription was read. */
export const planOffered = (state: PlanState = current): boolean => state.subscription !== null;

/** Whether the company's plan and add-ons leave [feature] out; false when plans are not offered or do not list it. */
export function notInPlan(
  feature: string,
  subscription: Subscription | null = current.subscription,
): boolean {
  return subscription?.features.some((f) => f.key === feature && f.included === false) ?? false;
}

/**
 * Walkthrough 12 Dec 2026, D9: whether a read of [feature] may be made. Not before the shell knows the plan, and never
 * when the plan leaves the feature out, so a screen does not ask what the API refuses with 403 on every visit.
 */
export function planAllows(feature: string, state: PlanState = current): boolean {
  return state.known && !notInPlan(feature, state.subscription);
}

const MOVEMENTS_PATH = /^\/payments\/(international|movements)(\/|$)/;
/** Team shows the members whatever the plan; only sending an invitation is the plan's, and the API refuses that. */
const NEVER_GATED = /^\/(team|support)(\/|$)/;

/**
 * The plan feature that keeps the page at [pathname] closed, or null when the page is open. A page of a feature the
 * plan does not include stays in the menu and shows the upgrade prompt in place of its content.
 */
export function planGate(
  pathname: string,
  subscription: Subscription | null = current.subscription,
): string | null {
  if (!subscription || NEVER_GATED.test(pathname)) return null;
  if (MOVEMENTS_PATH.test(pathname))
    return notInPlan('international_payments', subscription) && notInPlan('currency_accounts', subscription)
      ? 'international_payments'
      : null;
  const feature = featureOfPath(pathname);
  return feature && notInPlan(feature, subscription) ? feature : null;
}

/** Whether a side bar or More entry is marked as needing a higher plan. */
export function navNeedsUpgrade(
  id: string,
  subscription: Subscription | null = current.subscription,
): boolean {
  const feature = NAV_FEATURES[id];
  return !!feature && planGate(`/${id.replace(/_/g, '-')}`, subscription) === feature;
}
