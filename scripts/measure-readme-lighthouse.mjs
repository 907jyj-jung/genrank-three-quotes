import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const url = process.env.MEASURE_URL ?? 'http://127.0.0.1:4321/genrank-three-quotes/';
const chrome = process.env.CHROME_PATH?.trim() || process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const runCount = Number(process.argv[3] ?? '3');
const lighthouseVersion = '13.9.1';
if (!Number.isSafeInteger(runCount) || runCount < 1) throw new Error('Provide a positive run count');

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const tempRoot = fileURLToPath(new URL('../node_modules/.cache/readme-lighthouse', import.meta.url));
const npmCacheRel = 'node_modules/.cache/readme-lighthouse-npm';
await mkdir(tempRoot, { recursive: true });
await mkdir(fileURLToPath(new URL(`../${npmCacheRel}`, import.meta.url)), { recursive: true });

const categories = ['performance', 'accessibility', 'best-practices', 'seo'];
const metricIds = [
  'first-contentful-paint',
  'largest-contentful-paint',
  'total-blocking-time',
  'cumulative-layout-shift',
  'speed-index',
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const runs = [];
let chromeVersion = null;
for (let index = 1; index <= runCount; index++) {
  const relReportPath = `node_modules/.cache/readme-lighthouse/run-${index}.json`;
  const reportPath = `${tempRoot}/run-${index}.json`;
  await rm(reportPath, { force: true }).catch(() => undefined);
  const isWin = process.platform === 'win32';
  const args = [
    '--yes',
    '--cache', npmCacheRel,
    `lighthouse@${lighthouseVersion}`,
    url,
    '--form-factor=mobile',
    '--screenEmulation.mobile=true',
    '--only-categories=performance,accessibility,best-practices,seo',
    '--output=json',
    `--output-path=${relReportPath}`,
    '--quiet',
    isWin ? '--chrome-flags="--headless=new --no-first-run --disable-gpu"' : '--chrome-flags=--headless=new --no-first-run --disable-gpu',
  ];
  const result = spawnSync(isWin ? 'npx.cmd' : 'npx', args, {
    cwd: repoRoot,
    env: { ...process.env, CHROME_PATH: chrome },
    encoding: 'utf8',
    shell: isWin,
    timeout: 180000,
  });
  let report;
  try {
    report = JSON.parse(await readFile(reportPath, 'utf8'));
  } catch (err) {
    throw new Error(`Lighthouse run ${index} failed (status=${result.status}): ${result.stderr || result.stdout || err.message}`);
  }
  if (report.runtimeError) {
    throw new Error(`Lighthouse runtimeError on run ${index}: ${report.runtimeError.code} ${report.runtimeError.message}`);
  }
  chromeVersion = chromeVersion ?? report.environment?.networkUserAgent ?? null;
  const scores = Object.fromEntries(categories.map(category => {
    const score = report.categories[category]?.score;
    if (typeof score !== 'number') throw new Error(`Missing Lighthouse score: ${category}`);
    return [category, Math.round(score * 100)];
  }));
  const metrics = Object.fromEntries(metricIds.map(id => {
    const audit = report.audits?.[id];
    return [id, { numericValue: audit?.numericValue ?? null, displayValue: audit?.displayValue ?? null }];
  }));
  const failedAudits = Object.values(report.audits ?? {})
    .filter(a => a.score !== null && a.score < 1 && ['accessibility', 'best-practices', 'seo'].some(cat =>
      report.categories[cat]?.auditRefs?.some(ref => ref.id === a.id && ref.weight > 0),
    ))
    .map(a => ({ id: a.id, title: a.title, score: a.score }));
  runs.push({
    run: index,
    lighthouse: report.lighthouseVersion,
    fetchTime: report.fetchTime,
    finalDisplayedUrl: report.finalDisplayedUrl,
    scores,
    metrics,
    nonPerfectNonPerfAudits: failedAudits,
  });
  console.log(`Run ${index}/${runCount}`, scores);
}

const medianScores = Object.fromEntries(
  categories.map(cat => [cat, median(runs.map(r => r.scores[cat]))]),
);
const scoreRanges = Object.fromEntries(
  categories.map(cat => {
    const vals = runs.map(r => r.scores[cat]);
    return [cat, [Math.min(...vals), Math.max(...vals)]];
  }),
);

const output = {
  dateKst: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
  revision: execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim(),
  target: url,
  chromePath: chrome,
  chromeUserAgent: chromeVersion,
  formFactor: 'mobile',
  mode: 'navigation',
  runCount,
  medianScores,
  scoreRanges,
  runs,
};
await writeFile(new URL('../docs/readme-lighthouse-mobile.json', import.meta.url), `${JSON.stringify(output, null, 2)}\n`);
