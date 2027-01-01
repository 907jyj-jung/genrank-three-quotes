import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const deployedBase = new URL(process.env.DEPLOYED_BASE ?? 'https://injaej.github.io/genrank-three-quotes/');
const targets = [
  { path: '/', localFile: 'dist/index.html' },
  { path: '/area/suncheon/', localFile: 'dist/area/suncheon/index.html' },
  { path: '/method/', localFile: 'dist/method/index.html' },
];

function formatKstIso(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return {
    dateKst: `${parts.year}-${parts.month}-${parts.day}`,
    measuredAtKst: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}+09:00`,
  };
}

function gitRev(ref) {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', ref], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim();
  } catch {
    return null;
  }
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

const now = new Date();
const { dateKst, measuredAtKst } = formatKstIso(now);
const pages = [];

for (const target of targets) {
  const relPath = target.path.replace(/^\//, '');
  const deployedUrl = new URL(relPath, deployedBase).href;
  const response = await fetch(deployedUrl, {
    headers: { 'cache-control': 'no-cache' },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch ${deployedUrl}: HTTP ${response.status}`);
  }
  const deployedBuffer = Buffer.from(await response.arrayBuffer());
  const localBuffer = await readFile(join(repoRoot, target.localFile));
  const deployedSha256 = sha256(deployedBuffer);
  const localSha256 = sha256(localBuffer);
  const byteEqual = deployedBuffer.equals(localBuffer);
  pages.push({
    path: target.path,
    deployedUrl,
    localFile: target.localFile,
    httpStatus: response.status,
    deployedBytes: deployedBuffer.length,
    localBytes: localBuffer.length,
    deployedSha256,
    localSha256,
    byteEqual,
  });
}

const report = {
  dateKst,
  measuredAtKst,
  revision: gitRev('HEAD'),
  baseMainRevision: gitRev('main'),
  deployedBase: deployedBase.href,
  localDistDir: 'dist',
  comparisonMethod: 'HTTP GET deployed HTML vs local dist HTML byte-for-byte (Buffer.equals and SHA-256)',
  allIdentical: pages.every((page) => page.byteEqual),
  pages,
};

const outPath = new URL('../docs/readme-deployed-html-check.json', import.meta.url);
await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ allIdentical: report.allIdentical, pages: pages.map(({ path, deployedBytes, localBytes, byteEqual }) => ({ path, deployedBytes, localBytes, byteEqual })) }, null, 2));
