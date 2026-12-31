import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { computeBoxSide, computeLocalOnlyExpressSummary, formatLocalOnlyExpressSummary } from '../src/lib/box-side.ts';
import { buildEmptyWeeklyDiff, conditionKey } from '../src/lib/insights.ts';
import { categoryLink, questionLink } from '../src/lib/links.ts';
import { snapshotSchema, weeklyDiffSchema } from '../src/lib/schema.ts';

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function attribute(node, name) {
  return node.attrs?.find((attr) => attr.name === name)?.value;
}

function* findAll(node, matches) {
  if (matches(node)) yield node;
  for (const child of node.childNodes ?? []) {
    yield* findAll(child, matches);
  }
}

function find(node, matches) {
  return findAll(node, matches).next().value;
}

function text(node) {
  return node.value ?? (node.childNodes ?? []).map(text).join('');
}

function hasClass(node, name) {
  return attribute(node, 'class')?.split(/\s+/).includes(name);
}

function byId(document, id) {
  return find(document, (node) => attribute(node, 'id') === id);
}

const snapshot = snapshotSchema.parse(JSON.parse(read('data/snapshot.json')));
const weeklyPath = 'data/weekly-diff.json';
const weekly = existsSync(new URL(`../${weeklyPath}`, import.meta.url))
  ? weeklyDiffSchema.safeParse(JSON.parse(read(weeklyPath))).data ?? buildEmptyWeeklyDiff(snapshot.weekStart)
  : buildEmptyWeeklyDiff(snapshot.weekStart);
const expectedEvidence = formatLocalOnlyExpressSummary(computeLocalOnlyExpressSummary(snapshot));
assert.ok(expectedEvidence, 'Snapshot must provide box-side evidence');

function checkSource(container, href, label) {
  assert.ok(container, `${label} must contain the source link`);
  const links = [...findAll(container, (node) => node.tagName === 'a' && text(node).trim() === '원본')];
  assert.equal(links.length, 1, `${label} must contain exactly one 원본 link`);
  const [link] = links;
  assert.equal(attribute(link, 'href'), href, `${label} source URL differs from the snapshot`);
  assert.equal(attribute(link, 'target'), '_blank', `${label} source target`);
  assert.equal(attribute(link, 'rel'), 'noopener', `${label} source rel`);
  assert.match(attribute(link, 'aria-label') ?? '', /원본/, `${label} source label`);
}

function checkWeek(time, weekStart, label, suffix = ' 주') {
  assert.equal(time?.tagName, 'time', `${label} must use a time element`);
  assert.equal(attribute(time, 'datetime'), weekStart, `${label} datetime differs from the data`);
  assert.equal(text(time).trim(), `${weekStart}${suffix}`, `${label} text differs from the data`);
}

function checkHeaderWeek(document, path) {
  const weeks = [...findAll(document, (node) => attribute(node, 'data-week') !== undefined)];
  assert.equal(weeks.length, 1, `${path} must contain exactly one data-week element`);
  checkWeek(weeks[0], snapshot.weekStart, `${path} header week`);
}

function checkWorkspace(document, path) {
  checkHeaderWeek(document, path);
  const strip = byId(document, 'evidence-strip');
  assert.ok(strip, `${path} must contain an evidence strip`);
  const actions = find(strip, (node) => hasClass(node, 'evidence-actions'));
  assert.ok(actions, `${path} must contain evidence actions`);
  checkWeek(byId(actions, 'evidence-week'), snapshot.weekStart, `${path} evidence week`);

  const workspace = find(document, (node) => attribute(node, 'data-workspace') !== undefined);
  const { conditionSlugs, regionSlug } = JSON.parse(attribute(workspace, 'data-selection'));
  const diff = weekly.byCondition[conditionKey(snapshot, conditionSlugs)];
  const hasRegion = regionSlug && regionSlug !== 'other' && diff && Object.hasOwn(diff.byRegion, regionSlug)
    && snapshot.regions.some(({ slug, name }) => slug === regionSlug && name);
  const condition = conditionSlugs.length === 1 && !hasRegion
    ? snapshot.conditions.find(({ slug }) => slug === conditionSlugs[0]) : undefined;
  checkSource(byId(document, 'weekly-diff-panel'), questionLink(condition?.slug ?? null), `${path} weekly panel`);
}

