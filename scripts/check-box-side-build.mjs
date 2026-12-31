import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'parse5';
import { computeBoxSide, computeLocalOnlyExpressSummary, formatLocalOnlyExpressSummary } from '../src/lib/box-side.ts';
import { snapshotSchema } from '../src/lib/schema.ts';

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

const snapshot = snapshotSchema.parse(JSON.parse(read('data/snapshot.json')));
const expectedEvidence = formatLocalOnlyExpressSummary(computeLocalOnlyExpressSummary(snapshot));
assert.ok(expectedEvidence, 'Snapshot must provide box-side evidence');

function checkEvidence(document, path) {
  const evidenceNodes = [...findAll(document, (node) => attribute(node, 'data-box-side-evidence') !== undefined)];
  assert.equal(evidenceNodes.length, 1, `${path} must contain exactly one data-box-side-evidence element`);
  const [evidence] = evidenceNodes;
  assert.equal(text(evidence).trim(), expectedEvidence, `${path} box-side evidence differs from the snapshot`);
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
checkEvidence(parse(read(homePath)), homePath);

const suncheon = computeBoxSide(snapshot, 'suncheon');
assert.ok(suncheon?.centerNames.length, 'Snapshot must provide Suncheon box-side center names');
const regionPath = 'dist/area/suncheon/index.html';
const region = parse(read(regionPath));
checkEvidence(region, regionPath);
const box = find(region, (node) => attribute(node, 'id') === 'box-side');
assert.ok(box && attribute(box, 'hidden') === undefined && text(box).trim(), 'Suncheon #box-side must be visible and nonempty');
const title = find(box, (node) => attribute(node, 'id') === 'box-side-title');
const center = find(box, (node) => hasClass(node, 'box-side-center'));
const fact = find(box, (node) => hasClass(node, 'box-side-fact'));
assert.equal(title && text(title).trim(), suncheon.title, 'Suncheon box-side title differs from the snapshot');
assert.deepEqual(center?.childNodes.filter((node) => node.tagName === 'span').map((node) => text(node).trim()),
  suncheon.centerNames, 'Suncheon box-side center names differ from the snapshot');
assert.equal(fact && text(fact).trim(), suncheon.fact, 'Suncheon box-side fact differs from the snapshot');
