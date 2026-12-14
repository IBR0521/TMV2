import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * design/KIT.md says the token values come from design/tokens.json. The kit
 * declares them in src/ui/theme.css, so this is what keeps that statement true:
 * if either file is edited without the other, this fails.
 */
const root = process.cwd();

function themeTokens(prefix: string): Record<string, string> {
  const css = readFileSync(join(root, 'src/ui/theme.css'), 'utf8');
  const block = css.split('@theme {')[1]!.split('\n}')[0]!;
  const out: Record<string, string> = {};
  const pattern = new RegExp(`--${prefix}-([a-z0-9-]+):\\s*([^;]+);`, 'g');
  for (const match of block.matchAll(pattern)) {
    const [, name, value] = match;
    if (name === '*' || value!.trim() === 'initial') continue;
    out[name!] = value!.trim();
  }
  return out;
}

function lightTokens(): Record<string, string> {
  const css = readFileSync(join(root, 'src/ui/theme.css'), 'utf8');
  const block = css.split(':root[data-theme="light"] {')[1]!.split('}')[0]!;
  const out: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) out[match[1]!] = match[2]!.trim();
  return out;
}

/** WCAG relative luminance and contrast ratio, for #rrggbb colours. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const file = JSON.parse(readFileSync(join(root, 'design/tokens.json'), 'utf8')) as {
  color: Record<string, string>;
  'color-light': Record<string, string>;
  radius: Record<string, string>;
  font: Record<string, string>;
};

describe('design/tokens.json', () => {
  it('lists exactly the colours theme.css declares', () => {
    expect(file.color).toEqual(themeTokens('color'));
  });

  it('lists exactly the radii theme.css declares', () => {
    expect(file.radius).toEqual(themeTokens('radius'));
  });

  it('lists exactly the font stacks theme.css declares', () => {
    expect(file.font).toEqual(themeTokens('font'));
  });

  it('still carries the approved blue and the one warning orange', () => {
    expect(file.color.primary).toBe('#1767d2');
    expect(file.color.warning).toBe('#e5a13a');
  });

  it('keeps the app screens on the public site dark', () => {
    const css = readFileSync(join(root, 'src/ui/site/site.css'), 'utf8');
    const block = css.split('.app-frame {')[1]!.split('}')[0]!;
    const frame: Record<string, string> = {};
    for (const match of block.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)) frame[match[1]!] = match[2]!.trim();
    expect(frame).toEqual(file.color);
  });

  it('lists exactly the light colours theme.css declares', () => {
    expect(file['color-light']).toEqual(lightTokens());
  });

  it('gives light every colour dark has, and nothing else', () => {
    expect(Object.keys(file['color-light']).sort()).toEqual(Object.keys(file.color).sort());
  });

  it('keeps every light text colour readable on every light background', () => {
    const light = file['color-light'];
    const texts = ['text', 'text-secondary', 'text-muted', 'link', 'warning', 'primary'];
    const backgrounds = ['bg', 'surface', 'surface-raised', 'selected', 'load-fill', 'warning-fill', 'neutral-fill'];
    for (const text of texts) {
      for (const background of backgrounds) {
        expect(contrast(light[text]!, light[background]!), `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(light['on-primary']!, light.primary!)).toBeGreaterThanOrEqual(4.5);
  });
});
