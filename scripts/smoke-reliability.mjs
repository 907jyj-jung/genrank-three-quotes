import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const base = '/genrank-three-quotes/';
const port = process.env.QUOTE3_RELIABILITY_PORT ?? '4330';
const localUrl = `http://127.0.0.1:${port}${base}`;
const url = process.env.QUOTE3_RELIABILITY_URL ?? localUrl;
const screenshotDir = resolve(
  process.argv[2] || process.env.QUOTE3_RELIABILITY_SCREENSHOTS || join(tmpdir(), 'genrank-reliability-screenshots'),
);
const docsDir = resolve(project, 'docs');
assert.ok(
  screenshotDir !== docsDir && !screenshotDir.startsWith(`${docsDir}\\`) && !screenshotDir.startsWith(`${docsDir}/`),
  `Refusing to write screenshots into ${docsDir}`,
);

const snapshot = JSON.parse(await readFile(join(project, 'data/snapshot.json'), 'utf8'));
const weeklyDiff = JSON.parse(await readFile(join(project, 'data/weekly-diff.json'), 'utf8'));
const isHomeUrl = new URL(url).pathname === base;
const refreshDateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full', timeZone: 'UTC' });
const expectedNextRefresh = weeklyDiff.currentWeek === snapshot.weekStart ? weeklyDiff.nextRefreshDate : null;
const faults = [];
let server;
let browser;

function monitor(page, { expectedFailure } = {}) {
  page.on('console', (message) => {
    if (message.type() === 'error' && !expectedFailure?.(message)) faults.push(message.text());
  });
  page.on('pageerror', (error) => faults.push(error.message));
  return page;
}

async function waitSnapshot(page) {
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
    page.goto(url),
  ]);
  await page.evaluate(() => document.fonts.ready);
}

