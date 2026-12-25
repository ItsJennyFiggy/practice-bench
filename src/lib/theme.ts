export const THEME_STORAGE_KEY = 'pb-theme';

export type ThemeMode = 'dark' | 'light';

/** Default theme mode — keep synchronized with `shared/factory-defaults.json`. */
export const DEFAULT_THEME: ThemeMode = 'dark';

export function resolveTheme(stored: string | null | undefined): ThemeMode {
  return stored === 'light' || stored === 'dark' ? stored : DEFAULT_THEME;
}

export function readStoredTheme(
  storage?: Pick<Storage, 'getItem'> | null,
): ThemeMode {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    return resolveTheme(store?.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function persistTheme(
  mode: ThemeMode,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store) {
      return false;
    }
    store.setItem(THEME_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export function applyTheme(
  root: HTMLElement,
  mode: ThemeMode,
  meta?: HTMLMetaElement | null,
): void {
  root.setAttribute('data-theme', mode);
  root.style.colorScheme = mode;
  const metaEl =
    meta === undefined
      ? root.ownerDocument.querySelector<HTMLMetaElement>(
          'meta[name="color-scheme"]',
        )
      : meta;
  metaEl?.setAttribute('content', mode);
}
