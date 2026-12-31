import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const base = '/genrank-three-quotes/';
const port = process.env.QUOTE3_V2_SMOKE_PORT ?? '4331';
const url = `http://127.0.0.1:${port}${base}`;
const captureDir = resolve(project, 'docs/design');
const shouldCapture = process.argv.includes('--capture');

const faults = [];
let server;
let browser;

function monitor(page, expectedConsoleError = () => false) {
  page.on('console', (message) => {
    if (message.type() === 'error' && !expectedConsoleError(message)) faults.push(message.text());
  });
  page.on('pageerror', (error) => faults.push(error.message));
  return page;
}

async function ready(page, target = url) {
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
    page.goto(target),
  ]);
  await page.evaluate(() => document.fonts.ready);
}

async function startServer() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  server = spawn(npm, ['exec', '--', 'astro', 'preview', '--host', '127.0.0.1', '--port', port], {
    cwd: project,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
  });
  await new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error('astro preview timeout')), 20000);
    server.stdout.on('data', (chunk) => {
      if (String(chunk).includes(port)) {
        clearTimeout(timer);
        resolveReady();
      }
    });
    server.on('exit', (code) => {
      clearTimeout(timer);
      rejectReady(new Error(`astro preview exited early: ${code}`));
    });
  });
}

async function checkStaticHtmlAndBannedWords() {
  const { defaultSlug } = JSON.parse(await readFile(join(project, 'data/conditions.json'), 'utf8'));
  const pages = [
    { path: 'dist/index.html', expectInsight: true, expectDefault: true },
    { path: 'dist/move/logistics-moving-transactional-small-moving/index.html', expectInsight: true, expectPct: '83.6%' },
    { path: 'dist/area/gangneung/index.html', expectInsight: true, expectRegion: '강릉시' },
    { path: 'dist/method/index.html', expectInsight: false },
  ];
  const bannedPatterns = [
    { label: '순위', re: /순위/g },
    { label: '최고', re: /최고/g },
    { label: '추천', re: /추천/g },
    { label: 'rank(non-GenRank)', re: /(?<!gen)rank/gi },
  ];
  for (const item of pages) {
    const html = await readFile(resolve(project, item.path), 'utf8');
    // Strip style/script tags to check rendered text + attributes
    const textOnly = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
    assert.ok(textOnly.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').includes('출처: GenRank.com'), `${item.path} missing GenRank attribution`);
    assert.ok(textOnly.includes('genrank.com/'), `${item.path} missing GenRank source link`);
    if (item.expectInsight) {
      const insight = textOnly.match(/<p\b[^>]*\bid="evidence-condition-line"[^>]*>([^<]+)<\/p>/i);
      assert.match(insight?.[1] ?? '', /AI 언급/, `${item.path} missing static insight sentence`);
    }
    if (item.expectDefault) {
      const sheets = textOnly.match(/<article\b[^>]*\bclass="[^"]*\bquote-sheet\b[^"]*"/g) ?? [];
      assert.equal(sheets.length, 3, 'Homepage must render three sheets in the HTML');
      const checked = [...textOnly.matchAll(/<input\b[^>]*>/g)]
        .map(([tag]) => tag)
        .filter((tag) => tag.includes('name="condition"') && /\schecked(?:[\s=>])/.test(tag));
      assert.equal(checked.length, 1, 'Homepage must preselect one condition in the HTML');
      assert.ok(checked[0].includes(`value="${defaultSlug}"`), 'Wrong preselected condition in the homepage HTML');
    }
    if (item.expectPct) {
      assert.ok(textOnly.includes(item.expectPct), `${item.path} missing ${item.expectPct}`);
    }
    if (item.expectRegion) {
      assert.ok(textOnly.includes('id="evidence-region-line"'), `${item.path} missing static region line`);
      assert.ok(textOnly.includes(item.expectRegion), `${item.path} missing ${item.expectRegion}`);
      assert.ok(!textOnly.includes('부산광역시 질문 언급'), `${item.path} leaked another region`);
    }
    // Check visible text for banned words (strip tags & URLs)
    const visible = textOnly
      .replace(/https?:\/\/[^\s"'<>]+/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
    for (const { label, re } of bannedPatterns) {
      const matches = visible.match(re);
      assert.equal(matches, null, `${item.path} contains banned word "${label}": ${matches}`);
    }
  }
  console.log('Static HTML & banned-word scan passed (4 pages)');
}

async function checkLayoutMetrics(page, label) {
  const metrics = await page.evaluate(() => {
    const scrollWidth = document.scrollingElement.scrollWidth;
    const viewport = document.documentElement.clientWidth;
    const smallTexts = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.textContent || !node.textContent.trim()) continue;
      const el = node.parentElement;
      if (!el) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || el.closest('[hidden], .visually-hidden')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const fs = parseFloat(style.fontSize);
      if (fs < 12) smallTexts.push({ text: node.textContent.trim().slice(0, 30), fontSize: fs });
    }
    const shortButtons = [];
    for (const btn of document.querySelectorAll('button, .button')) {
      const style = getComputedStyle(btn);
      if (style.display === 'none' || style.visibility === 'hidden' || btn.closest('[hidden]')) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.height < 43.5) shortButtons.push({ id: btn.id || btn.textContent.trim().slice(0, 20), height: Math.round(rect.height * 10) / 10 });
    }
    return { scrollWidth, viewport, smallTexts, shortButtons };
  });
  assert.ok(metrics.scrollWidth <= metrics.viewport, `${label}: horizontal overflow ${metrics.scrollWidth} > ${metrics.viewport}`);
  assert.equal(metrics.smallTexts.length, 0, `${label}: text < 12px found: ${JSON.stringify(metrics.smallTexts.slice(0, 5))}`);
  assert.equal(metrics.shortButtons.length, 0, `${label}: buttons < 44px found: ${JSON.stringify(metrics.shortButtons.slice(0, 5))}`);
}

