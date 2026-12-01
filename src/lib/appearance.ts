import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  themesOfBrand,
  useTheme,
  validateTheme,
  type Brand as DsBrand,
  type Theme,
} from '@ongem/design-system';
import { useBrandConfig, type Brand } from './brand';

/** FA-030: a founder picks Light, Dark or System; white-label themes are not offered. */
export type Appearance = 'light' | 'dark' | 'system';

const KEY = 'ongem.appearance';
const EVENT = 'ongem-appearance';
const DARK_QUERY = '(prefers-color-scheme: dark)'; // content-check: ignore (media query)
/** The default brand's themes; a white-label brand names its own (`brandThemes`). */
export const LIGHT_THEME = 'ongem';
export const DARK_THEME = 'ongem-dark';
/** The theme choice in localStorage (`<prefix>.theme.selected`), the key the founder web has always used. */
export const THEME_STORAGE_PREFIX = 'ongem-admin';

/** A theme the brand serves in full (`theme.tokens`), when it is a valid ongem-theme/v1 theme. */
function servedTheme(tokens: unknown): Theme | null {
  if (!tokens) return null;
  const r = validateTheme(tokens);
  return r.ok ? r.theme : null;
}

/**
 * OG-082: the brand's themes, light first, for the theme provider: served in full (`theme.tokens`) or named from the
 * bundled ones (`theme.light`, `theme.dark`), each carrying the brand's name and logo.
 */
export function brandThemes(brand: Brand): Theme[] {
  const tokens = {
    light: servedTheme(brand.theme.tokens?.light),
    dark: servedTheme(brand.theme.tokens?.dark),
  };
  const logo = brand.logo ?? { wordmark: null, mark: null, favicon: null };
  return themesOfBrand({ ...brand, logo, theme: { ...brand.theme, tokens } } as unknown as DsBrand);
}

/** The active brand's light theme id and its dark one (null when the brand has none). */
export function useBrandThemeIds(): { lightId: string; darkId: string | null } {
  const brand = useBrandConfig();
  return useMemo(() => {
    const themes = brandThemes(brand);
    return { lightId: themes[0]?.id ?? LIGHT_THEME, darkId: themes[1]?.id ?? null };
  }, [brand]);
}

function stored(): Appearance | null {
  try {
    return localStorage.getItem(KEY) === 'system' ? 'system' : null;
  } catch {
    return null;
  }
}

function store(a: Appearance) {
  try {
    if (a === 'system') localStorage.setItem(KEY, 'system');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the choice lasts for this page */
  }
  window.dispatchEvent(new Event(EVENT));
}

const systemDark = () => typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;

/**
 * The founder's appearance and a setter. Light and Dark are the brand's themes (the theme provider keeps them); System
 * follows the device and changes with it. Call it once in the shell so System applies on every screen.
 */
export function useAppearance(): [Appearance, (a: Appearance) => void] {
  const { theme, setTheme } = useTheme();
  const { lightId, darkId } = useBrandThemeIds();
  const dark = darkId ?? lightId;
  const [system, setSystem] = useState(() => stored() === 'system');
  useEffect(() => {
    const on = () => setSystem(stored() === 'system');
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!system) return;
    const apply = () => setTheme(systemDark() ? dark : lightId);
    apply();
    const m = typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
    m?.addEventListener?.('change', apply);
    return () => m?.removeEventListener?.('change', apply);
  }, [system, setTheme, dark, lightId]);
  const set = useCallback(
    (a: Appearance) => {
      store(a);
      setSystem(a === 'system');
      if (a !== 'system') setTheme(a === 'dark' ? dark : lightId);
    },
    [setTheme, dark, lightId],
  );
  return [system ? 'system' : theme.mode === 'dark' ? 'dark' : 'light', set];
}
