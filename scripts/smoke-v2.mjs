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
  const astroBin = resolve(project, 'node_modules/astro/astro.js');
  server = spawn(process.execPath, [astroBin, 'preview', '--host', '127.0.0.1', '--port', port], {
    cwd: project,
    stdio: ['ignore', 'pipe', 'pipe'],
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
  const defaultSlug = 'logistics-moving-transactional-small-moving';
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
      assert.deepEqual([...textOnly.matchAll(/<h3\b[^>]*\bid="sheet-name-\d"[^>]*>([^<]+)<\/h3>/g)].map((m) => m[1]), ['짐싸', '국가대표로지스', '로젠 이사'], 'Homepage HTML must show the small-moving sheets');
      assert.ok(textOnly.includes('원룸·소형 이사 AI 언급 61건 중 51건(83.6%)이 중개 앱입니다.'), 'Homepage HTML must show the small-moving insight');
      assert.ok(!textOnly.includes('id="evidence-region-line"'), 'Homepage HTML must keep no default region');
      const staticDefinition = '겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)';
      assert.equal(textOnly.split(staticDefinition).length - 1, 1, 'Homepage HTML must contain the overlap definition once');
      const methodMatch = textOnly.match(/<div class="home-method">([\s\S]*?)<\/div>/);
      assert.ok(methodMatch, 'Homepage HTML must render .home-method');
      assert.match(
        methodMatch[1],
        new RegExp(`<p>어떤 이사인지 고르면 겹침이 적은 문의처 세 곳을 골라 드립니다\\.</p>\\s*<p class="small overlap-description">${staticDefinition.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</p>\\s*<p class="small weekly-refresh-note">다음 주 새 기록이 나오면 세 장이 바뀔 수 있어요</p>`),
        'Homepage HTML must retain description, overlap definition, and weekly refresh note in .home-method',
      );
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
  assert.equal(await page.locator('#region').inputValue(), '', `${label}: default region must remain unselected`);
  assert.deepEqual(await page.locator('.quote-sheet h3').allTextContents(), ['짐싸', '국가대표로지스', '로젠 이사'], `${label}: default sheets`);
  assert.equal(await page.locator('#evidence-condition-line').textContent(), '원룸·소형 이사 AI 언급 61건 중 51건(83.6%)이 중개 앱입니다.', `${label}: default insight`);

  const placement = await page.evaluate(() => {
    const definition = '겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)';
    const def = document.querySelector('.home-method > .overlap-description');
    const first = document.querySelector('.quote-sheet').getBoundingClientRect();
    const dock = document.querySelector('#mobile-request');
    return {
      count: (document.body.textContent ?? '').split(definition).length - 1,
      text: def?.textContent,
      fontSize: def ? parseFloat(getComputedStyle(def).fontSize) : 0,
      visible: !!def && def.getBoundingClientRect().height > 0,
      firstTop: first.top,
      dockTop: dock && getComputedStyle(dock).display !== 'none' && !dock.hidden ? dock.getBoundingClientRect().top : innerHeight,
    };
  });
  assert.equal(placement.count, 1, label + ': overlap definition must appear once');
  assert.equal(placement.text, '겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)');
  assert.ok(placement.visible && placement.fontSize >= 12, label + ': overlap definition visibility and size');
  console.log(label + ': definition placement ' + JSON.stringify(placement));
  if (width === 390) assert.ok(placement.firstTop < placement.dockTop, '390x844: first quote sheet is covered by the bottom dock');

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
  const stamp = page.locator('#raw-compare-stamp');
  assert.equal(await stamp.count(), 1);
  const stampVisual = stamp.locator('[aria-hidden="true"]');
  assert.equal(await stampVisual.textContent(), '중개 앱 3/3 · 겹침 51.7% → 4.0%', `${label}: stamp text`);
  assert.equal(await stamp.locator('.visually-hidden').textContent(), '중개 앱 3곳 중 3곳, 겹침 51.7%에서 4.0%로');
  assert.ok((await stamp.ariaSnapshot()).includes('중개 앱 3곳 중 3곳, 겹침 51.7%에서 4.0%로'));
  assert.equal(await page.locator('.home-method > .overlap-description').innerText(), '겹침: 두 곳이 같은 AI 답변에 함께 나온 비율(덜 나온 곳 기준, 세 짝 평균)');
  await stamp.evaluate(async (el) => { await Promise.all(el.getAnimations().map((a) => a.finished)); });
  const stampBox = await stamp.evaluate((el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const panel = el.closest('#raw-compare-panel').getBoundingClientRect();
    return { font: s.fontFamily, size: s.fontSize, left: r.left, right: r.right, panelLeft: panel.left, panelRight: panel.right, width: el.getBoundingClientRect().width, matrix: s.transform };
  });
  assert.match(stampBox.font, /Do Hyeon/);
  assert.equal(stampBox.size, '13px');
  const angle = await stamp.evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return Math.atan2(m.b, m.a) * 180 / Math.PI; });
  assert.ok(Math.abs(angle + 2) < 0.01, `${label}: stamp rotation ${angle}`);
  assert.ok(stampBox.left >= stampBox.panelLeft && stampBox.right <= stampBox.panelRight, `${label}: stamp outside panel ${JSON.stringify(stampBox)}`);
  assert.ok(await page.locator('.home-method > .overlap-description').evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 12);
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
    // Switch away from the default small-moving condition, then back
    await page.locator('input[name="condition"][value="logistics-moving-transactional-small-moving"]').uncheck();
    await page.locator('input[name="condition"][value="logistics-moving-transactional-packing-moving"]').check();
    assert.equal(await stampVisual.textContent(), '중개 앱 1/3 · 겹침 75.2% → 61.0%', `${label}: stamp updates with condition`);
    assert.equal(await stamp.locator('.visually-hidden').textContent(), '중개 앱 3곳 중 1곳, 겹침 75.2%에서 61.0%로');
    await rawBtn.click();
    await checkLayoutMetrics(page, `${label} changed condition raw-open`);
    await rawBtn.click();
    const packingText = await page.locator('#evidence-condition-line').textContent();
    assert.equal(packingText, '포장이사, 가격 우선 AI 언급 74건 중 47건(63.5%)이 중개 앱입니다.', `${label}: changing condition updates the insight`);
    await page.locator('input[name="condition"][value="logistics-moving-transactional-packing-moving"]').uncheck();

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
    assert.deepEqual([...new Set(await page.locator('[data-region-insight]').evaluateAll((els) => els.map((el) => el.getAttribute('data-region-insight'))))], ['gangneung'], `${label}: only Gangneung region insights`);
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
    assert.equal(await page.locator('[data-region-insight]').count(), 0, `${label}: region insight attributes remain after clearing region`);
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

    if (!(await page.locator('#condition-details').evaluate((el) => el.open))) {
      await page.locator('#condition-summary').click();
    }
    await defaultCondition.uncheck();
    await page.locator('input[name="condition"][value="' + savedValue + '"]').check();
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

