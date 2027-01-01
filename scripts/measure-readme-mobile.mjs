import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import axe from 'axe-core';
import { chromium } from 'playwright-core';

const base = new URL(process.env.MEASURE_BASE ?? 'http://127.0.0.1:4321/genrank-three-quotes/');
const viewport = { width: 390, height: 844 };
const paths = ['', 'area/suncheon/', 'method/'];
const require = createRequire(import.meta.url);
const docs = new URL('../docs/', import.meta.url);
const temporary = new URL('../node_modules/.cache/readme-mobile/', import.meta.url);
await mkdir(temporary, { recursive: true });
process.env.TMP = process.env.TEMP = fileURLToPath(temporary);
const chromePath = process.env.CHROME_PATH?.trim() || process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
});

async function openPage(page, path) {
  const url = new URL(path, base);
  const response = await page.goto(url.href, { waitUntil: 'networkidle' });
  if (!response?.ok() || page.url() !== url.href) {
    throw new Error(`Could not load ${url.href}: ${response?.status()} ${page.url()}`);
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function measureHome(page) {
  const network = await page.context().newCDPSession(page);
  await network.send('Network.enable');
  await network.send('Network.setCacheDisabled', { cacheDisabled: true });
  const requests = new Map();
  network.on('Network.requestWillBeSent', ({ requestId, request, type }) => {
    requests.set(requestId, { path: request.url, type, bodyBytes: 0 });
  });
  network.on('Network.responseReceived', ({ requestId, response, type }) => {
    const request = requests.get(requestId);
    if (!request) return;
    const headers = Object.fromEntries(Object.entries(response.headers).map(([key, value]) => [key.toLowerCase(), value]));
    Object.assign(request, {
      type: response.mimeType.startsWith('image/') ? 'Image' : type,
      status: response.status,
      encoding: headers['content-encoding'] ?? 'identity',
      contentLength: headers['content-length'],
    });
  });
  network.on('Network.dataReceived', ({ requestId, encodedDataLength }) => {
    const request = requests.get(requestId);
    if (request) request.bodyBytes += encodedDataLength;
  });
  network.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
    const request = requests.get(requestId);
    if (request) request.transferBytes = encodedDataLength;
  });
  await openPage(page, '');
  const screenshot = new URL('screenshots/readme-mobile-390.png', docs);
  const png = await page.screenshot({ path: fileURLToPath(screenshot) });
  const oldPng = await readFile(new URL('screenshots/live-390.png', docs));
  const timings = await page.evaluate(() => [
    ...performance.getEntriesByType('navigation'),
    ...performance.getEntriesByType('resource'),
  ].map(({ name, encodedBodySize }) => [name, encodedBodySize]));
  const bodySizes = new Map(timings);
  const typeNames = {
    Document: 'HTML', Stylesheet: 'CSS', Script: 'JS', Font: 'Font', Image: 'Image',
  };
  const byType = Object.fromEntries(
    ['HTML', 'CSS', 'JS', 'Font', 'Image', 'Other'].map(type => [type, { requests: 0, bodyBytes: 0, transferBytes: 0 }]),
  );
  const resources = [];
  for (const request of requests.values()) {
    if (!/^https?:/.test(request.path)) continue;
    if (!request.status || request.status >= 400 || request.transferBytes === undefined) {
      throw new Error(`Failed or incomplete first-load request: ${request.path} (${request.status})`);
    }
    const type = typeNames[request.type] ?? 'Other';
    const bodyBytes = bodySizes.get(request.path) ?? Number(request.contentLength ?? request.bodyBytes);
    const { status, encoding, transferBytes } = request;
    resources.push({ path: new URL(request.path).pathname, type, status, encoding, bodyBytes, transferBytes });
    byType[type].requests++;
    byType[type].bodyBytes += bodyBytes;
    byType[type].transferBytes += transferBytes;
  }
  await network.detach();
  return {
    screenshot: {
      path: 'docs/screenshots/readme-mobile-390.png',
      px: [png.readUInt32BE(16), png.readUInt32BE(20)],
      oldPx: [oldPng.readUInt32BE(16), oldPng.readUInt32BE(20)],
      identicalPng: png.equals(oldPng),
    },
    firstLoad: {
      requests: resources.length,
      bodyBytes: resources.reduce((total, item) => total + item.bodyBytes, 0),
      transferBytes: resources.reduce((total, item) => total + item.transferBytes, 0),
      byType,
      resources,
    },
  };
}