async function runViewport(width, height, label, capture) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = monitor(await context.newPage());
  await ready(page);

  // 1. Default state: strip visible, both panels hidden, no region line in DOM
  await checkLayoutMetrics(page, `${label} default`);
  assert.equal(await page.locator('#raw-compare-panel').isHidden(), true, `${label}: raw panel should be hidden by default`);
  assert.equal(await page.locator('#weekly-diff-panel').isHidden(), true, `${label}: weekly panel should be hidden by default`);
  assert.equal(await page.locator('#evidence-region-line').count(), 0, `${label}: region line must not exist when no region selected`);

  // Check first quote sheet is visible on 390x844 first screen
  if (width === 390) {
    const firstSheetTop = await page.locator('.quote-sheet').first().evaluate((el) => el.getBoundingClientRect().top);
    assert.ok(firstSheetTop < height, `390x844: first quote sheet top (${firstSheetTop}) should be visible in first viewport (${height})`);
  }

  if (capture) {
    await page.screenshot({ path: join(captureDir, `v2-default-${width}.png`) });
  }

  // 2. Focus + Enter on #raw-compare-toggle
  const rawBtn = page.locator('#raw-compare-toggle');
  await rawBtn.focus();
  const focusOutline = await rawBtn.evaluate((el) => getComputedStyle(el).outlineStyle);
  assert.notEqual(focusOutline, 'none', `${label}: focus-visible outline missing on raw toggle`);
  await page.keyboard.press('Enter');
  assert.equal(await rawBtn.getAttribute('aria-expanded'), 'true', `${label}: raw toggle aria-expanded not true`);
  assert.equal(await page.locator('#raw-compare-panel').isVisible(), true, `${label}: raw panel not visible after Enter`);
  const stampText = await page.locator('#raw-compare-stamp').textContent();
  assert.ok(stampText && stampText.includes('중개 앱') && stampText.includes('평균 겹침'), `${label}: stamp text missing: ${stampText}`);
  await checkLayoutMetrics(page, `${label} raw-open`);

  if (capture) {
    await page.screenshot({ path: join(captureDir, `v2-raw-compare-${width}.png`) });
  }

  // Close raw panel
  await page.keyboard.press('Enter');
  assert.equal(await rawBtn.getAttribute('aria-expanded'), 'false', `${label}: raw toggle did not close`);

  // 3. Weekly diff panel (week-1 empty state)
  const weeklyBtn = page.locator('#weekly-diff-toggle');
  await weeklyBtn.focus();
  await page.keyboard.press('Enter');
  assert.equal(await weeklyBtn.getAttribute('aria-expanded'), 'true', `${label}: weekly toggle aria-expanded not true`);
  const weeklyText = await page.locator('#weekly-diff-panel').textContent();
  assert.ok(weeklyText && weeklyText.includes('2026-12-27') && weeklyText.includes('2027-01-05'), `${label}: week-1 empty state missing dates: ${weeklyText}`);
  await checkLayoutMetrics(page, `${label} weekly-open`);

  if (capture) {
    await page.screenshot({ path: join(captureDir, `v2-weekly-diff-${width}.png`) });
  }

  // 4. Condition & region live updates (test on 1440 and 390)
  if (width >= 320) {
    const details = page.locator('#condition-details');
    if (!(await details.evaluate((el) => el.open))) {
      await page.locator('#condition-summary').click();
    }
    // Switch to small-moving (83.6%)
    const currentChecked = page.locator('input[name="condition"]:checked');
    const checkedValues = await currentChecked.evaluateAll((els) => els.map((el) => el.value));
    for (const val of checkedValues) {
      if (val !== 'logistics-moving-transactional-small-moving') {
        await page.locator(`input[name="condition"][value="${val}"]`).uncheck();
      }
    }
    if (!checkedValues.includes('logistics-moving-transactional-small-moving')) {
      await page.locator('input[name="condition"][value="logistics-moving-transactional-small-moving"]').check();
    }
    const condText = await page.locator('#evidence-condition-line').textContent();
    assert.ok(condText && condText.includes('83.6%'), `${label}: expected 83.6% for small-moving, got: ${condText}`);

    // Select gangneung -> only gangneung shown
    await page.locator('#region').selectOption('gangneung');
    const regText = await page.locator('#evidence-region-line').textContent();
    assert.ok(regText && regText.includes('강릉시') && regText.includes('93.5%'), `${label}: expected 강릉시 93.5%, got: ${regText}`);
    assert.ok(!regText.includes('부산'), `${label}: other region leaked into region line`);

    // Switch to busan -> gangneung replaced by busan
    await page.locator('#region').selectOption('busan');
    const busanText = await page.locator('#evidence-region-line').textContent();
    assert.ok(busanText && busanText.includes('부산광역시') && !busanText.includes('강릉시'), `${label}: expected 부산광역시 only, got: ${busanText}`);

    // Clear region -> region line removed from DOM
    await page.locator('#region').selectOption('');
    assert.equal(await page.locator('#evidence-region-line').count(), 0, `${label}: region line not removed after clearing region`);
  }

  // 5. Return banner via localStorage savedWeekStart = '2026-12-20'
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.includes('quote') || k.includes('workspace') || k.includes('three'));
    const raw = key ? JSON.parse(localStorage.getItem(key)) : null;
    if (key && raw) {
      raw.savedWeekStart = '2026-12-20';
      raw.savedCardIds = ['fake-prev-id-1', 'fake-prev-id-2', 'fake-prev-id-3'];
      localStorage.setItem(key, JSON.stringify(raw));
    }
  });
  await ready(page);
  assert.equal(await page.locator('#weekly-return-banner').isVisible(), true, `${label}: return banner did not appear for savedWeekStart=2026-12-20`);
  const bannerText = await page.locator('#weekly-return-message').textContent();
  assert.ok(bannerText && bannerText.includes('2026-12-20'), `${label}: banner text missing previous week: ${bannerText}`);
  await page.locator('#weekly-return-open').click();
  assert.equal(await page.locator('#weekly-diff-panel').isVisible(), true, `${label}: clicking return banner did not open weekly panel`);
  assert.equal(await page.locator('#weekly-diff-toggle').getAttribute('aria-expanded'), 'true', `${label}: weekly toggle aria-expanded not true after banner click`);

  await context.close();
  console.log(`smoke-v2 passed: ${label}`);
}

