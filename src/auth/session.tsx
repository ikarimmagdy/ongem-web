import { createContext, useContext, type ComponentType, type ReactNode } from 'react';
import type { ReverificationHint } from '../api/reverify';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  /** False when the account has no second factor yet (the API refuses it with mfa_required). */
  twoStep?: boolean;
}

/** The signed-in session as the app sees it; the identity provider sits behind this (Clerk in the build, a fake in tests). */
export interface AuthSession {
  /** False when the build has no identity provider (tests, or no publishable key). */
  available: boolean;
  loaded: boolean;
  signedIn: boolean;
  /** A step the identity provider still needs before the session starts (Clerk: choose-organization, reset-password, setup-mfa). */
  pendingTask?: string;
  /** The provider's form for [pendingTask], shown in place so sign-in never bounces between pages. */
  Task?: ComponentType<{ task: string }>;
  /** Asks the person to verify their second factor again (step-up); false when they cancel. */
  reverify?(hint?: ReverificationHint): Promise<boolean>;
  /**
   * D6 (founder walkthrough 12 Dec 2026): the account has a second factor that this session never verified (the forced
   * setup enrols it without a check). Asks for the code once, shared by every call waiting on it; false when there is
   * nothing to confirm or the person cancels.
   */
  confirmSecondFactor?(): Promise<boolean>;
  user?: AuthUser;
  /** A session token for the API, or null when signed out; `fresh` skips the cache after a 401. */
  getToken(opts?: { fresh?: boolean }): Promise<string | null>;
  signOut(): Promise<void>;
  /** Opens the provider's account page (profile, security, two-step verification). */
  manageAccount?(): void;
  /** Opens the provider's security page to add a second factor. */
  setUpTwoStep?(): void;
  /** The provider's sign-in form. */
  SignIn?: ComponentType;
  /** The provider's sign-up form (OG-032 R5: Get started opens it, not the sign-in form). */
  SignUp?: ComponentType;
}

export const NO_AUTH: AuthSession = {
  available: false,
  loaded: true,
  signedIn: false,
  getToken: () => Promise.resolve(null),
  signOut: () => Promise.resolve(),
};

const AuthContext = createContext<AuthSession>(NO_AUTH);

export function AuthProvider({ value, children }: { value: AuthSession; children: ReactNode }) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthSession(): AuthSession {
  return useContext(AuthContext);
}