async function measureContrast(page) {
  const samples = await page.evaluate(() => {
    const selectors = [
      '.site-header .wordmark',
      'h1',
      '#sheet-name-1',
      '[data-card="1"] .sheet-sources a',
      '#mobile-request a',
    ];
    return selectors.map(selector => {
      const element = document.querySelector(selector);
      if (!element?.getClientRects().length) throw new Error(`Missing visible sample: ${selector}`);
      let background = element;
      while (getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') {
        background = background.parentElement;
        if (!background) throw new Error(`Missing background: ${selector}`);
      }
      return {
        selector,
        text: element.textContent.trim(),
        foreground: getComputedStyle(element).color,
        background: getComputedStyle(background).backgroundColor,
        backgroundImage: getComputedStyle(background).backgroundImage,
      };
    });
  });
  function luminance(color) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (!rgb) throw new Error(`Expected an opaque sRGB color: ${color}`);
    const [r, g, b] = rgb.slice(1).map(channel => {
      const s = Number(channel) / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return samples.map(sample => {
    const [dark, light] = [luminance(sample.foreground), luminance(sample.background)].sort((a, b) => a - b);
    return { ...sample, ratio: Number(((light + 0.05) / (dark + 0.05)).toFixed(2)) };
  });
}

async function measureKeyboard(page) {
  const targets = {
    '.skip-link': 'skip',
    '#condition-summary': 'conditions',
    'input[name="condition"]': 'condition-checkbox',
    '#region': 'region',
    '#raw-compare-toggle': 'raw-compare',
    '[data-card="1"] [data-action="replace"]': 'replace',
    '#mobile-request a': 'request-dock',
    '#request-date': 'request-date',
  };
  const observed = new Map();
  for (let tab = 1; tab <= 150; tab++) {
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(selectors => {
      const element = document.activeElement;
      const selector = selectors.find(candidate => element.matches(candidate));
      if (!selector) return null;
      const ring = element.closest('.check-row') ?? element;
      const style = getComputedStyle(ring);
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        selector,
        focusVisible: element.matches(':focus-visible'),
        outline: style.outline,
        centerUncovered: element.contains(hit),
      };
    }, Object.keys(targets));
    if (!focus || observed.has(focus.selector)) continue;
    observed.set(focus.selector, { tab, ...focus });
    await page.screenshot({ path: fileURLToPath(new URL(`focus-${targets[focus.selector]}.png`, temporary)) });
    if (focus.selector === '#condition-summary' && !await page.locator('#condition-summary').evaluate(el => el.parentElement.open)) {
      await page.keyboard.press('Enter');
    }
    if (observed.size === Object.keys(targets).length) break;
  }
  return Object.keys(targets).map(selector => observed.get(selector) ?? { selector, tab: null });
}

try {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'ko-KR',
  });
  const page = await context.newPage();
  const home = await measureHome(page);
  const contrast = await measureContrast(page);
  const keyboard = await measureKeyboard(page);
  const accessibility = [];
  for (const path of paths) {
    await openPage(page, path);
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const audit = await page.evaluate(async () => {
      const { violations, incomplete } = await window.axe.run();
      const summarize = rules => rules.map(({ id, impact, nodes }) => ({
        id, impact, nodes: nodes.map(({ target }) => target),
      }));
      return {
        horizontalOverflowPx: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        violationRules: violations.length,
        violationNodes: violations.reduce((total, rule) => total + rule.nodes.length, 0),
        violations: summarize(violations),
        incomplete: summarize(incomplete),
      };
    });
    accessibility.push({ path: new URL(path, base).pathname, ...audit });
  }
  const report = {
    dateKst: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
    revision: execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      encoding: 'utf8',
    }).trim(),
    target: base.href,
    chrome: browser.version(),
    axe: axe.version,
    viewport: { ...viewport, deviceScaleFactor: 1 },
    ...home,
    accessibility,
    contrast,
    keyboard,
  };
  await writeFile(new URL('readme-mobile-measurement.json', docs), `${JSON.stringify(report, null, 2)}\n`);
} finally {
  await browser.close();
}
