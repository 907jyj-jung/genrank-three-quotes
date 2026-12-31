import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

// Run against a fresh Astro build with `node --test scripts/test-stability-p3.mjs`.
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const url = 'https://genrank.test/genrank-three-quotes/';
const snapshotUrl = new URL('data/snapshot.json', url).href;
const schemaMessage = '문의처 기록 파일의 형식이 맞지 않습니다. 다시 불러 주세요.';
const loadingMessage = '최신 문의처 기록을 불러오고 있습니다.';

const readJson = async (name) => JSON.parse(await readFile(join(root, 'data', name), 'utf8'));
const builtSnapshot = await readJson('snapshot.json');
const weeklyDiff = await readJson('weekly-diff.json');
const withLaterTimestamp = (seconds) => ({
  ...builtSnapshot,
  fetchedAt: new Date(Date.parse(builtSnapshot.fetchedAt) + seconds * 1000).toISOString(),
});
const changedSnapshot = withLaterTimestamp(1);
const recoverySnapshot = withLaterTimestamp(2);

let profile;
let browser;
let page;
let pageErrors;

before(async () => {
  await readFile(join(dist, 'index.html'));
  const cache = join(root, '.astro');
  await mkdir(cache, { recursive: true });
  profile = await mkdtemp(join(cache, 'p3-browser-'));
  browser = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.GENRANK_TEST_CHROMIUM,
    artifactsDir: profile,
    downloadsPath: profile,
    serviceWorkers: 'block',
  });
  // Fulfill every allowed request from the build or fixtures. Nothing goes to the network.
  await browser.route('**/*', async (route) => {
    const address = route.request().url();
    if (address === url) return route.fulfill({ path: join(dist, 'index.html') });
    if (address === new URL('data/weekly-diff.json', url).href) return route.fulfill({ json: weeklyDiff });
    if (address === snapshotUrl) return route.fulfill({ json: recoverySnapshot });
    const asset = address.startsWith(url) && address.slice(url.length);
    if (asset && /^_astro\/[\w.-]+\.[a-z0-9]+$/i.test(asset)) return route.fulfill({ path: join(dist, asset) });
    return route.abort();
  });
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
});

beforeEach(async () => {
  page = await browser.newPage();
  page.setDefaultTimeout(5000);
  pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
});

afterEach(async () => { await page?.close(); });

const retry = () => page.locator('#snapshot-retry');
const message = () => page.locator('#snapshot-message');
const firstSnapshot = (handler) => page.route(snapshotUrl, handler, { times: 1 });

async function expectRecovery() {
  await page.waitForFunction((fetchedAt) => document.querySelector('[data-fetched-at]')?.dateTime === fetchedAt,
    recoverySnapshot.fetchedAt);
  await page.locator('#snapshot-status').waitFor({ state: 'hidden' });
  assert.equal(await retry().isVisible(), false);
}

test('[P3-1] a snapshot render failure shows a general error and allows retry', async () => {
  await firstSnapshot(async (route) => {
    // The initial render has finished when the app makes its first snapshot request.
    await page.evaluate(() => {
      const stack = document.querySelector('#sheet-stack');
      const innerHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      Object.defineProperty(stack, 'innerHTML', {
        configurable: true,
        set() {
          delete this.innerHTML;
          window.testRenderFaults = (window.testRenderFaults ?? 0) + 1;
          throw new Error('injected sheet render failure');
        },
        get() { return innerHTML.get.call(this); },
      });
    });
    await route.fulfill({ json: changedSnapshot });
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await retry().waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.testRenderFaults), 1);
  const errorText = await message().innerText();

  await retry().click();
  await expectRecovery();
  assert.ok(errorText.trim(), 'a render failure should display a message');
  assert.doesNotMatch(errorText, /형식이 맞지 않습니다/);
});

test('[P3-1] an invalid snapshot still shows the schema error', async () => {
  await firstSnapshot((route) => route.fulfill({ json: {} }));
  await page.goto(url, { waitUntil: 'networkidle' });
  await retry().waitFor({ state: 'visible' });
  assert.equal(await message().innerText(), schemaMessage);
});

const failures = [
  ['network', (route) => route.abort('connectionreset'),
    '문의처 기록을 불러오지 못했습니다. 네트워크 연결을 확인하고 다시 불러 주세요.'],
  ['HTTP 404', (route) => route.fulfill({ status: 404 }),
    '문의처 기록을 불러오지 못했습니다 (HTTP 404). 다시 불러 주세요.'],
  ['invalid JSON', (route) => route.fulfill({ contentType: 'application/json', body: '{' }),
    '문의처 기록 파일이 손상되어 불러오지 못했습니다. 다시 불러 주세요.'],
  ['invalid schema', (route) => route.fulfill({ json: {} }), schemaMessage],
  // Leave the request pending so the app's AbortController triggers the timeout.
  ['timeout', () => {}, '문의처 기록을 불러오는 시간이 초과됐습니다. 다시 불러 주세요.'],
];

