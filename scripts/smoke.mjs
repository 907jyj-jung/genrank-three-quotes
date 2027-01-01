import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const captures = join(project, 'docs/design');
const base = '/genrank-three-quotes/';
const localUrl = `http://127.0.0.1:4328${base}`;
const url = process.env.QUOTE3_SMOKE_URL ?? localUrl;
const snapshot = JSON.parse(await readFile(join(project, 'data/snapshot.json'), 'utf8'));
const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const faults = [];
let server;
let browser;

function monitor(page, { expectedFailure } = {}) {
  page.on('console', (message) => {
    if (message.type() === 'error' && !expectedFailure?.(message)) faults.push(message.text());
  });
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('request', (request) => {
    const address = new URL(request.url());
    if (address.hostname.endsWith('genrank.com') && address.pathname.startsWith('/api/')) {
      faults.push(`GenRank API: ${address.pathname}`);
    }
  });
  return page;
}

async function ready(page) {
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/data/snapshot.json')),
    page.goto(url),
  ]);
  await page.evaluate(() => document.fonts.ready);
}

async function axe(page, name) {
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(({ id, impact, nodes }) => ({
    id, impact, targets: nodes.map(({ target }) => target),
  })));
  const serious = violations.filter(({ impact }) => impact === 'critical' || impact === 'serious');
  assert.deepEqual(serious, [], `${name} accessibility`);
  console.log(`${name} axe: critical/serious 0`);
}