async function checkRestoredSelectionAndEmptySheets() {
  const page = monitor(await browser.newPage({ viewport: { width: 1440, height: 900 } }));
  try {
    await ready(page);
    const conditions = page.locator('input[name="condition"]');
    const defaultCondition = conditions.and(page.locator(':checked'));
    assert.equal(await defaultCondition.count(), 1);
    const defaultValue = await defaultCondition.getAttribute('value');
    const savedCondition = conditions.and(page.locator(':not(:checked)')).first();
    const savedValue = await savedCondition.getAttribute('value');

    await defaultCondition.uncheck();
    const empty = page.locator('#sheet-empty-state[role="status"]');
    await empty.waitFor({ state: 'visible' });
    assert.equal(await empty.innerText(), '이사 종류를 하나 고르면 문의처 세 곳이 나옵니다.');
    assert.equal(await page.locator('.quote-sheet').count(), 0);
    await savedCondition.check();
    assert.equal(await empty.count(), 0);
    assert.equal(await page.locator('.quote-sheet').count(), 3);

    await ready(page);
    const checked = conditions.and(page.locator(':checked'));
    assert.equal(await checked.count(), 1);
    assert.equal(await checked.getAttribute('value'), savedValue);
    assert.notEqual(savedValue, defaultValue);
    assert.equal(await page.locator('.quote-sheet').count(), 3);
  } finally {
    await page.close();
  }
}

