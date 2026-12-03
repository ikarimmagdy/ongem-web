// content-check: data
import type { SupportOptions } from './types';

/** The default support policy's lists (ongem-core `support.triage_policy`, OG-114); the live API answers the one in force. */
export const DEFAULT_SUPPORT_OPTIONS: SupportOptions = {
  categories: ['PAYMENT', 'CARD', 'ACCOUNT', 'ONBOARDING', 'DISPUTE', 'OTHER'],
  // OG-115's founder journey ids (workspace hub/content/data/journeys.json); `other` is support's "not known yet".
  journeys: [
    'founder-signup',
    'founder-onboarding',
    'founder-account-opening',
    'founder-funding',
    'founder-payments-out',
    'founder-recipients',
    'founder-cards',
    'founder-statements',
    'founder-subscription',
    'founder-support',
    'founder-assistant',
    'founder-notifications',
    'other',
  ],
};
