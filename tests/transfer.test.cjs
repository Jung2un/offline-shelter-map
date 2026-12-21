const { test } = require('node:test');
const assert = require('node:assert/strict');
const api = {};
require('node:vm').runInNewContext(require('./source.cjs').source('backup'), { exports: api });
const { validate, merge, snapshot } = api;
const pin = { id: 'custom-test', name: '집', lat: 37.5, lon: 127 };
function store() {
  const data = new Map([
    ['saved', '["mart-a"]'],
    ['custom-places', JSON.stringify([pin])],
  ]);
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
}
const incoming = validate({
  format: 'offmap-1',
  saved: ['shelter-b', 'shelter-b', 'missing', 'custom-obsolete'],
  pins: [{ ...pin, name: '다른 집' }],
});
test('merge preserves local places, reports unavailable IDs and handles a changed pin only once', () => {
  const storage = store(),
    known = new Set(['shelter-b', 'mart-a']);
  const result = merge(storage, incoming, known);
  assert.equal(result.added, 2);
  assert.equal(result.missing, 1);
  assert.equal(merge(storage, incoming, known).added, 0);
  const final = snapshot(storage);
  assert.deepEqual(
    Array.from(final.pins, (p) => p.name),
    ['집', '다른 집'],
  );
  assert.deepEqual(Array.from(final.saved), ['mart-a', 'shelter-b', 'missing']);
});
test('bad backups cannot introduce unknown fields, duplicate pins or invalid coordinates', () => {
  for (const bad of [
    null,
    {},
    { ...incoming, pins: [pin, pin] },
    { ...incoming, pins: [{ ...pin, lon: 181 }] },
    { ...incoming, saved: [{}] },
  ])
    assert.throws(() => validate(bad));
  assert.equal(validate({ ...incoming, pins: [{ ...pin, html: 'untrusted' }] }).pins[0].html, undefined);
});
test('storage failure rolls back favorites and leaves pins intact', () => {
  const storage = store(),
    before = snapshot(storage),
    write = storage.setItem;
  storage.setItem = (k, v) => {
    if (k === 'custom-places') throw Error('quota');
    write(k, v);
  };
  assert.throws(() => merge(storage, incoming, new Set(['shelter-b'])), /quota/);
  assert.deepEqual(snapshot(storage), before);
});
test('failure on the final setting rolls back all five records and leaves unrelated keys alone', () => {
  const storage = store(),
    write = storage.setItem;
  write('unrelated', 'keep');
  const original = snapshot(storage);
  storage.setItem = (k, v) => {
    if (k === 'transit-lines') throw Error('quota');
    write(k, v);
  };
  assert.throws(
    () => merge(storage, { ...incoming, recent: ['시청'], kit: ['food'], lines: ['1'] }, new Set()),
    /quota/,
  );
  assert.deepEqual(snapshot(storage), original);
  assert.equal(storage.getItem('unrelated'), 'keep');
});