for (const [name, respond, expected] of failures) {
  test(`[P3-2] ${name} writes only the final error to the snapshot live region`, async () => {
    await page.addInitScript(() => {
      window.testStatusWrites = [];
      // Keep each added text node so two writes in one observer batch are both counted.
      new MutationObserver((records) => {
        for (const { target, addedNodes } of records) {
          if (target.id !== 'snapshot-message' || !target.closest('#snapshot-status')) continue;
          const text = Array.from(addedNodes, (node) => node.textContent).join('').trim();
          if (text) window.testStatusWrites.push(text);
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await firstSnapshot(respond);
    await page.goto(url);
    await retry().waitFor({ state: 'visible', timeout: 12000 });
    await page.waitForFunction((expected) => document.querySelector('#snapshot-message')?.textContent === expected,
      expected);
    const status = page.locator('#snapshot-status');
    assert.equal(await status.getAttribute('role'), 'status');
    assert.equal(await status.getAttribute('aria-live'), 'polite');
    const writes = await page.evaluate(() => window.testStatusWrites);
    assert.deepEqual(writes.filter((text) => text !== loadingMessage), [expected]);
  });
}

for (const fault of ['connection listener', 'fetch assignment', 'MutationObserver constructor']) {
  test(`[P3-3] ${fault} failure leaves the original fetch usable without a page error`, async () => {
    await page.addInitScript((fault) => {
      let startingSnapshotFetch = false;
      const fetch = window.fetch;
      const originalFetch = function (input, init) {
        if (new URL(input, document.baseURI).pathname.endsWith('/data/snapshot.json')) {
          startingSnapshotFetch = true;
          queueMicrotask(() => { startingSnapshotFetch = false; });
        }
        return fetch.call(this, input, init);
      };
      const fail = () => {
        window.testObserverFault = fault;
        throw new Error(`injected ${fault} failure`);
      };
      window.testOriginalFetch = window.fetch = originalFetch;
      if (fault === 'connection listener') {
        const addEventListener = document.addEventListener;
        document.addEventListener = function (type, ...args) {
          if (type === 'genrank:snapshot-observer') fail();
          return addEventListener.call(this, type, ...args);
        };
      } else if (fault === 'fetch assignment') {
        Object.defineProperty(window, 'fetch', {
          configurable: true,
          get: () => originalFetch,
          set(value) { if (value !== originalFetch) fail(); },
        });
      } else {
        window.MutationObserver = class extends MutationObserver {
          constructor(callback) {
            if (startingSnapshotFetch) fail();
            super(callback);
          }
        };
      }
    }, fault);
    await page.goto(url, { waitUntil: 'networkidle' });
    await expectRecovery();
    assert.deepEqual(pageErrors, []);
    // A future implementation may no longer need to install this instrumentation.
    assert.equal(await page.evaluate(() => !window.testObserverFault || window.fetch === window.testOriginalFetch), true);
  });
}

test('[P3-3] a failed dynamic stability import leaves no unhandled rejection', async () => {
  let blockedImport = false;
  await page.route(/\/_astro\/stability-states\.[\w-]+\.js$/, async (route) => {
    const asset = route.request().url().slice(url.length);
    const source = await readFile(join(dist, asset), 'utf8');
    // The app also imports a shared chunk with the same filename prefix.
    if (!source.includes('genrank:snapshot-observer')) return route.fallback();
    blockedImport = true;
    await route.abort();
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  await expectRecovery();
  assert.equal(blockedImport, true);
  assert.deepEqual(pageErrors, []);
});

for (const moveFocus of [false, true]) {
  const name = moveFocus ? 'preserves focus moved during retry' : 'focuses the workspace heading';
  test(`[P3-4] successful keyboard retry ${name}`, async () => {
    await firstSnapshot((route) => route.fulfill({ status: 404 }));
    await page.goto(url);
    await retry().waitFor({ state: 'visible' });

    const release = Promise.withResolvers();
    await firstSnapshot(async (route) => {
      await release.promise;
      await route.fulfill({ json: recoverySnapshot });
    });
    try {
      await retry().focus();
      await Promise.all([page.waitForRequest(snapshotUrl), page.keyboard.press('Enter')]);
      assert.equal(await retry().isVisible(), false);
      assert.equal(await retry().getAttribute('aria-disabled'), null);
      if (moveFocus) await page.locator('.wordmark').focus();
    } finally {
      release.resolve();
    }
    await expectRecovery();
    const focus = await page.evaluate(() => ({
      tag: document.activeElement.tagName,
      heading: document.activeElement.matches('[data-workspace] h1'),
      tabIndex: document.activeElement.getAttribute('tabindex'),
      wordmark: document.activeElement.matches('.wordmark'),
    }));
    if (moveFocus) {
      assert.equal(focus.wordmark, true, `focus should stay on the site link; received ${focus.tag}`);
    } else {
      assert.equal(focus.heading, true, `focus should move to the workspace h1; received ${focus.tag}`);
      assert.equal(focus.tabIndex, '-1');
    }
  });
}
