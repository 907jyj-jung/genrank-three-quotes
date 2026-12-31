import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const base = '/genrank-three-quotes/';
const port = process.env.QUOTE3_DATE_SMOKE_PORT ?? '4329';
const localUrl = `http://127.0.0.1:${port}${base}`;
const url = process.env.QUOTE3_DATE_SMOKE_URL ?? localUrl;
const screenshotDir = resolve(
  process.argv[2] || process.env.QUOTE3_DATE_SCREENSHOTS || join(tmpdir(), 'genrank-date-ko-screenshots'),
);
const docsDesignDir = resolve(project, 'docs/design');
assert.ok(
  screenshotDir !== docsDesignDir && !screenshotDir.startsWith(`${docsDesignDir}\\`) && !screenshotDir.startsWith(`${docsDesignDir}/`),
  `Refusing to write screenshots into ${docsDesignDir}`,
);

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const faults = [];
let server;
let browser;

function monitor(page) {
  page.on('console', (message) => {
    if (message.type() === 'error') faults.push(message.text());
  });
  page.on('pageerror', (error) => faults.push(error.message));
  return page;
}

async function ready(page) {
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
  }));
  assert.ok(result.width <= result.viewport, `${label}: horizontal overflow ${result.width} > ${result.viewport}`);
}

async function checkOverlayFits(hint, label) {
  const metrics = await hint.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    fontSize: parseFloat(getComputedStyle(el).fontSize),
  }));
  assert.ok(metrics.fontSize >= 12, `${label}: font-size ${metrics.fontSize} < 12px`);
  assert.ok(metrics.scrollWidth <= metrics.clientWidth, `${label}: text clipped ${metrics.scrollWidth} > ${metrics.clientWidth}`);
}

async function checkAxe(page, label) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(({ id, impact, nodes }) => ({
    id, impact, targets: nodes.map(({ target }) => target),
  })));
  const serious = violations.filter(({ impact }) => impact === 'critical' || impact === 'serious');
  assert.deepEqual(serious, [], `${label} axe critical/serious violations`);
}

async function captureRequestField(page, filename) {
  const section = page.locator('#request');
  await section.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => document.fonts.ready);
  const box = await section.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    return {
      x: 0,
      y: Math.max(0, Math.floor(rect.top + window.scrollY) - 12),
      width,
      height: Math.min(Math.ceil(rect.height) + 24, 520),
    };
  });
  await page.screenshot({
    path: join(screenshotDir, filename),
    fullPage: true,
    animations: 'disabled',
    clip: box,
  });
}

async function assertHiddenNativeSegments(input, label) {
  assert.equal(
    await input.evaluate((el) => getComputedStyle(el).getPropertyValue('--date-edit-opacity').trim()),
    '0',
    `${label}: --date-edit-opacity must remain 0`,
  );
}