async function checkSnapshotFeedback() {
  const snapshotUrl = new URL('data/snapshot.json', url).href;
  let sentFailure = false;
  const page = monitor(await browser.newPage(), (message) =>
    sentFailure && message.location().url === snapshotUrl && /\b500\b/.test(message.text()));
  const observedSlow = Promise.withResolvers();
  try {
    const delayedSnapshot = async (route) => {
      await Promise.all([delay(1700), observedSlow.promise]);
      await route.continue();
    };
    await page.route(snapshotUrl, delayedSnapshot, { times: 1 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const status = page.locator('#snapshot-status');
    const message = page.locator('#snapshot-message');
    const retry = page.locator('#snapshot-retry');
    await page.locator('#snapshot-status[data-state="slow"]').waitFor({ state: 'visible' });
    assert.match(await message.innerText(), /응답이 평소보다 늦어지고 있습니다.*현재 화면으로 먼저 작업/);
    assert.equal(await retry.isHidden(), true);
    assert.equal(await page.locator('.quote-sheet').count(), 3);
    observedSlow.resolve();
    await status.waitFor({ state: 'hidden' });
    assert.equal(await status.getAttribute('data-state'), null);

    await page.route(snapshotUrl, async (route) => {
      sentFailure = true;
      await route.fulfill({ status: 500 });
    }, { times: 1 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#snapshot-status[data-state="error"]').waitFor({ state: 'visible' });
    assert.match(await message.innerText(), /문의처 기록을 불러오지 못했습니다.*다시 불러 주세요/);
    await retry.waitFor({ state: 'visible' });
    const [response] = await Promise.all([page.waitForResponse(snapshotUrl), retry.click()]);
    assert.equal(response.ok(), true);
    await status.waitFor({ state: 'hidden' });
    assert.equal(await status.getAttribute('data-state'), null);
    assert.equal(await retry.isHidden(), true);
    assert.equal(await page.locator('.quote-sheet').count(), 3);
  } finally {
    observedSlow.resolve();
    await page.close();
  }
}

try {
  await checkStaticHtmlAndBannedWords();
  if (shouldCapture) await mkdir(captureDir, { recursive: true });
  await startServer();
  browser = await chromium.launch({ headless: true });
  await runViewport(1440, 900, '1440x900', shouldCapture);
  await runViewport(390, 844, '390x844', shouldCapture);
  await runViewport(320, 700, '320x700', false);
  await checkRestoredSelectionAndEmptySheets();
  await checkSnapshotFeedback();
  assert.equal(faults.length, 0, `Browser console/page errors: ${faults.join('; ')}`);
  console.log('ALL smoke-v2 checks passed!');
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