function checkEvidence(document, path) {
  const evidenceNodes = [...findAll(document, (node) => attribute(node, 'data-box-side-evidence') !== undefined)];
  assert.equal(evidenceNodes.length, 1, `${path} must contain exactly one data-box-side-evidence element`);
  const [evidence] = evidenceNodes;
  const sentence = evidence.childNodes.filter((node) => node.tagName !== 'a').map(text).join('').trim();
  assert.equal(sentence, expectedEvidence, `${path} box-side evidence differs from the snapshot`);
  checkSource(evidence, categoryLink(), `${path} overall statistics`);
  const body = find(document, (node) => node.tagName === 'body');
  assert.equal(text(body).split(expectedEvidence).length - 1, 1, `${path} must contain the box-side sentence exactly once`);
  for (let node = evidence; node; node = node.parentNode) {
    const style = (attribute(node, 'style') ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal(attribute(node, 'hidden'), undefined, `${path} box-side evidence has a hidden element or ancestor`);
    assert.notEqual(attribute(node, 'aria-hidden')?.trim().toLowerCase(), 'true', `${path} box-side evidence has aria-hidden="true"`);
    assert.ok(!hasClass(node, 'visually-hidden'), `${path} box-side evidence has visually-hidden styling`);
    assert.doesNotMatch(style, /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!\s*important\s*)?(?:;|$)/i,
      `${path} box-side evidence has a hiding inline style`);
  }
}

const homePath = 'dist/index.html';
const home = parse(read(homePath));
checkEvidence(home, homePath);
checkWorkspace(home, homePath);

const suncheon = computeBoxSide(snapshot, 'suncheon');
assert.ok(suncheon?.centerNames.length, 'Snapshot must provide Suncheon box-side center names');
const regionPath = 'dist/area/suncheon/index.html';
const region = parse(read(regionPath));
checkEvidence(region, regionPath);
checkWorkspace(region, regionPath);
const box = find(region, (node) => attribute(node, 'id') === 'box-side');
assert.ok(box && attribute(box, 'hidden') === undefined && text(box).trim(), 'Suncheon #box-side must be visible and nonempty');
const title = find(box, (node) => attribute(node, 'id') === 'box-side-title');
const center = find(box, (node) => hasClass(node, 'box-side-center'));
const fact = find(box, (node) => hasClass(node, 'box-side-fact'));
assert.equal(title && text(title).trim(), suncheon.title, 'Suncheon box-side title differs from the snapshot');
assert.deepEqual(center?.childNodes.filter((node) => node.tagName === 'span').map((node) => text(node).trim()),
  suncheon.centerNames, 'Suncheon box-side center names differ from the snapshot');
assert.equal(fact && text(fact).trim(), suncheon.fact, 'Suncheon box-side fact differs from the snapshot');
const credit = find(box, (node) => hasClass(node, 'box-side-credit'));
const suncheonQuestion = snapshot.regions.find(({ slug }) => slug === suncheon.slug)?.questionSlug;
checkSource(credit, questionLink(suncheonQuestion ?? null), `${regionPath} box-side credit`);
const face = find(box, (node) => hasClass(node, 'box-side-face'));
assert.ok(face && !find(face, (node) => node.tagName === 'a'), 'Suncheon box face must contain names only');

const methodPath = 'dist/method/index.html';
const method = parse(read(methodPath));
checkHeaderWeek(method, methodPath);
checkSource(find(method, (node) => hasClass(node, 'page-intro')), categoryLink(), `${methodPath} introduction`);
const collection = find(method, (node) => node.tagName === 'p' && text(node).startsWith('기록은 일주일에 한 번'));
checkSource(collection, categoryLink(), `${methodPath} collected records`);
const history = byId(method, 'weekly-history');
assert.ok(history, `${methodPath} must contain weekly history`);
const measurement = find(history, (node) => node.tagName === 'p' && text(node).startsWith('현재 측정 주'));
checkSource(measurement, categoryLink(), `${methodPath} overall weekly history`);
checkWeek(find(measurement, (node) => node.tagName === 'time'), weekly.currentWeek, `${methodPath} weekly history week`, '');
const conditionHistory = [...findAll(history, (node) => hasClass(node, 'weekly-history-condition'))];
const historyConditions = weekly.status === 'empty' ? [] : snapshot.conditions;
assert.equal(conditionHistory.length, historyConditions.length, `${methodPath} weekly history condition count`);
historyConditions.forEach(({ slug }, index) => {
  checkSource(conditionHistory[index], questionLink(slug), `${methodPath} ${slug} weekly history`);
});