try {
  if (!process.env.QUOTE3_DATE_SMOKE_URL) {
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

  // 1. No-JS fallback check
  const noJsContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 1000 }, locale: 'ko-KR' });
  const noJsPage = monitor(await noJsContext.newPage());
  await noJsPage.goto(url);
  const staticDate = noJsPage.locator('#request-date');
  const staticHint = noJsPage.locator('#request-date-hint');
  assert.equal(await staticDate.inputValue(), '');
  assert.equal(await staticHint.isVisible(), true, 'no-JS empty shows Korean placeholder');
  assert.equal(await staticHint.textContent(), '이사 날짜 선택');
  await assertHiddenNativeSegments(staticDate, 'no-JS empty');
  await staticDate.focus();
  assert.equal(await staticHint.isVisible(), false, 'no-JS focus allows native date editing');
  await staticDate.fill('2027-01-16');
  await staticDate.blur();
  assert.equal(await staticDate.inputValue(), '2027-01-16');
  assert.equal(await staticHint.isVisible(), false, 'no-JS filled shows native value');
  await staticDate.fill('');
  await staticDate.blur();
  assert.equal(await staticHint.isVisible(), true, 'no-JS cleared restores placeholder');
  await noJsContext.close();

  // 2. Full JS checks across desktop (1440x1000), mobile (390x844), narrow mobile (320x700)
  const viewports = [
    { width: 1440, height: 1000, isMobile: false, hasTouch: false },
    { width: 390, height: 844, isMobile: true, hasTouch: true },
    { width: 320, height: 700, isMobile: true, hasTouch: true },
  ];

  for (const vp of viewports) {
    const tag = `${vp.width}x${vp.height}`;
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      locale: 'ko-KR',
    });
    const page = monitor(await context.newPage());
    page.setDefaultTimeout(7000);
    await ready(page);

    const requestDate = page.locator('#request-date');
    const requestHint = page.locator('#request-date-hint');

    // Empty state on first paint / load
    assert.equal(await requestDate.inputValue(), '', `${tag} empty value`);
    assert.equal(await requestHint.isVisible(), true, `${tag} empty placeholder visible`);
    assert.equal(await requestHint.textContent(), '이사 날짜 선택', `${tag} empty placeholder text`);
    assert.equal(await requestHint.getAttribute('aria-hidden'), 'true', `${tag} overlay aria-hidden`);
    await assertHiddenNativeSegments(requestDate, `${tag} empty`);
    await checkOverlayFits(requestHint, `${tag} empty request-date`);
    await checkOverflow(page, `${tag} empty`);
    await captureRequestField(page, `request-date-empty-${vp.width}.png`);

    // Keyboard focus: same placeholder before, during, and after focus + visible :focus-visible outline
    const precedingLink = page.locator('#sheets a.button.primary');
    await precedingLink.focus();
    await page.keyboard.press('Tab');
    assert.equal(await requestDate.evaluate((el) => el === document.activeElement), true, `${tag} Tab reaches #request-date`);
    const focusStyle = await requestDate.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
      };
    });
    assert.equal(focusStyle.matchesFocusVisible, true, `${tag} :focus-visible matches`);
    assert.equal(focusStyle.outlineWidth, '3px', `${tag} 3px focus outline`);
    assert.notEqual(focusStyle.outlineStyle, 'none', `${tag} visible focus outline style`);
    assert.equal(await requestHint.isVisible(), true, `${tag} placeholder stays visible during focus`);
    assert.equal(await requestHint.textContent(), '이사 날짜 선택', `${tag} placeholder text unchanged on focus`);
    await assertHiddenNativeSegments(requestDate, `${tag} focused`);
    await captureRequestField(page, `request-date-focused-${vp.width}.png`);

    // Partial keyboard input: shows Korean incomplete indicator without flashing native text or storing bad data
    await page.keyboard.press('ArrowUp');
    const partial = await requestDate.evaluate((el) => ({
      value: el.value,
      badInput: el.validity.badInput,
    }));
    assert.equal(partial.value, '', `${tag} partial input does not set ISO value`);
    assert.equal(partial.badInput, true, `${tag} partial input preserves validity.badInput`);
    assert.equal(await requestHint.isVisible(), true, `${tag} partial input keeps overlay visible`);
    assert.equal(await requestHint.textContent(), '날짜 입력 중', `${tag} partial input shows Korean incomplete text`);
    await assertHiddenNativeSegments(requestDate, `${tag} partial`);
    await requestDate.blur();
    assert.equal(await requestHint.textContent(), '날짜 입력 중', `${tag} partial input survives blur`);
    await requestDate.fill('');
    await requestDate.blur();
    assert.equal(await requestHint.textContent(), '이사 날짜 선택', `${tag} cleared after partial input`);
    await assertHiddenNativeSegments(requestDate, `${tag} after blur`);

    // Pointer activation: calls showPicker() once and falls back cleanly when unsupported or throwing
    await requestDate.evaluate((el) => {
      const state = { calls: 0, lastDefaultPrevented: null };
      window.__datePickerTest = state;
      el.addEventListener('click', (event) => {
        state.lastDefaultPrevented = event.defaultPrevented;
      });
      el.showPicker = () => {
        state.calls += 1;
      };
    });
    await requestDate.scrollIntoViewIfNeeded();
    const box = await requestDate.boundingBox();
    assert.ok(box, `${tag} request-date bounding box`);
    if (vp.hasTouch) {
      await page.touchscreen.tap(box.x + 24, box.y + box.height / 2);
    } else {
      await page.mouse.click(box.x + 24, box.y + box.height / 2);
    }
    const afterFirstPointer = await page.evaluate(() => window.__datePickerTest);
    assert.equal(afterFirstPointer.calls, 1, `${tag} pointer activation calls showPicker once`);
    assert.equal(afterFirstPointer.lastDefaultPrevented, true, `${tag} prevents duplicate native click`);

    // Fallback when showPicker throws
    await requestDate.evaluate((el) => {
      el.showPicker = () => {
        throw new DOMException('Blocked', 'NotAllowedError');
      };
    });
    await page.mouse.click(box.x + 24, box.y + box.height / 2);
    const afterThrow = await page.evaluate(() => window.__datePickerTest);
    assert.equal(afterThrow.lastDefaultPrevented, false, `${tag} throwing showPicker falls back to native behavior`);

    // Fallback when showPicker is unsupported
    await requestDate.evaluate((el) => {
      Object.defineProperty(el, 'showPicker', { value: undefined, configurable: true });
    });
    await page.mouse.click(box.x + 24, box.y + box.height / 2);
    const afterMissing = await page.evaluate(() => window.__datePickerTest);
    assert.equal(afterMissing.lastDefaultPrevented, false, `${tag} missing showPicker falls back to native behavior`);
    await requestDate.evaluate((el) => { delete el.showPicker; });

    // Filled state: 2027-01-16 -> 2027년 1월 16일
    await requestDate.fill('2027-01-16');
    await requestDate.blur();
    assert.equal(await requestDate.inputValue(), '2027-01-16', `${tag} ISO value stored`);
    assert.equal(await requestHint.isVisible(), true, `${tag} filled overlay visible`);
    assert.equal(await requestHint.textContent(), '2027년 1월 16일', `${tag} Korean formatted date`);
    assert.equal(await requestHint.getAttribute('data-date-state'), 'filled', `${tag} filled state attribute`);
    await assertHiddenNativeSegments(requestDate, `${tag} filled`);
    const [hintColor, neighborColor] = await Promise.all([
      requestHint.evaluate((el) => getComputedStyle(el).color),
      page.locator('#request-origin').evaluate((el) => getComputedStyle(el).color),
    ]);
    assert.equal(hintColor, neighborColor, `${tag} filled date color matches neighboring input`);
    await checkOverlayFits(requestHint, `${tag} filled 2027-01-16`);
    await captureRequestField(page, `request-date-filled-${vp.width}.png`);

    // Native accessibility check
    const byLabel = page.getByLabel('이사 날짜');
    assert.equal(await byLabel.count(), 1, `${tag} single accessible control for 이사 날짜`);
    assert.equal(await byLabel.getAttribute('id'), 'request-date', `${tag} label points to native input`);
    await checkAxe(page, `${tag} filled`);

    // Long date fits without clipping or horizontal overflow
    await requestDate.fill('2027-12-31');
    assert.equal(await requestHint.textContent(), '2027년 12월 31일', `${tag} long date formatted`);
    await checkOverlayFits(requestHint, `${tag} long date 2027-12-31`);
    await checkOverflow(page, `${tag} long request-date`);

    // Restore 2027-01-16 before testing visit-date and persistence
    await requestDate.fill('2027-01-16');
    assert.equal(await requestHint.textContent(), '2027년 1월 16일');

    // Shared visit-date field consistency
    await page.locator('[data-card="0"] [data-action="decide"]').click();
    const visitDate = page.locator('#visit-date');
    const visitHint = page.locator('#visit-date-hint');
    assert.equal(await visitHint.isVisible(), true, `${tag} visit-date empty visible`);
    assert.equal(await visitHint.textContent(), '방문 날짜 선택', `${tag} visit-date placeholder`);
    await visitDate.focus();
    assert.equal(await visitHint.textContent(), '방문 날짜 선택', `${tag} visit-date placeholder on focus`);
    await assertHiddenNativeSegments(visitDate, `${tag} visit-date focused`);
    await visitDate.fill('2027-12-31');
    assert.equal(await visitHint.textContent(), '2027년 12월 31일', `${tag} visit-date long date`);
    await checkOverlayFits(visitHint, `${tag} visit-date 2027-12-31`);
    await checkOverflow(page, `${tag} visit-date`);
    await visitDate.fill('2027-01-16');
    assert.equal(await visitHint.textContent(), '2027년 1월 16일', `${tag} visit-date filled`);

    // Save -> reload persistence
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('quote3.v1') || 'null'));
    assert.equal(saved?.request?.date, '2027-01-16', `${tag} persisted ISO request.date`);
    assert.equal(saved?.visitDate, '2027-01-16', `${tag} persisted ISO visitDate`);

    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
      page.reload(),
    ]);
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await requestDate.inputValue(), '2027-01-16', `${tag} reloaded ISO request-date`);
    assert.equal(await requestHint.isVisible(), true, `${tag} reloaded request-date overlay visible`);
    assert.equal(await requestHint.textContent(), '2027년 1월 16일', `${tag} reloaded request-date Korean display`);
    await assertHiddenNativeSegments(requestDate, `${tag} reloaded request-date`);
    assert.equal(await visitDate.inputValue(), '2027-01-16', `${tag} reloaded ISO visit-date`);
    assert.equal(await visitHint.isVisible(), true, `${tag} reloaded visit-date overlay visible`);
    assert.equal(await visitHint.textContent(), '2027년 1월 16일', `${tag} reloaded visit-date Korean display`);

    // Forced-colors mode check on desktop
    if (vp.width === 1440) {
      await page.emulateMedia({ forcedColors: 'active' });
      assert.equal(await requestHint.isVisible(), true, `${tag} forced-colors overlay visible`);
      assert.equal(await requestHint.textContent(), '2027년 1월 16일', `${tag} forced-colors overlay text`);
      await assertHiddenNativeSegments(requestDate, `${tag} forced-colors`);
      await page.emulateMedia({ forcedColors: 'none' });
    }

    // Cancel decision resets visit-date display
    await page.locator('#decision-cancel').click();
    assert.equal(await visitDate.inputValue(), '', `${tag} visit-date cleared on cancel`);
    assert.equal(await visitHint.textContent(), '방문 날짜 선택', `${tag} visit-date hint reset on cancel`);

    console.log(`smoke-date-ko passed: ${tag}`);
    await context.close();
  }

  assert.deepEqual(faults, [], 'browser console and page errors');
  console.log(`Screenshots saved to: ${screenshotDir}`);
} finally {
  await browser?.close();
  server?.kill();
}