async function overflow(page, name) {
  const result = await page.evaluate(() => ({
    width: document.scrollingElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
    elements: Array.from(document.querySelectorAll('body *')).filter((node) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || node.classList.contains('visually-hidden') || node.id === 'condition-summary') return false;
      return rect.left < -1 || rect.right > document.documentElement.clientWidth + 1;
    }).map((node) => node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${Array.from(node.classList).join('.')}`),
  }));
  console.log(`${name} 가로 폭 ${result.width}/${result.viewport}, 넘침 요소 ${JSON.stringify(result.elements)}`);
  assert.ok(result.width <= result.viewport, name);
  assert.deepEqual(result.elements, [], name);
}

async function screenshot(page, name, anchor) {
  if (anchor) await page.locator(anchor).evaluate((node) => node.scrollIntoView());
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(captures, `${name}.png`), animations: 'disabled' });
}

async function at1280(page, capture) {
  const previous = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture();
  await page.setViewportSize(previous);
}

async function screenshotRequest(page, width) {
  const request = page.locator('#request');
  await request.evaluate((node) => node.scrollIntoView());
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#mobile-request').waitFor({ state: 'hidden' });
  const box = await request.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { y: Math.floor(rect.top + window.scrollY) - 12, height: Math.ceil(rect.height) + 24 };
  });
  await page.screenshot({
    path: join(captures, `request-${width}.png`), fullPage: true, animations: 'disabled',
    clip: { x: 0, width, ...box },
  });
}

async function assertEmptyDate(date, hint, label) {
  assert.equal(await date.inputValue(), '');
  assert.equal(await hint.textContent(), label);
  assert.equal(await hint.isVisible(), true, `${hint} visible while empty`);
  assert.equal(await date.evaluate((input) => getComputedStyle(input).getPropertyValue('--date-edit-opacity').trim()), '0');
  const empty = await date.screenshot();
  await date.evaluate((input) => input.style.setProperty('--date-edit-opacity', '1'));
  try {
    assert.ok(!empty.equals(await date.screenshot()), `${date} hides the native empty segments`);
  } finally {
    await date.evaluate((input) => input.style.removeProperty('--date-edit-opacity'));
  }
}

async function assertFits(control) {
  assert.equal(await control.isVisible(), true);
  const { scrollHeight, clientHeight, scrollWidth, clientWidth } = await control.evaluate((element) => ({
    scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
    scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
  }));
  assert.ok(scrollHeight <= clientHeight, `${control} height ${scrollHeight}/${clientHeight}`);
  assert.ok(scrollWidth <= clientWidth, `${control} width ${scrollWidth}/${clientWidth}`);
}

async function openConditions(page) {
  if (!(await page.locator('#condition-details').evaluate((el) => el.open))) {
    await page.locator('#condition-summary').click();
  }
}

async function tabTo(page, control) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    if (await control.evaluate((node) => node === document.activeElement)) return;
  }
  assert.fail(`Tab did not reach ${control}`);
}

async function checkSheets(page) {
  const { gaps, shortControls, wrappedRows } = await page.locator('#sheet-stack').evaluate((stack) => {
    const cards = [...stack.querySelectorAll('article')].map((card) => card.getBoundingClientRect());
    const controls = [...stack.querySelectorAll('.sheet-tools :is(button, a, summary)')]
      .filter((control) => control.getClientRects().length);
    const rows = [...stack.querySelectorAll('.sheet-contact, .sheet-actions')];
    return {
      gaps: cards.slice(1).map((card, index) => card.top - cards[index].bottom),
      shortControls: controls.filter((control) => control.getBoundingClientRect().height < 44).map((control) => control.textContent),
      wrappedRows: rows.filter((row) => new Set([...row.children].map((child) => child.getBoundingClientRect().top)).size > 1)
        .map((row) => row.textContent.trim()),
    };
  });
  assert.deepEqual(gaps, [10, 10], 'sheet spacing');
  assert.deepEqual(shortControls, [], '44px sheet controls');
  assert.deepEqual(wrappedRows, [], 'contact and edit rows');
}

async function receive(page, control) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(control).click()]);
  return readFile(await download.path());
}

try {
  if (!process.env.QUOTE3_SMOKE_URL) {
    server = spawn(process.execPath, [join(project, 'node_modules/astro/astro.js'), 'preview',
      '--host', '127.0.0.1', '--port', '4328'], { cwd: project, stdio: 'inherit', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } });
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url).catch(() => null);
      if (response?.ok) break;
      assert.ok(attempt < 50 && server.exitCode === null, 'Astro preview failed to start');
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  await mkdir(captures, { recursive: true });
  browser = await chromium.launch({ headless: true });
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = monitor(await noJs.newPage());
  for (const path of ['', `move/${snapshot.conditions[0].slug}/`, 'area/busan/']) {
    await staticPage.goto(new URL(path, url).href);
    assert.equal(await staticPage.locator('article[data-card]').count(), 3);
    assert.equal(await staticPage.locator('article[data-card]').filter({ hasText: '최근 4주 답변' }).count(), 3);
    assert.equal(await staticPage.locator('html').getAttribute('lang'), 'ko');
    const og = await staticPage.locator('meta[property="og:image"]').getAttribute('content');
    const response = await fetch(new URL(new URL(og).pathname, url));
    assert.equal(response.status, 200);
    const image = Buffer.from(await response.arrayBuffer());
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
  }
  assert.match(await staticPage.locator('article[data-card="2"]').innerText(), /부산/);
  // Separate context: region figures must belong only to the selected region.
  {
    const regionContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    try {
      const regionPage = monitor(await regionContext.newPage());
      const regionsOf = () => regionPage.locator('[data-region-insight]').evaluateAll((els) => els.map((el) => el.getAttribute('data-region-insight')));
      const assertRegion = async (selected, label) => {
        const found = await regionsOf();
        if (selected && selected !== 'other') {
          assert.ok(found.length > 0, label + ': selected region insight missing');
          assert.ok(found.every((slug) => slug === selected), label + ': other region insight found: ' + JSON.stringify(found));
          const line = regionPage.locator('#evidence-strip [data-region-insight="' + selected + '"]');
          assert.equal(await line.count(), 1, label + ': one selected-region line in evidence strip');
          assert.equal(await line.isVisible(), true, label + ': selected-region line visible');
        } else {
          assert.deepEqual(found, [], label + ': no region insight without a selected region');
        }
        const visibleReport = await regionPage.evaluate(() => {
          const clone = document.body.cloneNode(true);
          clone.querySelectorAll('#region, script, style').forEach((el) => el.remove());
          return clone.textContent ?? '';
        });
        for (const region of snapshot.regions) {
          if (region.slug === selected) continue;
          assert.ok(!visibleReport.includes(region.name + ' 질문 언급'), label + ': leaked insight for ' + region.name);
          assert.ok(!visibleReport.includes(region.name + ' 질문의 중개 앱 비중 변화'), label + ': leaked weekly change for ' + region.name);
        }
        for (const phrase of ['천안시–김해시', '부산광역시–양산시', '지역 고유 업체 0건인 도시']) {
          assert.ok(!visibleReport.includes(phrase), label + ': regional comparison list: ' + phrase);
        }
      };
      await ready(regionPage);
      await assertRegion('', 'region isolation: initial');
      await regionPage.locator('#raw-compare-toggle').click();
      await regionPage.locator('#weekly-diff-toggle').click();
      await assertRegion('', 'region isolation: initial, panels open');
      for (const selected of ['gangneung', 'wonju', 'other', '']) {
        if (!(await regionPage.locator('#condition-details').evaluate((el) => el.open))) await regionPage.locator('#condition-summary').click();
        await regionPage.locator('#region').selectOption(selected);
        await assertRegion(selected, 'region isolation: ' + (selected || 'none'));
      }
      await regionPage.goto(new URL('area/busan/', url).href);
      await assertRegion('busan', 'region isolation: busan page');

      // Exercise the selected region's weekly changes with the compared fixture.
      const fixture = JSON.parse(await readFile(join(project, 'fixtures/v2/weekly-diff.compared.example.json'), 'utf8'));
      delete fixture._exampleNote;
      const weeklyContext = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      try {
        const weeklyPage = monitor(await weeklyContext.newPage());
        await weeklyPage.route('**/data/weekly-diff.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }));
        await Promise.all([
          weeklyPage.waitForResponse((response) => response.url().includes('/data/weekly-diff.json')),
          ready(weeklyPage),
        ]);
        await weeklyPage.locator('#weekly-diff-toggle').click();
        const small = 'logistics-moving-transactional-small-moving';
        for (const selected of ['gangneung', 'busan', 'wonju', 'other', '']) {
          if (!(await weeklyPage.locator('#condition-details').evaluate((el) => el.open))) await weeklyPage.locator('#condition-summary').click();
          await weeklyPage.locator('#region').selectOption(selected);
          const found = await weeklyPage.locator('#weekly-diff-panel [data-region-insight]').evaluateAll((els) => els.map((el) => el.getAttribute('data-region-insight')));
          const checkedCondition = await weeklyPage.locator('input[name="condition"]:checked').first().getAttribute('value');
          const hasRegion = !!fixture.byCondition[checkedCondition ?? small]?.byRegion[selected];
          if (hasRegion) {
            assert.ok(found.length > 0 && found.every((slug) => slug === selected), 'weekly region isolation: ' + selected + ' ' + JSON.stringify(found));
          } else {
            assert.deepEqual(found, [], 'weekly region isolation: ' + (selected || 'none'));
          }
        }
      } finally {
        await weeklyContext.close();
      }

      const htmlFiles = [];
      const walk = async (dir) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) await walk(full);
          else if (entry.name.endsWith('.html')) htmlFiles.push(full);
        }
      };
      const dist = join(project, 'dist');
      await walk(dist);
      assert.ok(htmlFiles.length > 0, 'built HTML exists for region isolation check');
      for (const file of htmlFiles) {
        const relative = file.slice(dist.length + 1).split(/[\\/]/).join('/');
        const html = (await readFile(file, 'utf8')).replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
        const area = relative.match(/^area\/([^/]+)\/index\.html$/)?.[1];
        const tagged = [...html.matchAll(/\bdata-region-insight="([^"]*)"/g)].map((m) => m[1]);
        assert.ok(tagged.every((slug) => slug === area), relative + ': region insight for an unselected region: ' + JSON.stringify(tagged));
        if (relative === 'index.html' || relative === 'method/index.html' || relative.startsWith('move/') || relative.startsWith('area/')) {
          for (const region of snapshot.regions) {
            if (region.slug !== area) assert.ok(!html.includes(region.name + ' 질문 언급'), relative + ': leaked insight for ' + region.name);
          }
        }
        if (relative === 'index.html' || relative === 'method/index.html') {
          assert.equal(tagged.length, 0, relative + ': no region insights');
          for (const phrase of ['천안시–김해시', '부산광역시–양산시', '지역 고유 업체 0건인 도시']) {
            assert.ok(!html.includes(phrase), relative + ': regional comparison list: ' + phrase);
          }
        }
      }
      console.log('지역 수치 검사 통과: 선택 지역만 표시, 정적 HTML ' + htmlFiles.length + '개');
    } finally {
      await regionContext.close();
    }
  }
  const staticDate = staticPage.locator('#request-date');
  const staticHint = staticPage.locator('#request-date-hint');
  await assertEmptyDate(staticDate, staticHint, '이사 날짜 선택');
  await staticDate.fill('2027-02-06');
  await staticDate.blur();
  assert.equal(await staticHint.isVisible(), false, 'filled date hides its hint without JavaScript');
  await staticDate.fill('');
  await staticDate.blur();
  assert.equal(await staticHint.isVisible(), true, 'cleared date shows its hint without JavaScript');
  await noJs.close();

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', locale: 'ko-KR' });
  await desktop.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = monitor(await desktop.newPage());
  page.setDefaultTimeout(7000);
  await ready(page);
  await screenshot(page, 'home-1440');
  await at1280(page, async () => { await overflow(page, '홈 1280'); await screenshot(page, 'home-1280'); });
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  assert.equal(icon, `${base}favicon.svg`);
  assert.equal((await page.request.get(new URL(icon, url).href)).status(), 200);
  await axe(page, '홈 1440');
  await checkSheets(page);

  const keyboardContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const keyboard = monitor(await keyboardContext.newPage());
  await ready(keyboard);
  const conditionId = await keyboard.locator('[name="condition"]:not(:checked)').first().getAttribute('value');
  const condition = keyboard.getByRole('checkbox', { name: snapshot.conditions.find(({ slug }) => slug === conditionId).label, exact: true });
  const choice = condition.locator('..');
  if (!(await keyboard.locator('#condition-details').evaluate((el) => el.open))) {
    await tabTo(keyboard, keyboard.locator('#condition-summary'));
    await keyboard.keyboard.press('Enter');
  }
  await tabTo(keyboard, condition);
  await keyboard.keyboard.press('Space');
  assert.equal(await choice.locator('input').isChecked(), true);
  assert.equal(await choice.evaluate((label) => getComputedStyle(label).outlineWidth), '3px');
  await screenshot(keyboard, 'focus-1440');
  const firstCard = keyboard.locator('[data-card="0"]');
  const chosenName = await firstCard.locator('h3').innerText();
  await tabTo(keyboard, firstCard.getByRole('button', { name: '이 업체로 정하기' }));
  await keyboard.keyboard.press('Enter');
  assert.ok((await keyboard.locator('#decision-result').innerText()).includes(chosenName));
  const tape = firstCard.locator('.decision-tape');
  assert.equal(await firstCard.evaluate((card) => card.classList.contains('animate-tape')), true);
  assert.equal(await tape.evaluate((element) => getComputedStyle(element).animationName), 'none');
  await keyboardContext.close();

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, locale: 'ko-KR' });
  await mobileContext.grantPermissions(['clipboard-read', 'clipboard-write']);
  const mobile = monitor(await mobileContext.newPage());
  mobile.setDefaultTimeout(7000);
  await ready(mobile);
  assert.equal(await mobile.locator('#condition-details').getAttribute('open'), null);
  await overflow(mobile, '홈 390');
  await screenshot(mobile, 'home-390');
  await axe(mobile, '홈 390');
  await checkSheets(mobile);

  const detailPath = await mobile.getByRole('link', { name: '업체 기록', exact: true }).first().getAttribute('href');
  const detail = monitor(await mobileContext.newPage());
  const staleAt = Date.parse(snapshot.weekStart) + 14 * 86_400_000 - 9 * 3_600_000;
  for (const [name, path] of [['mover', detailPath], ['method', 'method/']]) {
    await detail.clock.setFixedTime(staleAt - 1);
    await detail.goto(new URL(path, url).href);
    await detail.evaluate(() => document.fonts.ready);
    assert.equal(await detail.locator('[data-stale]').isVisible(), false, `${name} before KST cutoff`);
    await overflow(detail, `${name} 390`);
    await detail.clock.setFixedTime(staleAt);
    await detail.reload();
    await detail.locator('[data-stale]').waitFor({ state: 'visible' });
    assert.ok((await detail.locator('[data-stale]').innerText()).includes(snapshot.weekStart));
  }
  await detail.close();

  await openConditions(page);
  const conditions = page.locator('[name="condition"]');
  // Prepare the previous starting condition for the two-condition limit check.
  await conditions.nth(0).uncheck();
  await conditions.nth(1).check();
  await conditions.nth(0).check();
  await conditions.nth(2).check();
  assert.equal(await conditions.nth(1).isChecked(), false);
  assert.match(await page.locator('#condition-feedback').innerText(), /해제했습니다/);
  await page.selectOption('#region', 'other');
  assert.match(await page.locator('[data-card="2"]').innerText(), /세 곳 모두 전국 기록/);
  await page.selectOption('#region', 'busan');

  const sheet = page.locator('[data-card="0"]');
  const initial = await sheet.locator('h3').innerText();
  await sheet.getByRole('button', { name: '업체 바꾸기' }).click();
  assert.notEqual(await sheet.locator('h3').innerText(), initial);
  const manual = page.locator('[data-card="1"]');
  await manual.getByRole('button', { name: '직접 넣기' }).click();
  await manual.locator('[name="name"]').fill(await sheet.locator('h3').innerText());
  await manual.getByRole('button', { name: '넣기', exact: true }).click();
  assert.match(await manual.locator('[data-card-status]').innerText(), /이미/);
  await manual.locator('[name="name"]').fill('우리동네 이사');
  await manual.getByRole('button', { name: '넣기', exact: true }).click();
  assert.match(await manual.innerText(), /직접 넣은 업체/);
  await manual.locator('summary').click();
  await manual.locator('input[type="tel"]').fill('02-123-4567');
  await manual.getByRole('button', { name: '번호 저장' }).click();
  assert.equal(await manual.getByRole('link', { name: '전화 걸기' }).getAttribute('href'), 'tel:021234567');

  await page.getByRole('link', { name: '이 세 곳으로 요청서 쓰기' }).click();
  await page.getByRole('button', { name: '요청서 복사' }).click();
  assert.equal(await page.locator('#request-form [aria-invalid="true"]').count(), 4);
  await page.fill('#request-date', '2027-02-06');
  await page.fill('#request-origin', '부산 수영구');
  await page.fill('#request-destination', '부산 해운대구');
  await page.fill('#request-sizePyeong', '18');
  await page.fill('#request-originFloor', '3');
  await page.fill('#request-destinationFloor', '12');
  await page.getByRole('checkbox', { name: '도착지 엘리베이터 있음' }).check();
  await page.getByRole('checkbox', { name: '냉장고' }).check();
  await page.getByRole('checkbox', { name: '침대' }).check();
  await page.fill('#request-notes', '토요일 오전 이사가 가능한지 알려 주세요.');
  await screenshotRequest(page, 1440);
  await at1280(page, async () => { await overflow(page, '요청서 1280'); await screenshotRequest(page, 1280); });
  const savedRequest = await page.evaluate(() => localStorage.getItem('quote3.v1'));
  await mobile.evaluate((saved) => localStorage.setItem('quote3.v1', saved), savedRequest);
  await mobile.reload();
  assert.equal(await mobile.locator('#request-sizePyeong').inputValue(), '18');
  await overflow(mobile, '요청서 390');
  await screenshotRequest(mobile, 390);
  await page.getByRole('button', { name: '요청서 복사' }).click();
  await page.waitForFunction(() => document.querySelector('#request-feedback')?.textContent.includes('복사했습니다'));
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /작업 인원/);
  await page.fill('#request-text', '직접 고친 견적 요청서');
  await page.fill('#request-sizePyeong', '20');
  assert.equal(await page.locator('#request-text').inputValue(), '직접 고친 견적 요청서');
  await page.getByRole('button', { name: '다시 만들기' }).click();
  assert.match(await page.locator('#request-text').inputValue(), /20평/);

  await page.getByRole('link', { name: '통화 비교표로 가기' }).click();
  const baseAmount = page.locator('#call-0-baseAmount');
  await baseAmount.pressSequentially('850000');
  assert.equal(await baseAmount.inputValue(), '850,000');
  assert.equal(await baseAmount.evaluate((input) => input.selectionStart), 7);
  assert.equal(await page.locator('.comparison-desktop [data-total="0"]').innerText(), '아직 없음');
  await page.fill('#call-0-additionalAmount', '150000');
  await page.fill('#call-0-crew', '4');
  await page.fill('#call-0-extras', '사다리차 사용');
  await page.fill('#call-1-baseAmount', '1100000');
  await page.locator('.comparison-desktop [data-call="noExtra"][data-slot="1"]').check();
  assert.match(await page.locator('.comparison-desktop [data-total="1"]').innerText(), /가장 낮은 금액보다 100,000원 높습니다/);
  await openConditions(page);
  await page.selectOption('#region', 'gg-ilsan');
  await page.getByRole('button', { name: '기록 있는 장 유지' }).click();
  assert.equal(await page.locator('#call-0-baseAmount').inputValue(), '850,000');
  await screenshot(page, 'compare-1440', '#compare');
  await at1280(page, async () => { await overflow(page, '비교표 1280'); await screenshot(page, 'compare-1280', '#compare'); });

  const savedComparison = await page.evaluate(() => localStorage.getItem('quote3.v1'));
  await mobile.evaluate((saved) => localStorage.setItem('quote3.v1', saved), savedComparison);
  await mobile.reload();
  await mobile.locator('.call-details').first().locator('summary').click();
  assert.equal(await mobile.locator('#call-0-baseAmount').inputValue(), '850,000');
  await overflow(mobile, '비교표 390');
  await screenshot(mobile, 'compare-390', '#compare');
  await mobile.locator('#request').evaluate((element) => element.scrollIntoView());
  await mobile.waitForFunction(() => document.querySelector('#mobile-request').hidden);
  await axe(mobile, '비교표 390');

  await page.locator('[data-compare-decide="1"]').click();
  assert.match(await page.locator('#decision-result').innerText(), /우리동네 이사로 정했습니다/);
  assert.equal(await page.locator('.decision-tape').count(), 1);
  assert.equal(await page.locator('.decision-tape').evaluate((element) => getComputedStyle(element).animationName), 'none');
  const ics = await receive(page, '#calendar-move');
  assert.match(ics.toString(), /DTSTART;VALUE=DATE:20270206/);
  assert.match(ics.toString(), /02-123-4567/);
  await assertEmptyDate(page.locator('#visit-date'), page.locator('#visit-date-hint'), '방문 날짜 선택');
  await page.fill('#visit-date', '2027-01-15');
  assert.match((await receive(page, '#calendar-visit')).toString(), /DTSTART;VALUE=DATE:20270115/);
  const png = await receive(page, '#save-image');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1080, 1350]);
  await screenshot(page, 'decision-1440', '#decision');
  await at1280(page, async () => { await overflow(page, '결정 1280'); await screenshot(page, 'decision-1280', '#decision'); });
  await page.goto(url);
  await page.waitForURL('**/#decision');
  assert.equal(await page.locator('#visit-date').inputValue(), '2027-01-15');
  assert.equal(await page.locator('#request-sizePyeong').inputValue(), '20');
  assert.equal(await page.locator('#region').inputValue(), 'gg-ilsan');

  const savedDecision = await page.evaluate(() => localStorage.getItem('quote3.v1'));
  await mobile.evaluate((saved) => localStorage.setItem('quote3.v1', saved), savedDecision);
  await mobile.goto(url);
  await mobile.waitForURL('**/#decision');
  await overflow(mobile, '결정 390');
  await screenshot(mobile, 'decision-390', '#decision');
  await screenshot(mobile, 'tape-390', '[data-card="1"]');
  await axe(mobile, '결정 390');

  const requestText = mobile.locator('#request-text');
  const copyRequest = mobile.locator('#request-form button[value="copy"]');
  const copyFeedback = mobile.locator('#request-feedback');
  const editedRequest = '직접 고친 견적 요청서입니다. '.repeat(60);
  for (const [width, height] of [[390, 844], [320, 700]]) {
    await mobile.setViewportSize({ width, height });
    assert.equal(await mobile.evaluate(() => document.documentElement.clientWidth), width);
    await assertFits(requestText);
    await copyRequest.click();
    await mobile.waitForFunction(() => document.querySelector('#request-feedback')?.textContent.includes('복사했습니다'));
    await assertFits(copyFeedback);
    await assertFits(mobile.locator('.request-copy'));

    await requestText.fill(editedRequest);
    await assertFits(requestText);
    await mobile.reload();
    await mobile.evaluate(() => document.fonts.ready);
    assert.equal(await requestText.inputValue(), editedRequest);
    await assertFits(requestText);
    await mobile.locator('#regenerate').click();
    assert.match(await requestText.inputValue(), /20평/);
    await assertFits(requestText);

    for (const [id, value, label] of [
      ['request-date', '2027-02-06', '이사 날짜 선택'],
      ['visit-date', '2027-01-15', '방문 날짜 선택'],
    ]) {
      const date = mobile.locator(`#${id}`);
      const hint = mobile.locator(`#${id}-hint`);
      assert.equal(await date.inputValue(), value, `${id} restored at ${width}px`);
      assert.deepEqual([await hint.isVisible(), await hint.textContent(), await date.inputValue()], [true, ({ '2027-02-06': '2027년 2월 6일', '2027-01-15': '2027년 1월 15일' })[value], value], `${id} restored value shows Korean date`);
      await date.fill('');
      await date.blur();
      await assertEmptyDate(date, hint, label);
      if (width === 320) await overflow(mobile, `${id} empty at ${width}px`);
      await date.focus();
      assert.deepEqual([await hint.isVisible(), await hint.textContent()], [true, label], `${id} focused date shows Korean placeholder`);
      assert.equal(await date.evaluate((input) => getComputedStyle(input).getPropertyValue('--date-edit-opacity').trim()), '0');
      await date.press('ArrowUp');
      await date.blur();
      assert.equal(await date.evaluate((input) => input.validity.badInput), true, `${id} partially entered`);
      assert.deepEqual([await hint.isVisible(), await hint.textContent()], [true, '날짜 입력 중'], `${id} partial date shows Korean incomplete text`);
      await date.fill(value);
      await date.blur();
      assert.equal(await date.inputValue(), value);
      assert.deepEqual([await hint.isVisible(), await hint.textContent(), await date.inputValue()], [true, ({ '2027-02-06': '2027년 2월 6일', '2027-01-15': '2027년 1월 15일' })[value], value], `${id} filled value shows Korean date`);
    }
  }
  await mobile.getByRole('button', { name: '결정 취소' }).click();
  assert.equal(await mobile.locator('.decision-tape').count(), 0);

  await page.goto(new URL('area/busan/', url).href);
  assert.equal(await page.locator('#region').inputValue(), 'busan');
  assert.equal(await page.locator('#keep-records').isVisible(), true);
  assert.match(await page.locator('[data-card="2"]').innerText(), /부산/);
  await page.getByRole('button', { name: '모두 새로 고르기' }).click();
  assert.equal(await page.locator('#call-0-baseAmount').inputValue(), '');
  const recovery = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const snapshotUrl = new URL('data/snapshot.json', url).href;
  let expectedAbort = false;
  const errorPage = monitor(await recovery.newPage(), {
    expectedFailure: (message) => expectedAbort && message.location().url === snapshotUrl &&
      message.text().endsWith('net::ERR_CONNECTION_RESET'),
  });
  const saved = JSON.parse(savedDecision);
  const disappeared = saved.cards.find((card) => card?.source !== 'manual' && card?.id);
  assert.ok(disappeared?.id, 'there is a saved snapshot entity');
  await errorPage.addInitScript((value) => { localStorage.setItem('quote3.v1', value); }, savedDecision);
  const routeMatcher = '**/data/snapshot.json';
  await errorPage.route(routeMatcher, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expectedAbort = true;
    await route.abort('connectionreset');
  }, { times: 1 });
  await errorPage.goto(url);
  await errorPage.getByText('최신 문의처 기록을 불러오고 있습니다.', { exact: true }).waitFor({ state: 'visible' });
  await errorPage.getByRole('button', { name: '다시 불러오기' }).waitFor({ state: 'visible' });
  assert.equal(await errorPage.locator('article[data-card]').count(), 3);
  expectedAbort = false;
  await errorPage.route(routeMatcher, async (route) => {
    const updated = structuredClone(snapshot);
    updated.weekStart = '2020-01-05';
    delete updated.entities[disappeared.id];
    await route.fulfill({ json: updated });
  });
  await errorPage.getByRole('button', { name: '다시 불러오기' }).click();
  await errorPage.getByText('이번 주 기록에는 없는 업체입니다', { exact: true }).waitFor({ state: 'attached' });
  assert.match(await errorPage.locator('[data-stale]').innerText(), /2020-01-05 주/);
  assert.ok((await errorPage.locator('article[data-card] h3').allTextContents()).includes(disappeared.name));
  await recovery.close();

  const isolated = await browser.newContext();
  const noStorage = monitor(await isolated.newPage());
  await noStorage.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('disabled', 'SecurityError'); } });
  });
  await ready(noStorage);
  assert.equal(await noStorage.locator('#storage-warning').isVisible(), true);
  await openConditions(noStorage);
  await noStorage.selectOption('#region', 'other');
  assert.match(await noStorage.locator('[data-card="2"]').innerText(), /전국 기록에서 골랐습니다/);
  await isolated.close();

  assert.deepEqual(faults, [], 'browser console, JavaScript and network');
  console.log('스모크 통과: 정적 HTML, 키보드 조작, 요청서와 비교표, 결정과 다운로드, 스냅샷 재시도, 측정 경고, 접근성');
} finally {
  await browser?.close();
  server?.kill();
}