async function checkOverflow(page, label) {
  const result = await page.evaluate(() => ({
    width: document.scrollingElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
    elements: Array.from(document.querySelectorAll('body *')).filter((node) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || node.classList.contains('visually-hidden') || node.id === 'condition-summary') return false;
      return rect.left < -1 || rect.right > document.documentElement.clientWidth + 1;
    }).map((node) => node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${Array.from(node.classList).join('.')}`),
  }));
  assert.ok(result.width <= result.viewport, `${label}: horizontal overflow ${result.width} > ${result.viewport}`);
  assert.deepEqual(result.elements, [], `${label}: overflowing elements ${JSON.stringify(result.elements)}`);
}

async function checkMinFontSize(locator, label) {
  const size = await locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(size >= 12, `${label}: font-size ${size}px < 12px`);
}

async function checkRetryControl(page, locator, label) {
  assert.equal(await locator.isVisible(), true, `${label}: retry button visible`);
  const box = await locator.boundingBox();
  assert.ok(box && box.height >= 44, `${label}: retry button height ${box?.height} < 44px`);
  await checkMinFontSize(locator, `${label} retry button`);
  await locator.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const focus = await locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      isActive: document.activeElement === el,
      focusVisible: el.matches(':focus-visible'),
      outlineWidth: style.outlineWidth,
      outlineStyle: style.outlineStyle,
    };
  });
  assert.equal(focus.isActive, true, `${label}: keyboard Tab reaches retry button`);
  assert.equal(focus.focusVisible, true, `${label}: :focus-visible matches on retry button`);
  assert.equal(focus.outlineWidth, '3px', `${label}: 3px focus outline`);
  assert.notEqual(focus.outlineStyle, 'none', `${label}: visible outline style`);
}

async function capture(page, filename, anchorSelector) {
  if (anchorSelector) {
    await page.locator(anchorSelector).evaluate((node) => node.scrollIntoView({ block: 'center' }));
  } else {
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screenshotDir, filename), animations: 'disabled' });
}

try {
  if (!process.env.QUOTE3_RELIABILITY_URL) {
    server = spawn(
      process.execPath,
      [join(project, 'node_modules/astro/astro.js'), 'preview', '--host', '127.0.0.1', '--port', port],
      { cwd: project, stdio: 'inherit', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
    );
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url).catch(() => null);
      if (response?.ok) break;
      assert.ok(attempt < 50 && server.exitCode === null, 'Astro preview failed to start');
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
    }
  }

  await mkdir(screenshotDir, { recursive: true });
  browser = await chromium.launch({ headless: true });

  const viewports = [
    { width: 1440, height: 1000, isMobile: false, hasTouch: false },
    { width: 390, height: 844, isMobile: true, hasTouch: true },
    { width: 320, height: 700, isMobile: true, hasTouch: true },
  ];
  const snapshotUrl = new URL('data/snapshot.json', url).href;

  for (const vp of viewports) {
    const tag = `${vp.width}x${vp.height}`;

    // 1. Header last-collected, weekly note, resume notice absent, and data load (loading -> error -> retry)
    {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
      });
      let expectedAbort = false;
      const page = monitor(await context.newPage(), {
        expectedFailure: (message) => expectedAbort && message.location().url === snapshotUrl,
      });
      page.setDefaultTimeout(8000);

      let releaseAbort;
      const abortGate = new Promise((resolveGate) => { releaseAbort = resolveGate; });
      await page.route('**/data/snapshot.json', async (route) => {
        await abortGate;
        expectedAbort = true;
        await route.abort('connectionreset');
      }, { times: 1 });

      const nav = page.goto(url);
      await page.getByText('최신 문의처 기록을 불러오고 있습니다.', { exact: true }).waitFor({ state: 'visible' });
      await nav;
      await page.evaluate(() => document.fonts.ready);

      assert.equal(await page.locator('#snapshot-status').getAttribute('role'), 'status', `${tag} snapshot-status role`);
      assert.equal(await page.locator('#snapshot-status').getAttribute('aria-live'), 'polite', `${tag} snapshot-status aria-live`);
      await checkMinFontSize(page.locator('#snapshot-message'), `${tag} snapshot loading`);
      await checkOverflow(page, `${tag} data-loading`);
      await capture(page, `data-loading-${vp.width}.png`, '#snapshot-status');

      // Check header metadata & weekly note while clean (no saved state)
      const headerMeta = page.locator('.header-meta');
      const fetchedTime = page.locator('[data-fetched-at]');
      const weeklyNote = page.locator('.weekly-refresh-note');
      assert.equal(await headerMeta.isVisible(), true, `${tag} header-meta visible`);
      assert.match(await headerMeta.innerText(), /마지막 수집 일시/);
      assert.match(await headerMeta.innerText(), /2026년 12월 31일 06:45/);
      if (isHomeUrl) {
        assert.ok(expectedNextRefresh, `${tag} expectedNextRefresh available`);
        const expectedRefreshText = `다음 갱신일: ${refreshDateFormat.format(new Date(expectedNextRefresh))}`;
        assert.ok((await headerMeta.innerText()).includes(expectedRefreshText), `${tag} home header next refresh text`);
        const nextRefreshTime = page.locator('[data-next-refresh]');
        assert.equal(await nextRefreshTime.isVisible(), true, `${tag} nextRefresh time visible`);
        assert.equal(await nextRefreshTime.getAttribute('datetime'), expectedNextRefresh, `${tag} nextRefresh datetime attr`);
      } else {
        assert.match(await headerMeta.innerText(), /GitHub Actions로 매주 화요일 자동 갱신/);
      }
      assert.equal(await fetchedTime.getAttribute('datetime'), snapshot.fetchedAt, `${tag} fetchedAt datetime attr`);
      assert.equal(await weeklyNote.isVisible(), true, `${tag} weekly note visible`);
      assert.match(await weeklyNote.innerText(), /다음 주 새 기록이 나오면 세 장이 바뀔 수 있어요/);
      assert.equal(await page.locator('#resume-notice').isVisible(), false, `${tag} resume notice hidden on fresh visit`);
      await checkMinFontSize(headerMeta, `${tag} header-meta`);
      await checkMinFontSize(weeklyNote, `${tag} weekly-refresh-note`);
      await capture(page, `last-collected-${vp.width}.png`);

      // Trigger abort -> Korean error + retry
      releaseAbort();
      const snapRetry = page.locator('#snapshot-retry');
      await snapRetry.waitFor({ state: 'visible' });
      assert.match(await page.locator('#snapshot-message').innerText(), /불러오지 못했습니다/);
      await checkRetryControl(page, snapRetry, `${tag} snapshot`);
      await checkOverflow(page, `${tag} data-error-retry`);
      await capture(page, `data-error-retry-${vp.width}.png`, '#snapshot-status');

      // Invalid JSON also lands on error path
      expectedAbort = false;
      await page.route('**/data/snapshot.json', async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{invalid-json' });
      }, { times: 1 });
      await snapRetry.click();
      await snapRetry.waitFor({ state: 'visible' });
      assert.match(await page.locator('#snapshot-message').innerText(), /불러오지 못했습니다/);

      // Recover with a newer fetchedAt timestamp
      await page.route('**/data/snapshot.json', async (route) => {
        const updated = structuredClone(snapshot);
        updated.fetchedAt = '2026-12-31T01:17:00.000Z';
        await route.fulfill({ json: updated });
      });
      await snapRetry.click();
      await page.locator('#snapshot-status').waitFor({ state: 'hidden' });
      assert.equal(await fetchedTime.getAttribute('datetime'), '2026-12-31T01:17:00.000Z', `${tag} updated fetchedAt datetime`);
      assert.equal((await fetchedTime.innerText()).trim(), '2026년 12월 31일 10:17', `${tag} updated KST fetchedAt text`);
      if (isHomeUrl) {
        await page.unroute('**/data/snapshot.json');
        for (const nonHomePath of ['method/', 'area/suncheon/']) {
          await page.goto(new URL(nonHomePath, url).href);
          await page.evaluate(() => document.fonts.ready);
          const nonHomeMeta = page.locator('.header-meta');
          assert.equal(await nonHomeMeta.isVisible(), true, `${tag} ${nonHomePath} header-meta visible`);
          assert.match(await nonHomeMeta.innerText(), /GitHub Actions로 매주 화요일 자동 갱신/, `${tag} ${nonHomePath} auto-refresh text`);
        }
      }
      await context.close();
    }

    // 2. Share (loading -> error -> retry -> success + AbortError), PNG (loading -> error -> retry -> success),
    //    Calendar (error -> retry -> download), and Resume notice
    {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
        acceptDownloads: true,
      });
      const page = monitor(await context.newPage());
      page.setDefaultTimeout(8000);
      await page.addInitScript(() => {
        window.__shareMode = 'reject';
        window.__shareCalls = 0;
        window.__releaseShare = null;
        navigator.share = () => {
          window.__shareCalls += 1;
          const mode = window.__shareMode;
          if (mode === 'reject') {
            return new Promise((_, reject) => {
              window.__releaseShare = () => reject(new Error('share-failed'));
            });
          }
          if (mode === 'abort') {
            return Promise.reject(new DOMException('user cancelled', 'AbortError'));
          }
          return Promise.resolve();
        };
      });

      await waitSnapshot(page);

      // Fill required request form fields
      await page.fill('#request-date', '2027-02-06');
      await page.fill('#request-origin', '부산 수영구');
      await page.fill('#request-destination', '부산 해운대구');
      await page.fill('#request-sizePyeong', '18');

      // Share: loading -> error -> retry -> success
      const shareBtn = page.locator('#share');
      assert.equal(await shareBtn.isVisible(), true, `${tag} share button visible`);
      await shareBtn.click();
      assert.equal(await page.locator('#request-status').getAttribute('role'), 'status', `${tag} request-status role`);
      assert.equal(await page.locator('#request-status').getAttribute('aria-live'), 'polite', `${tag} request-status aria-live`);
      await page.getByText('요청서를 보낼 앱을 열고 있습니다.', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await shareBtn.isDisabled(), true, `${tag} share disabled while loading`);
      await page.evaluate(() => window.__releaseShare?.());

      const shareRetry = page.locator('#share-retry');
      await shareRetry.waitFor({ state: 'visible' });
      assert.equal((await shareRetry.innerText()).trim(), '다시 시도');
      assert.match(await page.locator('#request-feedback').innerText(), /보내지 못했습니다/);
      await checkMinFontSize(page.locator('#request-feedback'), `${tag} share error`);
      await checkRetryControl(page, shareRetry, `${tag} share`);
      await checkOverflow(page, `${tag} share-error-retry`);
      await capture(page, `share-error-retry-${vp.width}.png`, '#request-status');

      await page.evaluate(() => { window.__shareMode = 'resolve'; });
      await shareRetry.click();
      await shareRetry.waitFor({ state: 'hidden' });
      assert.match(await page.locator('#request-feedback').innerText(), /보냈습니다/);

      // Share: AbortError stays silent
      const callsBeforeAbort = await page.evaluate(() => window.__shareCalls);
      await page.evaluate(() => { window.__shareMode = 'abort'; });
      await shareBtn.click();
      await page.waitForFunction((prev) => window.__shareCalls > prev, callsBeforeAbort);
      assert.equal(await page.locator('#request-status').isVisible(), false, `${tag} AbortError hides status`);
      assert.equal(await shareRetry.isVisible(), false, `${tag} AbortError hides retry`);

      // Decide card 0 to unlock decision tools
      await page.locator('[data-card="0"] [data-action="decide"]').click();

      // PNG: loading -> error -> retry -> download success
      await page.evaluate(() => {
        window.__origToBlob = HTMLCanvasElement.prototype.toBlob;
        window.__releaseBlob = null;
        HTMLCanvasElement.prototype.toBlob = function (callback) {
          window.__releaseBlob = () => callback(null);
        };
      });
      const saveImageBtn = page.locator('#save-image');
      await saveImageBtn.click();
      assert.equal(await page.locator('#decision-status').getAttribute('role'), 'status', `${tag} decision-status role`);
      assert.equal(await page.locator('#decision-status').getAttribute('aria-live'), 'polite', `${tag} decision-status aria-live`);
      await page.getByText('비교 결과 이미지를 만들고 있습니다.', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(await saveImageBtn.isDisabled(), true, `${tag} save-image disabled while loading`);
      await page.waitForFunction(() => typeof window.__releaseBlob === 'function');
      await page.evaluate(() => window.__releaseBlob());

      const decisionRetry = page.locator('#decision-retry');
      await decisionRetry.waitFor({ state: 'visible' });
      assert.equal((await decisionRetry.innerText()).trim(), '다시 시도');
      assert.match(await page.locator('#decision-feedback').innerText(), /이미지를 만들지 못했습니다/);
      await checkMinFontSize(page.locator('#decision-feedback'), `${tag} image error`);
      await checkRetryControl(page, decisionRetry, `${tag} image`);
      await checkOverflow(page, `${tag} image-error-retry`);
      await capture(page, `image-error-retry-${vp.width}.png`, '#decision-status');

      await page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = window.__origToBlob;
      });
      const [pngDownload] = await Promise.all([
        page.waitForEvent('download'),
        decisionRetry.click(),
      ]);
      const pngBytes = await readFile(await pngDownload.path());
      assert.deepEqual([pngBytes.readUInt32BE(16), pngBytes.readUInt32BE(20)], [1080, 1350], `${tag} retried PNG dimensions`);
      await decisionRetry.waitFor({ state: 'hidden' });
      assert.match(await page.locator('#decision-feedback').innerText(), /비교 결과 이미지를 저장했습니다/);

      // Calendar (move): error -> retry -> download success
      await page.evaluate(() => {
        window.__origCreateObjectURL = URL.createObjectURL;
        URL.createObjectURL = () => { throw new Error('object-url-failed'); };
      });
      await page.locator('#calendar-move').click();
      await decisionRetry.waitFor({ state: 'visible' });
      assert.equal((await decisionRetry.innerText()).trim(), '다시 시도');
      assert.match(await page.locator('#decision-feedback').innerText(), /이사 캘린더 파일을 만들지 못했습니다/);
      await checkRetryControl(page, decisionRetry, `${tag} calendar-move`);
      await checkOverflow(page, `${tag} calendar-error-retry`);
      await capture(page, `calendar-error-retry-${vp.width}.png`, '#decision-status');

      await page.evaluate(() => {
        URL.createObjectURL = window.__origCreateObjectURL;
      });
      const [moveIcs] = await Promise.all([
        page.waitForEvent('download'),
        decisionRetry.click(),
      ]);
      assert.match((await readFile(await moveIcs.path(), 'utf8')), /DTSTART;VALUE=DATE:20270206/, `${tag} retried move ics`);
      await decisionRetry.waitFor({ state: 'hidden' });

      // Calendar (visit): error -> retry -> download success
      await page.fill('#visit-date', '2027-01-15');
      await page.evaluate(() => {
        URL.createObjectURL = () => { throw new Error('object-url-failed'); };
      });
      await page.locator('#calendar-visit').click();
      await decisionRetry.waitFor({ state: 'visible' });
      assert.match(await page.locator('#decision-feedback').innerText(), /방문 견적 캘린더 파일을 만들지 못했습니다/);
      await page.evaluate(() => {
        URL.createObjectURL = window.__origCreateObjectURL;
      });
      const [visitIcs] = await Promise.all([
        page.waitForEvent('download'),
        decisionRetry.click(),
      ]);
      assert.match((await readFile(await visitIcs.path(), 'utf8')), /DTSTART;VALUE=DATE:20270115/, `${tag} retried visit ics`);
      await decisionRetry.waitFor({ state: 'hidden' });

      // Resume notice: reload with saved state in localStorage
      await Promise.all([
        page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
        page.reload(),
      ]);
      await page.evaluate(() => document.fonts.ready);
      const resumeNotice = page.locator('#resume-notice');
      assert.equal(await resumeNotice.isVisible(), true, `${tag} resume notice visible after reload`);
      assert.equal(await resumeNotice.getAttribute('role'), 'status', `${tag} resume notice role`);
      assert.match(await resumeNotice.innerText(), /지난번에 저장한 진행 상황을 이어서 보여 드립니다/);
      assert.equal(await page.locator('#resume-link').getAttribute('href'), '#decision', `${tag} resume link points to stage`);
      await checkMinFontSize(resumeNotice, `${tag} resume-notice`);
      await checkOverflow(page, `${tag} resume-notice`);
      await capture(page, `resume-notice-${vp.width}.png`, '#resume-notice');

      await context.close();
    }

    // 3. localStorage failure: getter throws -> app works -> retry recovers
    {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
      });
      const page = monitor(await context.newPage());
      page.setDefaultTimeout(8000);
      await page.addInitScript(() => {
        const desc = Object.getOwnPropertyDescriptor(window, 'localStorage')
          || Object.getOwnPropertyDescriptor(Window.prototype, 'localStorage');
        window.__blockStorage = true;
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() {
            if (window.__blockStorage) throw new DOMException('disabled', 'SecurityError');
            return desc.get.call(window);
          },
        });
      });
      await waitSnapshot(page);
      const warning = page.locator('#storage-warning');
      const retry = page.locator('#storage-retry');
      assert.equal(await warning.isVisible(), true, `${tag} storage-warning visible on getter throw`);
      assert.equal(await warning.getAttribute('role'), 'status', `${tag} storage-warning role`);
      assert.equal(await page.locator('#resume-notice').isVisible(), false, `${tag} resume hidden on unavailable storage`);
      await checkMinFontSize(page.locator('#storage-message'), `${tag} storage warning text`);
      await checkRetryControl(page, retry, `${tag} storage unavailable`);
      await checkOverflow(page, `${tag} storage-error`);
      await capture(page, `storage-error-${vp.width}.png`, '#storage-warning');

      // App still works
      if (!(await page.locator('#condition-details').evaluate((el) => el.open))) {
        await page.locator('#condition-summary').click();
      }
      await page.selectOption('#region', 'other');
      assert.match(await page.locator('[data-card="2"]').innerText(), /전국 기록/);

      // Storage recovers -> retry hides notice and saves state
      await page.evaluate(() => { window.__blockStorage = false; });
      await retry.click();
      await warning.waitFor({ state: 'hidden' });
      const persisted = await page.evaluate(() => localStorage.getItem('quote3.v1'));
      assert.ok(persisted && persisted.includes('"regionSlug":"other"'), `${tag} state saved after storage recovery`);
      await context.close();
    }

    // 4. localStorage failure: setItem throws QuotaExceededError -> app works -> retry recovers
    {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
      });
      const page = monitor(await context.newPage());
      page.setDefaultTimeout(8000);
      await page.addInitScript(() => {
        const origSetItem = Storage.prototype.setItem;
        window.__quotaFail = true;
        Storage.prototype.setItem = function (key, value) {
          if (window.__quotaFail) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          return origSetItem.call(this, key, value);
        };
      });
      await waitSnapshot(page);
      if (!(await page.locator('#condition-details').evaluate((el) => el.open))) {
        await page.locator('#condition-summary').click();
      }
      await page.selectOption('#region', 'busan');
      assert.match(await page.locator('[data-card="2"]').innerText(), /부산/);
      const warning = page.locator('#storage-warning');
      const retry = page.locator('#storage-retry');
      assert.equal(await warning.isVisible(), true, `${tag} quota warning visible`);
      assert.match(await page.locator('#storage-message').innerText(), /저장 공간/);
      await checkRetryControl(page, retry, `${tag} storage quota`);
      await checkOverflow(page, `${tag} storage-quota`);

      await page.evaluate(() => { window.__quotaFail = false; });
      await retry.click();
      await warning.waitFor({ state: 'hidden' });
      const persisted = await page.evaluate(() => localStorage.getItem('quote3.v1'));
      assert.ok(persisted && persisted.includes('"regionSlug":"busan"'), `${tag} state saved after quota recovery`);
      await context.close();
    }

    // 5. localStorage failure: corrupt JSON "{" -> notice shown, data NOT auto-deleted, app works -> retry recovers
    {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        locale: 'ko-KR',
      });
      const page = monitor(await context.newPage());
      page.setDefaultTimeout(8000);
      await page.addInitScript(() => {
        if (!sessionStorage.getItem('corrupt-seeded')) {
          localStorage.setItem('quote3.v1', '{');
          sessionStorage.setItem('corrupt-seeded', '1');
        }
      });
      await waitSnapshot(page);
      const warning = page.locator('#storage-warning');
      const retry = page.locator('#storage-retry');
      const clearBtn = page.locator('#storage-clear');
      assert.equal(await warning.isVisible(), true, `${tag} corrupt warning visible`);
      assert.match(await page.locator('#storage-message').innerText(), /읽지 못해/);
      assert.equal(await page.locator('#resume-notice').isVisible(), false, `${tag} resume hidden on corrupt JSON`);
      assert.equal(await clearBtn.isVisible(), true, `${tag} clear button visible on corrupt JSON`);
      assert.equal(await page.evaluate(() => localStorage.getItem('quote3.v1')), '{', `${tag} corrupt value not auto-deleted`);
      assert.equal(await page.locator('article[data-card]').count(), 3, `${tag} app still renders 3 cards on corrupt JSON`);
      await checkRetryControl(page, retry, `${tag} storage corrupt`);
      await checkOverflow(page, `${tag} storage-corrupt`);

      // Retry while still corrupt keeps notice visible and does not delete user data
      await retry.click();
      assert.equal(await warning.isVisible(), true, `${tag} retry stays visible while still corrupt`);
      assert.equal(await page.evaluate(() => localStorage.getItem('quote3.v1')), '{', `${tag} retry does not delete corrupt data`);

      // Once storage is cleaned/fixed externally, retry recovers and hides notice
      await page.evaluate(() => localStorage.removeItem('quote3.v1'));
      await retry.click();
      await warning.waitFor({ state: 'hidden' });

      // On desktop also verify the manual clear button works
      if (vp.width === 1440) {
        await page.evaluate(() => { localStorage.setItem('quote3.v1', '{'); });
        await Promise.all([
          page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
          page.reload(),
        ]);
        await warning.waitFor({ state: 'visible' });
        await clearBtn.click();
        await warning.waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => localStorage.getItem('quote3.v1')), null, `${tag} manual clear removes corrupt value`);
      }

      await context.close();
    }

    console.log(`smoke-reliability passed: ${tag}`);
  }

  assert.deepEqual(faults, [], 'browser console and page errors');
  console.log(`Reliability screenshots saved to: ${screenshotDir}`);
} finally {
  await browser?.close();
  server?.kill();
}