async function checkCalendarRecheck() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', acceptDownloads: true });
  try {
    const page = monitor(await context.newPage());
    await page.clock.setFixedTime(new Date('2026-12-31T03:00:00Z'));
    await ready(page);
    await page.locator('[data-card="0"] [data-action="decide"]').click();
    const box = page.locator('#calendar-recheck');
    const reason = page.locator('#calendar-recheck-reason');
    const setDate = async (value) => {
      await page.locator('#request-date').evaluate((input, date) => {
        input.value = date;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };
    const download = async () => {
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#calendar-move').evaluate((button) => button.click())]);
      return await readFile(await file.path(), 'utf8');
    };
    await setDate('2027-01-15');
    assert.equal(await box.isEnabled(), true, '15 days away allows recheck reminder');
    assert.equal(await reason.isHidden(), true);
    await box.check();
    assert.match(await download(), /DTSTART;VALUE=DATE:20270101/, 'Future recheck reminder is included');

    await setDate('2027-01-14');
    assert.equal(await box.isDisabled(), true, '14 days away disables recheck reminder');
    assert.equal(await box.isChecked(), false);
    assert.equal(await reason.isVisible(), true, 'Reason is visible');
    assert.equal(await reason.innerText(), '이사일이 2주 안쪽이라 재확인 일정을 넣을 수 없어요');
    assert.equal(await box.getAttribute('aria-describedby'), 'calendar-recheck-reason');
    assert.ok(await reason.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 12);
    await box.evaluate((input) => { input.checked = true; });
    assert.ok(!(await download()).includes('-recheck'), 'No past recheck reminder is emitted');

    await setDate('2027-01-15');
    assert.equal(await box.isEnabled(), true, 'Later date re-enables recheck reminder');
    assert.equal(await reason.isHidden(), true);
    console.log('smoke-v2 calendar recheck passed');
  } finally {
    await context.close();
  }
}

async function checkStampAnimation() {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ viewport: { width: 320, height: 700 }, reducedMotion });
    try {
      const page = monitor(await context.newPage());
      await ready(page);
      const stamp = page.locator('#raw-compare-stamp');
      for (let opening = 0; opening < 2; opening++) {
        const state = await page.evaluate(() => {
          document.querySelector('#raw-compare-toggle').click();
          const el = document.querySelector('#raw-compare-stamp');
          const animations = el.getAnimations();
          const style = getComputedStyle(el);
          const start = { transform: style.transform, opacity: Number(style.opacity) };
          for (const a of animations) { a.pause(); a.currentTime = 0; }
          const r = el.getBoundingClientRect();
          const result = {
            name: style.animationName,
            duration: style.animationDuration,
            count: animations.length,
            start: { transform: getComputedStyle(el).transform, opacity: Number(getComputedStyle(el).opacity), initial: start },
            left: r.left, right: r.right,
            scrollWidth: document.scrollingElement.scrollWidth,
            viewport: document.documentElement.clientWidth,
          };
          for (const a of animations) a.finish();
          return result;
        });
        if (reducedMotion === 'reduce') {
          assert.equal(state.name, 'none');
          assert.equal(state.count, 0);
          assert.equal(state.start.opacity, 1);
        } else {
          assert.equal(state.name, 'stamp-press');
          assert.equal(state.duration, '0.3s');
          assert.equal(state.count, 1);
          assert.equal(state.start.opacity, 0);
        }
        assert.ok(state.scrollWidth <= state.viewport && state.left >= 0 && state.right <= state.viewport, JSON.stringify(state));
        const end = await stamp.evaluate((el) => { const s = getComputedStyle(el); const m = new DOMMatrix(s.transform); return { opacity: s.opacity, angle: Math.atan2(m.b, m.a) * 180 / Math.PI }; });
        assert.equal(end.opacity, '1');
        assert.ok(Math.abs(end.angle + 2) < 0.01);
        await page.locator('#raw-compare-toggle').click();
      }
    } finally {
      await context.close();
    }
  }
  console.log('smoke-v2 stamp animation and reduced motion passed');
}

