import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const project = fileURLToPath(new URL('../', import.meta.url));
const port = process.env.QUOTE3_STABILITY_PORT ?? '4331';
const url = process.env.QUOTE3_STABILITY_URL ?? `http://127.0.0.1:${port}/genrank-three-quotes/`;
const snapshotUrl = new URL('data/snapshot.json', url).href;
const screenshotDir = resolve(process.argv[2] ?? join(tmpdir(), 'genrank-stability-screenshots'));
const timeoutMessage = '문의처 기록을 불러오는 시간이 초과됐습니다. 다시 불러 주세요.';
const docsDir = join(project, 'docs');
const fromDocs = relative(docsDir, screenshotDir);
assert.ok(isAbsolute(fromDocs) || fromDocs === '..' || fromDocs.startsWith(`..${sep}`),
  `Screenshots must be saved outside ${docsDir}`);

const snapshot = JSON.parse(await readFile(join(project, 'data/snapshot.json'), 'utf8'));
const emptySnapshot = structuredClone(snapshot);
for (const row of [...emptySnapshot.conditions, ...emptySnapshot.regions]) {
  for (const id of Object.keys(row.mentions)) row.mentions[id] = 0;
}
const recoverySnapshot = {
  ...snapshot, fetchedAt: new Date(Date.parse(snapshot.fetchedAt) + 1000).toISOString(),
};

const viewports = [
  { width: 1440, height: 1000 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
];
const failures = [
  { name: '404', message: '문의처 기록을 불러오지 못했습니다 (HTTP 404). 다시 불러 주세요.',
    inject: (route) => route.fulfill({ status: 404 }), consoleError: /\b404\b/ },
  { name: 'invalid-json', message: '문의처 기록 파일이 손상되어 불러오지 못했습니다. 다시 불러 주세요.',
    inject: (route) => route.fulfill({ contentType: 'application/json', body: '{' }) },
  { name: 'schema', message: '문의처 기록 파일의 형식이 맞지 않습니다. 다시 불러 주세요.',
    inject: (route) => route.fulfill({ json: {} }) },
  { name: 'network', message: '문의처 기록을 불러오지 못했습니다. 네트워크 연결을 확인하고 다시 불러 주세요.',
    inject: (route) => route.abort('connectionreset'), consoleError: /net::ERR_CONNECTION_RESET/ },
];

let server;
let browser;

function monitor(page, faults, expectedConsoleError) {
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.location().url === snapshotUrl && message.text().startsWith('Failed to load resource:') &&
        expectedConsoleError?.test(message.text())) return;
    faults.push(message.text());
  });
  page.on('pageerror', (error) => faults.push(error.message));
}

