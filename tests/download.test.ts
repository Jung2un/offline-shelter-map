import { source as compileSource } from './source';
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as vm from 'node:vm';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { webcrypto } from 'node:crypto';
const base = 'https://example.test/map/';
async function harness() {
  const stores = new Map(),
    elements = new Map(),
    requests: string[] = [];
  const written: string[] = [];
  let writes = 0,
    manifest: Inventory;
  const caches = {
    keys: async () => [...stores.keys()],
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const data = stores.get(name);
      return {
        match: async (key: string | URL) => data.get(String(key))?.clone(),
        put: async (key: string | URL, r: Response) => {
          written.push(String(key));
          writes++;
          data.set(String(key), r.clone());
        },
        delete: async (key: string) => data.delete(String(key)),
        keys: async () => [...data.keys()].map((url) => ({ url })),
      };
    },
  };
  const document = {
    querySelector: (key: string) => {
      if (!elements.has(key)) elements.set(key, { open: key === '.offline-check', setAttribute() {} });
      return elements.get(key);
    },
  };
  const bodies = new Map();
  const context = vm.createContext({
    URL,
    Response,
    Event,
    AbortController,
    crypto: webcrypto,
    caches,
    document,
    location: { href: base + 'index.html' },
    isSecureContext: true,
    setTimeout: () => {},
    navigator: {
      serviceWorker: { ready: Promise.resolve(), register: async () => {} },
      storage: { persist: async () => true },
    },
    window: { caches, addEventListener() {}, dispatchEvent() {} },
    fetch: async (url: URL) => {
      const u = new URL(url);
      requests.push(u.pathname);
      if (u.pathname.endsWith('offline-manifest.json')) return new Response(JSON.stringify(manifest));
      return bodies.has(u.pathname)
        ? new Response(bodies.get(u.pathname))
        : new Response('missing', { status: 404 });
    },
  });
  vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'www/offline-core.js'), 'utf8'), context);
  const core = context.OfflineCore;
  async function file(name: string, body: string) {
    return { path: name, bytes: Buffer.byteLength(body), sha256: await core.digest(Buffer.from(body)) };
  }
  async function seed(version: string, entries: string[][], activate = false) {
    const files = [];
    const cache = await caches.open(core.cacheName(version));
    for (const [name, body] of entries) {
      files.push(await file(name, body));
      await cache.put(base + name, new Response(body));
    }
    const m = { version, files, totalBytes: files.reduce((n, f) => n + f.bytes, 0) };
    await cache.put(base + 'offline-manifest.json', new Response(JSON.stringify(m)));
    if (activate) await core.activate(m);
    return m;
  }
  return {
    core,
    caches,
    stores,
    elements,
    requests,
    bodies,
    file,
    seed,
    written,
    get writes() {
      return writes;
    },
    setManifest: (m: Inventory) => (manifest = m),
    start: () => vm.runInContext(compileSource('offline'), context),
  };
}

test('update reuses completed and interrupted snapshots; only changed/missing files use network', async () => {
  const h = await harness();
  await h.seed(
    'v1111111111111111',
    [
      ['index.html', 'old'],
      ['data/unchanged.json', 'same'],
      ['data/corrupt.json', 'good'],
    ],
    true,
  );
  await (
    await h.caches.open(h.core.cacheName('v1111111111111111'))
  ).put(base + 'data/corrupt.json', new Response('bad!'));
  await h.seed('v2222222222222222', [['data/resumed.json', 'resume']]);
  const entries = [
    ['index.html', 'new'],
    ['data/unchanged.json', 'same'],
    ['data/corrupt.json', 'good'],
    ['data/resumed.json', 'resume'],
    ['data/missing.json', 'added'],
  ];
  const files = await Promise.all(entries.map(([n, b]) => h.file(n, b)));
  const m = { version: 'v3333333333333333', files, totalBytes: files.reduce((n, f) => n + f.bytes, 0) };
  for (const [n, b] of entries) h.bodies.set('/map/' + n, b);
  h.setManifest(m);
  await h.start();
  await h.elements.get('#download-start').onclick();
  assert.deepEqual(
    h.requests.sort(),
    [
      '/map/offline-manifest.json',
      '/map/index.html',
      '/map/data/corrupt.json',
      '/map/data/missing.json',
    ].sort(),
  );
  assert.equal((await h.core.active()).version, m.version);
  const cache = await h.caches.open(h.core.cacheName(m.version));
  for (const f of files) assert.equal(await h.core.valid(await cache.match(base + f.path), f), true);
  assert.equal(h.elements.get('#download-note').textContent, '');
  assert.equal(h.elements.get('#download-status').textContent, '지도 업데이트 완료');
  assert.equal(h.elements.get('#download-progress').hidden, true);
  // A repeated click verifies the existing target and downloads no file again.
  h.requests.length = 0;
  await h.elements.get('#download-start').onclick();
  assert.deepEqual(h.requests, ['/map/offline-manifest.json']);
  assert.equal(h.elements.get('#download-status').textContent, '이미 최신 지도예요');
});

