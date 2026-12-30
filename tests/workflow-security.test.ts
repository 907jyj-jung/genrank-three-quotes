import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const workflowDir = join(root, '.github', 'workflows');
const read = (name: string) => readFileSync(join(workflowDir, name), 'utf8').replaceAll('\r\n', '\n');

function topLevelBlocks(text: string, key: string): string[] {
  const lines = text.split('\n');
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^["']?([^\s"'#:]+)["']?\s*:/);
    if (!match || match[1] !== key) continue;
    const block = [lines[i]];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() === '' || lines[j].trimStart().startsWith('#')) continue;
      if (!/^\s/.test(lines[j])) break;
      block.push(lines[j]);
    }
    blocks.push(block.join('\n'));
  }
  return blocks;
}

function permissionEntries(text: string): string[] {
  return text.split('\n').filter((line) => /^\s*(?:-\s*)?["']?permissions["']?\s*:/.test(line));
}

function findBash(): string {
  if (process.platform !== 'win32') return 'bash';
  const candidates = [
    process.env.GIT_BASH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
  ];
  const found = candidates.find((candidate): candidate is string => !!candidate && existsSync(candidate));
  if (found) return found;
  return 'bash';
}

function collectScript(text: string): string {
  const lines = text.split('\n');
  const id = lines.findIndex((line) => line.trim() === 'id: collect');
  if (id < 0) throw new Error('collect step not found');
  const start = lines.findIndex((line, index) => index > id && line === '        run: |');
  if (start < 0) throw new Error('collect script not found');
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line && !line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

describe('workflow security settings', () => {
  it('grants only the expected minimum permissions', () => {
    const names = readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name)).sort();
    expect(names).toEqual(['ci.yml', 'refresh.yml']);

    const ci = read('ci.yml');
    const refresh = read('refresh.yml');
    expect(topLevelBlocks(ci, 'permissions')).toEqual(['permissions:\n  contents: read']);
    expect(topLevelBlocks(refresh, 'permissions')).toEqual([
      ['permissions:', '  contents: write', '  pages: write', '  id-token: write'].join('\n'),
    ]);
    // Jobs inherit the workflow permissions; no job or step may widen them.
    expect(permissionEntries(ci)).toEqual(['permissions:']);
    expect(permissionEntries(refresh)).toEqual(['permissions:']);
    for (const text of [ci, refresh]) {
      expect(text).not.toMatch(/write-all|read-all/);
    }
  });

  it('uses only the expected trusted triggers', () => {
    expect(topLevelBlocks(read('ci.yml'), 'on')).toEqual([
      ['on:', '  push:', '  pull_request:'].join('\n'),
    ]);
    expect(topLevelBlocks(read('refresh.yml'), 'on')).toEqual([
      [
        'on:',
        '  schedule:',
        "    - cron: '17 1 * * 2'",
        '  workflow_dispatch:',
        '    inputs:',
        '      force:',
        '        description: Collect again for the current measurement week',
        '        type: boolean',
        '        default: false',
        '  push:',
        '    branches: [main]',
        '    paths:',
        "      - 'src/**'",
        "      - 'public/**'",
        "      - 'data/**'",
        "      - 'scripts/**'",
        "      - 'astro.config.mjs'",
        "      - 'tsconfig.json'",
        "      - 'package*.json'",
        "      - '.github/workflows/refresh.yml'",
      ].join('\n'),
    ]);
    for (const name of ['ci.yml', 'refresh.yml']) {
      expect(read(name)).not.toMatch(/pull_request_target|workflow_run/);
    }
  });

  it('blocks collection outside main without calling the collector', () => {
    const dir = mkdtempSync(join(tmpdir(), 'genrank-branch-'));
    try {
      const script = 'npm() { echo "collector called: $*"; return 0; }\n' + collectScript(read('refresh.yml'));
      const env = {
        PATH: process.env.PATH ?? '',
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
      };
      for (const ref of ['refs/heads/feature', 'refs/pull/1/merge', 'refs/tags/v1', '']) {
        const output = join(dir, 'output');
        const result = spawnSync(findBash(), ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
          cwd: dir, encoding: 'utf8',
          env: { ...env, GITHUB_REF: ref, FORCE: 'true', GITHUB_OUTPUT: output },
        });
        expect(result.status, ref + ': ' + result.stdout + result.stderr).toBe(1);
        expect(result.stdout).toContain('Collect only from main');
        expect(result.stdout).not.toContain('collector called');
        expect(existsSync(output)).toBe(false);
      }
      const main = spawnSync(findBash(), ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
        cwd: dir, encoding: 'utf8',
        env: { ...env, GITHUB_REF: 'refs/heads/main', FORCE: 'false', GITHUB_OUTPUT: join(dir, 'main-output') },
      });
      expect(main.status, main.stdout + main.stderr).toBe(0);
      expect(main.stdout).toContain('collector called: run collect -- --push-reservation');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