async function checkOverflow(page, label) {
  await page.evaluate(() => document.fonts.ready);
  const result = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const elements = Array.from(document.querySelectorAll('body *')).filter((node) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height || node.classList.contains('visually-hidden') || node.id === 'condition-summary') return false;
      return rect.left < -1 || rect.right > viewport + 1;
    }).map((node) => node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${Array.from(node.classList).join('.')}`);
    return { width: document.scrollingElement.scrollWidth, viewport, elements };
  });
  assert.ok(result.width <= result.viewport, `${label}: horizontal overflow ${result.width} > ${result.viewport}`);
  assert.deepEqual(result.elements, [], `${label}: overflowing elements`);
}

async function capture(page, filename, selector) {
  await page.locator(selector).evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: join(screenshotDir, filename), animations: 'disabled' });
}

async function scenario(viewport, name, run, expectedConsoleError) {
  const label = `${viewport.width}px ${name}`;
  const faults = [];
  const context = await browser.newContext({
    viewport, isMobile: viewport.width < 800, hasTouch: viewport.width < 800,
    deviceScaleFactor: 1, reducedMotion: 'reduce', locale: 'ko-KR',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    monitor(page, faults, expectedConsoleError);
    await page.route((address) => /(^|\.)genrank\.com$/i.test(address.hostname) && address.pathname.startsWith('/api'),
      async (route) => {
        faults.push(`GenRank API: ${new URL(route.request().url()).pathname}`);
        await route.abort();
      });
    await run(page, label);
    await checkOverflow(page, label);
    assert.deepEqual(faults, [], `${label}: browser console and page errors`);
    console.log(`smoke-stability-states passed: ${label}`);
  } finally {
    await context.close();
  }
}

async function checkError(page, text) {
  await page.locator('#snapshot-status').waitFor({ state: 'visible' });
  await page.locator('#snapshot-message').getByText(text, { exact: true }).waitFor({ state: 'visible' });
  const retry = page.getByRole('button', { name: '다시 불러오기', exact: true });
  await retry.waitFor({ state: 'visible' });
  await page.locator('#snapshot-slow-notice').waitFor({ state: 'hidden' });
  return retry;
}

async function checkRecovery(page) {
  await page.waitForFunction((fetchedAt) => document.querySelector('[data-fetched-at]')?.dateTime === fetchedAt,
    recoverySnapshot.fetchedAt);
  await page.locator('#snapshot-status').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#snapshot-retry').isVisible(), false);
  assert.equal(await page.locator('#snapshot-slow-notice').isVisible(), false);
  await page.locator('#sheet-stack .sheet-actions [data-action="replace"]').first().waitFor({ state: 'visible' });
}

async function holdResponse(page, data) {
  const release = Promise.withResolvers();
  await page.route(snapshotUrl, async (route) => {
    await Promise.all([release.promise, delay(3200)]);
    await route.fulfill({ json: data });
  }, { times: 1 });
  return release.resolve;
}

async function checkSlowNotice(page) {
  const slow = page.locator('#snapshot-slow-notice');
  await page.getByText('최신 문의처 기록을 불러오고 있습니다.', { exact: true }).waitFor({ state: 'visible' });
  assert.equal(await slow.isVisible(), false, 'slow notice hidden during initial loading');
  await slow.waitFor({ state: 'visible' });
  assert.equal(await slow.getAttribute('role'), 'status');
  assert.match(await slow.innerText(), /평소보다 오래 걸리고 있습니다.*계속 진행할 수 있습니다/);
  assert.equal(await page.locator('#snapshot-status + #snapshot-slow-notice').count(), 1);
}

async function holdSnapshotBody(page) {
  await page.addInitScript(({ snapshotUrl, body }) => {
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      if (new URL(input, document.baseURI).href !== snapshotUrl) return fetch(input, init);
      const { signal } = init;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(body.slice(0, 32)));
          performance.mark('snapshot-partial-body');
          signal.addEventListener('abort', () => {
            performance.mark('snapshot-body-abort');
            controller.error(signal.reason);
          }, { once: true });
        },
      });
      const response = new Response(stream, { headers: { 'Content-Type': 'application/json' } });
      const json = response.json.bind(response);
      response.json = async () => {
        performance.mark('snapshot-body-read');
        try {
          return await json();
        } catch (error) {
          if (signal.aborted) performance.mark('snapshot-body-read-aborted');
          throw error;
        }
      };
      return Promise.resolve(response);
    };
  }, { snapshotUrl, body: JSON.stringify(recoverySnapshot) });
}

try {
  if (!process.env.QUOTE3_STABILITY_URL) {
    process.env.ASTRO_TELEMETRY_DISABLED = '1';
    const { preview } = await import('astro');
    server = await preview({ root: project, server: { host: '127.0.0.1', port: Number(port) } });
    // Astro's reported port is the configured value. Read the listening socket's port.
    const address = server.server?.address();
    assert.equal(address?.port, Number(port),
      `Astro preview requested port ${port} but bound to ${address?.port ?? 'an unknown port'}. Set QUOTE3_STABILITY_PORT to a free port.`);
    const response = await fetch(url);
    assert.ok(response.ok, `Astro preview returned HTTP ${response.status} for ${url}`);
    await response.body?.cancel();
  }

  await mkdir(screenshotDir, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.GENRANK_TEST_CHROMIUM });

  for (const viewport of viewports) {
    await scenario(viewport, 'normal snapshot', async (page) => {
      await page.route(snapshotUrl, (route) => route.fulfill({ json: recoverySnapshot }));
      await page.goto(url);
      await checkRecovery(page);
      assert.equal(await page.locator('#empty-result-notice').isVisible(), false);
    });

    await scenario(viewport, 'empty snapshot, manual entry, and cleared conditions', async (page, label) => {
      await page.route(snapshotUrl, (route) => route.fulfill({ json: emptySnapshot }));
      await page.goto(url);
      const notice = page.locator('#empty-result-notice');
      await notice.waitFor({ state: 'visible' });
      assert.equal(await notice.getAttribute('role'), 'status');
      assert.equal(await page.locator('#empty-result-notice + #sheet-stack').count(), 1);
      assert.deepEqual(await page.locator('#sheet-stack article.quote-sheet h3').allTextContents(), Array(3).fill('비어 있는 장'));
      assert.doesNotMatch(await notice.innerText(), /지역 선택 안 함|중개 앱 빼기/);
      if (!(await page.locator('#condition-details').evaluate((el) => el.open))) {
        await page.locator('#condition-summary').click();
      }
      await page.selectOption('#region', emptySnapshot.regions[0].slug);
      await page.locator('input[name="platforms"]').check();
      assert.match(await notice.innerText(), /지역 선택 안 함.*중개 앱 빼기.*직접 넣기/);
      await checkOverflow(page, label);
      await capture(page, `empty-${viewport.width}.png`, '#empty-result-notice');

      const firstSheet = page.locator('#sheet-stack article.quote-sheet').first();
      await firstSheet.getByRole('button', { name: '직접 넣기', exact: true }).click();
      await firstSheet.getByLabel('업체 이름').fill('테스트 이사업체');
      await firstSheet.getByRole('button', { name: '넣기', exact: true }).click();
      await firstSheet.locator('h3').getByText('테스트 이사업체', { exact: true }).waitFor({ state: 'visible' });
      await notice.waitFor({ state: 'hidden' });

      for (const input of await page.locator('input[name="condition"]:checked').all()) await input.uncheck();
      await page.locator('#sheet-stack .empty-sheet').waitFor({ state: 'visible' });
      assert.equal(await notice.isVisible(), false);
    });

    await scenario(viewport, 'slow response then success', async (page, label) => {
      await page.addInitScript((snapshotUrl) => {
        const fetch = window.fetch;
        window.fetch = async (input, init) => {
          const response = await fetch(input, init);
          if (new URL(input, document.baseURI).href === snapshotUrl) {
            response.clone = () => new Response(new ReadableStream());
          }
          return response;
        };
      }, snapshotUrl);
      const release = await holdResponse(page, recoverySnapshot);
      try {
        await page.goto(url);
        await checkSlowNotice(page);
        await checkOverflow(page, label);
        await capture(page, `slow-${viewport.width}.png`, '#snapshot-slow-notice');
      } finally {
        release();
      }
      await checkRecovery(page);
    });

    await scenario(viewport, '8-second timeout and slow retry', async (page, label) => {
      const release = Promise.withResolvers();
      let started;
      await page.route(snapshotUrl, async (route) => {
        started = performance.now();
        await release.promise;
        await route.abort();
      }, { times: 1 });
      let retry;
      try {
        const failed = page.waitForEvent('requestfailed', (request) => request.url() === snapshotUrl);
        await page.goto(url);
        await checkSlowNotice(page);
        const request = await failed;
        assert.equal(request.failure()?.errorText, 'net::ERR_ABORTED');
        assert.ok(performance.now() - started >= 7700, 'snapshot aborted after the app timeout');
        retry = await checkError(page, timeoutMessage);
        await checkOverflow(page, label);
      } finally {
        release.resolve();
      }

      const releaseRetry = await holdResponse(page, recoverySnapshot);
      try {
        await retry.click();
        await checkSlowNotice(page);
      } finally {
        releaseRetry();
      }
      await checkRecovery(page);
    }, /net::ERR_ABORTED/);

    await scenario(viewport, '8-second timeout while reading a partial body', async (page) => {
      await holdSnapshotBody(page);
      await page.goto(url);
      await checkSlowNotice(page);
      await checkError(page, timeoutMessage);
      const [partial, read, abort, readAborted] = await page.evaluate(() =>
        ['snapshot-partial-body', 'snapshot-body-read', 'snapshot-body-abort', 'snapshot-body-read-aborted'].map((name) =>
          performance.getEntriesByName(name)[0]?.startTime));
      assert.ok(partial <= read && read < abort && abort <= readAborted, 'app body read started before the timeout and rejected on abort');
      assert.ok(abort - partial >= 7700, 'snapshot body aborted after the app timeout');
    });

    for (const failure of failures) {
      await scenario(viewport, `${failure.name} error then retry`, async (page, label) => {
        await page.route(snapshotUrl, (route) => route.fulfill({ json: recoverySnapshot }));
        await page.route(snapshotUrl, failure.inject, { times: 1 });
        await page.goto(url);
        const retry = await checkError(page, failure.message);
        await checkOverflow(page, label);
        await capture(page, `error-${failure.name}-${viewport.width}.png`, '#snapshot-status');
        await retry.click();
        await checkRecovery(page);
      }, failure.consoleError);
    }
  }
  console.log(`Stability screenshots saved to: ${screenshotDir}`);
} finally {
  await browser?.close();
  await server?.stop();
}

const regression = spawnSync(process.execPath, ['--test', join(project, 'scripts/test-stability-p3.mjs')], {
  stdio: 'inherit',
});
if (regression.error) throw regression.error;
assert.equal(regression.status, 0, 'P3 stability regression tests failed');
