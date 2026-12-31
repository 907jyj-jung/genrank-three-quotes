import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file: string) => readFileSync(join(root, file), 'utf8');

function sourceFiles(directory: string, extension: string): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path, extension);
    return entry.isFile() && entry.name.endsWith(extension) ? [path] : [];
  });
}

const styles = sourceFiles('src/styles', '.css');
const templates = ['src/components', 'src/layouts', 'src/pages'].flatMap((directory) => sourceFiles(directory, '.astro'));
const approvedColors = new Set(['#D7B48A', '#F3E3C3', '#1F2A36', '#1F4E9A', '#F2C230', '#9B2C22']);
const chartLibraries = /chart|highcharts|plotly|recharts|echarts|(?:^|[/@-])(?:d3|nivo|vega|victory|visx|kpi)(?:$|[/.-])/i;

describe('design discipline', () => {
  it('uses the six approved colors in the stylesheet palette', () => {
    const hexColors = (css: string) => {
      const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[;{])\s*[\w-]+\s*:\s*([^;{}]+)/g);
      return Array.from(declarations).flatMap(([, value]) =>
        (value.match(/#[\da-f]{3,8}(?![\w-])/gi) ?? []).map((color) => color.toUpperCase()));
    };
    expect(new Set(hexColors(read('src/styles/tokens.css')))).toEqual(approvedColors);
    for (const file of styles) {
      expect(hexColors(read(file)).filter((color) => !approvedColors.has(color)), file).toEqual([]);
    }
  });

  it.each([
    ['gradients', /(?:linear|radial|conic)-gradient\s*\(/i],
    ['backdrop filters', /backdrop-filter\s*:/i],
    ['automatic equal-card grids', /repeat\s*\(\s*auto-(?:fit|fill)\b/i],
  ] as const)('avoids %s', (_label, pattern) => {
    for (const file of [...styles, ...templates]) {
      expect(read(file), file).not.toMatch(pattern);
    }
  });

  it('keeps emoji icons out of the templates', () => {
    for (const file of templates) {
      expect(read(file), file).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('uses no chart or KPI libraries in package dependencies', () => {
    const manifest = JSON.parse(read('package.json'));
    const packages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies });
    expect(packages.filter((name) => chartLibraries.test(name))).toEqual([]);
  });
});
