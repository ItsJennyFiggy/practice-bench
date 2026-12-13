export type ThemeMode = 'dark' | 'light';
export interface AttrTarget { setAttribute(name: string, value: string): void; style?: { colorScheme: string }; }
export function resolveTheme(stored: string | null | undefined): ThemeMode { return stored === 'light' ? 'light' : 'dark'; }
export function applyTheme(root: AttrTarget, mode: ThemeMode, meta?: AttrTarget | null): void {
  root.setAttribute('data-theme', mode);
  if (root.style) root.style.colorScheme = mode;
  meta?.setAttribute('content', mode === 'light' ? 'light dark' : 'dark light');
}
