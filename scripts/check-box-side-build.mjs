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

function find(node, matches) {
  if (matches(node)) return node;
  for (const child of node.childNodes ?? []) {
    const match = find(child, matches);
    if (match) return match;
  }
}

function text(node) {
  return node.value ?? (node.childNodes ?? []).map(text).join('');
}

function hasClass(node, name) {
  return attribute(node, 'class')?.split(/\s+/).includes(name);
}

const snapshot = snapshotSchema.parse(JSON.parse(read('data/snapshot.json')));
const expectedEvidence = formatLocalOnlyExpressSummary(computeLocalOnlyExpressSummary(snapshot));
assert.ok(expectedEvidence, 'Snapshot must provide home box-side evidence');
const home = parse(read('dist/index.html'));
const evidence = find(home, (node) => attribute(node, 'data-box-side-evidence') !== undefined);
assert.ok(evidence, 'dist/index.html is missing data-box-side-evidence');
assert.equal(text(evidence).trim(), expectedEvidence, 'Home box-side evidence differs from the snapshot');

const suncheon = computeBoxSide(snapshot, 'suncheon');
assert.ok(suncheon?.centerNames.length, 'Snapshot must provide Suncheon box-side center names');
const region = parse(read('dist/area/suncheon/index.html'));
const box = find(region, (node) => attribute(node, 'id') === 'box-side');
assert.ok(box && attribute(box, 'hidden') === undefined && text(box).trim(), 'Suncheon #box-side must be visible and nonempty');
const title = find(box, (node) => attribute(node, 'id') === 'box-side-title');
const center = find(box, (node) => hasClass(node, 'box-side-center'));
const fact = find(box, (node) => hasClass(node, 'box-side-fact'));
assert.equal(title && text(title).trim(), suncheon.title, 'Suncheon box-side title differs from the snapshot');
assert.deepEqual(center?.childNodes.filter((node) => node.tagName === 'span').map((node) => text(node).trim()),
  suncheon.centerNames, 'Suncheon box-side center names differ from the snapshot');
assert.equal(fact && text(fact).trim(), suncheon.fact, 'Suncheon box-side fact differs from the snapshot');