test('verification uses no network, writes no files, and clearly reports completion', async () => {
  const h = await harness();
  await h.seed('v1111111111111111', [['index.html', 'ok']], true);
  await h.start();
  const before = h.writes;
  await h.elements.get('#download-verify').onclick();
  assert.equal(h.writes, before);
  assert.deepEqual(h.requests, []);
  assert.match(h.elements.get('#verify-status').textContent, /검사 완료/);
  assert.equal(h.elements.get('#verify-note').textContent, '');
  assert.equal(h.elements.get('#verify-help').hidden, true);
  assert.equal(h.elements.get('#download-verify').hidden, true);
  assert.equal(h.elements.get('#verify-progress').hidden, true);
});

test('verification reports missing files without trying to repair them', async () => {
  const h = await harness();
  await h.seed(
    'v1111111111111111',
    [
      ['index.html', 'ok'],
      ['data/missing.json', 'ok'],
    ],
    true,
  );
  h.stores.get(h.core.cacheName('v1111111111111111')).delete(base + 'data/missing.json');
  await h.start();
  const before = h.writes;
  await h.elements.get('#download-verify').onclick();
  assert.equal(h.writes, before);
  assert.deepEqual(h.requests, []);
  assert.equal(h.elements.get('#verify-status').textContent, '지도 파일 오류 발견');
  assert.equal(h.elements.get('#download-start').textContent, '지도 복구');
});

test('failed update keeps the prior complete map active and resumes valid target files', async () => {
  const h = await harness();
  await h.seed('v1111111111111111', [['index.html', 'old']], true);
  const files = [await h.file('index.html', 'new'), await h.file('data/missing.json', 'tile')];
  h.setManifest({ version: 'v2222222222222222', files, totalBytes: 7 });
  h.bodies.set('/map/index.html', 'new');
  await h.start();
  await h.elements.get('#download-start').onclick();
  assert.equal((await h.core.active()).version, 'v1111111111111111');
  h.bodies.set('/map/data/missing.json', 'tile');
  h.requests.length = 0;
  await h.elements.get('#download-start').onclick();
  assert.deepEqual(h.requests, ['/map/offline-manifest.json', '/map/data/missing.json']);
  assert.equal((await h.core.active()).version, 'v2222222222222222');
});

test('unavailable release metadata cannot report a current map', async () => {
  const h = await harness();
  await h.seed('v1111111111111111', [['index.html', 'old']], true);
  await h.start();
  await h.elements.get('#download-start').onclick();
  assert.equal(h.elements.get('#download-status').textContent, '업데이트 확인 실패');
  assert.equal((await h.core.active()).version, 'v1111111111111111');
  assert.deepEqual(h.requests, ['/map/offline-manifest.json']);
});

test('legacy migration, staged repair, manual cleanup, UI-only release and offline reads', async () => {
  const h = await harness();
  const index = 'data/tile-index.json', tile = 'data/tiles/13/1/1.json', other = 'data/tiles/13/1/2.json';
  const old = 'v1111111111111111', mapVersion = 'v2222222222222222';
  await h.seed(old, [['index.html', 'old'], [index, 'index'], [tile, 'same'], [other, 'old']], true);
  const app = await h.file('index.html', 'new UI');
  const m = {
    version: 'v3333333333333333', mapVersion, totalBytes: 21,
    files: [app, await h.file(index, 'next'), await h.file(tile, 'same'), await h.file(other, 'new')],
  };
  h.setManifest(m);
  h.bodies.set('/map/' + index, 'next');
  await h.start();
  h.written.length = 0;
  const update = () => h.elements.get('#download-start').onclick();
  const read = async (path: string) => (await h.core.saved(base + path)).text();
  await update();
  assert.equal(await read(index), 'index');
  assert.equal(await read(other), 'old');
  assert.equal((await h.core.storage()).spare, 4);
  await h.core.storage(true);
  assert.equal((await h.core.storage()).entries, 0);
  assert.equal(await read(tile), 'same');
  h.bodies.set('/map/' + other, 'new');
  await update();
  assert.equal((await h.core.active()).version, mapVersion);
  assert.equal(await read(index), 'next');
  assert.equal(await read(other), 'new');
  assert.equal(await read(tile), 'same');
  assert.equal(h.written.includes(base + tile), false);
  assert.equal(h.stores.get(h.core.cacheName(old)).has(base + other), false);
  assert.equal((await h.core.storage()).bytes, 11);
  assert.equal((await h.core.storage()).entries, 0);
  h.setManifest({ ...m, version: 'v4444444444444444', files: [await h.file('index.html', 'changed'), ...m.files.slice(1)] });
  h.requests.length = h.written.length = 0;
  await update();
  assert.deepEqual(h.requests, ['/map/offline-manifest.json']);
  assert.equal(h.written.some((url) => url.includes('/data/')), false);
  assert.equal(h.elements.get('#download-status').textContent, '이미 최신 지도예요');
  await h.elements.get('#download-verify').onclick();
  assert.equal(h.elements.get('#verify-status').textContent, '검사 완료 · 이상 없음');
});