async function checkHomeRegionAriaSync() {
  for (const [width, height] of [[390, 700], [320, 700], [1440, 900]]) {
    const label = `home-region-aria ${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height } });
    try {
      const page = monitor(await context.newPage());
      await ready(page);

      const readState = () => page.evaluate(() => {
        const details = document.querySelector('#condition-details');
        const button = document.querySelector('#home-box-side-region');
        return {
          open: details.open,
          aria: button.getAttribute('aria-expanded'),
          activeId: document.activeElement?.id ?? null,
        };
      });
      const assertSynced = async (expectedOpen, step, expectedFocusId) => {
        const state = await readState();
        assert.equal(state.open, expectedOpen, `${label} (${step}): details.open mismatch`);
        assert.equal(state.aria, String(state.open), `${label} (${step}): aria-expanded=${state.aria} != details.open=${state.open}`);
        if (expectedFocusId !== undefined) {
          assert.equal(state.activeId, expectedFocusId, `${label} (${step}): activeElement=${state.activeId} != ${expectedFocusId}`);
        }
      };

      // Initial state
      await assertSynced(false, 'initial');

      // Synchronous JS click open and second click close (0ms, before microtasks/macrotasks)
      const syncClick = await page.evaluate(() => {
        const details = document.querySelector('#condition-details');
        const button = document.querySelector('#home-box-side-region');
        button.click();
        const opened = {
          open: details.open,
          aria: button.getAttribute('aria-expanded'),
          activeId: document.activeElement?.id ?? null,
        };
        button.click();
        const closed = {
          open: details.open,
          aria: button.getAttribute('aria-expanded'),
          activeId: document.activeElement?.id ?? null,
        };
        return { opened, closed };
      });
      assert.equal(syncClick.opened.open, true, `${label} (sync click open): details should open`);
      assert.equal(syncClick.opened.aria, 'true', `${label} (sync click open): aria-expanded must update synchronously`);
      assert.equal(syncClick.opened.activeId, 'region', `${label} (sync click open): focus should move to #region`);
      assert.equal(syncClick.closed.open, false, `${label} (sync click close): details should close`);
      assert.equal(syncClick.closed.aria, 'false', `${label} (sync click close): aria-expanded must update synchronously`);
      assert.equal(syncClick.closed.activeId, 'home-box-side-region', `${label} (sync click close): focus should stay on button`);

      // Reload and test real click + immediate region change without waiting 400ms
      await ready(page);
      await assertSynced(false, 'reloaded');
      await page.locator('#home-box-side-region').click();
      await assertSynced(true, 'immediately after home-box-side-region click', 'region');

      await page.locator('#region').selectOption('gangneung');
      await assertSynced(true, 'immediately after selecting region');

      // Clicking #home-box-side-region again while open closes panel and keeps focus on button
      await page.locator('#home-box-side-region').click();
      await assertSynced(false, 'immediately after second home-box-side-region click to close', 'home-box-side-region');

      // Desktop <-> mobile transition after closing via button keeps closed state synced
      const otherWidth = width >= 800 ? 390 : 1440;
      await page.setViewportSize({ width: otherWidth, height });
      await assertSynced(false, `viewport switch to ${otherWidth} after button close`);
      await page.setViewportSize({ width, height });
      await assertSynced(false, `viewport switch back to ${width} after button close`);

      // Re-open via button, then close via summary
      await page.locator('#home-box-side-region').click();
      await assertSynced(true, 'immediately after home-box-side-region re-open', 'region');

      // Close and re-open via summary
      await page.locator('#condition-summary').click();
      await assertSynced(false, 'immediately after summary close');

      // Desktop <-> mobile transition while closed
      await page.setViewportSize({ width: otherWidth, height });
      await assertSynced(false, `viewport switch to ${otherWidth} while closed`);
      await page.setViewportSize({ width, height });
      await assertSynced(false, `viewport switch back to ${width} while closed`);

      // Re-open via summary and check desktop <-> mobile transition while open
      await page.locator('#condition-summary').click();
      await assertSynced(true, 'immediately after summary open');

      await page.setViewportSize({ width: otherWidth, height });
      await assertSynced(true, `viewport switch to ${otherWidth} while open`);
      await page.setViewportSize({ width, height });
      await assertSynced(true, `viewport switch back to ${width} while open`);

      // Close summary-opened panel via #home-box-side-region button and check viewport transitions
      await page.locator('#home-box-side-region').click();
      await assertSynced(false, 'closing summary-opened panel via home-box-side-region', 'home-box-side-region');
      await page.setViewportSize({ width: otherWidth, height });
      await assertSynced(false, `viewport switch to ${otherWidth} after closing summary-opened panel`);
      await page.setViewportSize({ width, height });
      await assertSynced(false, `viewport switch back to ${width} after closing summary-opened panel`);

      // Re-open via summary, close via summary, then re-open via home region button and select another region
      await page.locator('#condition-summary').click();
      await assertSynced(true, 'second summary open');
      await page.locator('#condition-summary').click();
      await assertSynced(false, 'after second summary close');
      await page.locator('#home-box-side-region').click();
      await assertSynced(true, 'after second home-box-side-region click', 'region');
      await page.locator('#region').selectOption('busan');
      await assertSynced(true, 'after selecting busan');

      // Keyboard toggle (Enter and Space) while open and closed
      const button = page.locator('#home-box-side-region');
      await button.focus();
      await page.keyboard.press('Enter');
      await assertSynced(false, 'keyboard Enter close', 'home-box-side-region');
      await page.keyboard.press('Enter');
      await assertSynced(true, 'keyboard Enter open', 'region');

      await button.focus();
      await page.keyboard.press('Space');
      await assertSynced(false, 'keyboard Space close', 'home-box-side-region');
      await page.keyboard.press('Space');
      await assertSynced(true, 'keyboard Space open', 'region');
      await button.focus();
      await page.keyboard.press('Space');
      await assertSynced(false, 'keyboard Space final close', 'home-box-side-region');
    } finally {
      await context.close();
    }
  }
  console.log('smoke-v2 home region aria-expanded sync passed');
}

try {
  await checkStaticHtmlAndBannedWords();
  if (shouldCapture) await mkdir(captureDir, { recursive: true });
  await startServer();
  browser = await chromium.launch({ headless: true });
  await runViewport(1440, 900, '1440x900', shouldCapture);
  await runViewport(390, 844, '390x844', shouldCapture);
  await runViewport(320, 700, '320x700', false);
  await checkHomeRegionAriaSync();
  await checkRestoredSelectionAndEmptySheets();
  await checkCalendarRecheck();
  await checkStampAnimation();
  assert.equal(faults.length, 0, `Browser console/page errors: ${faults.join('; ')}`);
  console.log('ALL smoke-v2 checks passed!');
} finally {
  if (browser) await browser.close();
  if (server) server.kill();
}
