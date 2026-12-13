import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyTheme, resolveTheme } from './theme';

describe('theme and DESIGN.md token contract', () => {
  it('defaults to dark studio theme for missing or unknown stored values', () => {
    expect(resolveTheme(null)).toBe('dark');
    expect(resolveTheme(undefined)).toBe('dark');
    expect(resolveTheme('sepia')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
  });

  it('applies data-theme and color-scheme metadata across dark and light switches', () => {
    const attrs = new Map<string, string>();
    const metaAttrs = new Map<string, string>();
    const root = { setAttribute: (k: string, v: string) => attrs.set(k, v), style: { colorScheme: '' } };
    const meta = { setAttribute: (k: string, v: string) => metaAttrs.set(k, v) };
    applyTheme(root, 'light', meta);
    expect(attrs.get('data-theme')).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    expect(metaAttrs.get('content')).toBe('light dark');
    applyTheme(root, 'dark', meta);
    expect(attrs.get('data-theme')).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    expect(metaAttrs.get('content')).toBe('dark light');
  });

  it('defines canonical DESIGN.md tokens without banned backdrop-filter or focus:ring-0', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8');
    const canonicalHexes = [
      '#111214', '#17191C', '#1E2126', '#262A31', '#2A2E37', '#3E4451', '#646D80', '#ECEEF2', '#A0A7B5', '#858D9D',
      '#E59A38', '#38A8D8', '#F5F6F8', '#B088FF', '#3CC98D', '#F25F61', '#464E5E', '#848DA0', '#D8D3C6',
      '#F5F4F0', '#ECEAE4', '#FFFFFF', '#E2DFD7', '#D5D1C8', '#A8A398', '#767268', '#16181C', '#4D525E', '#5E6472',
      '#9C5200', '#006794', '#6938D4', '#11744B', '#BD2628', '#B8B4AA', '#6C717D', '#F4EFE2',
    ];
    for (const hex of canonicalHexes) expect(css).toContain(hex);
    expect(css).toContain('"tnum" 1, "zero" 1');
    expect(css).not.toMatch(/backdrop-filter|focus:ring-0/i);
  });
});
