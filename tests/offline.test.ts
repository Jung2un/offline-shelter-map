import { join } from 'node:path';
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as vm from 'node:vm';
import * as fs from 'node:fs';
import { webcrypto } from 'node:crypto';
const fixture = { path: 'index.html', bytes: 0, sha256: '0'.repeat(64) };
const stores = new Map();
const caches = {
  keys: async () => [...stores.keys()] as string[],
  delete: async (name: string) => stores.delete(name),
  open: async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const s = stores.get(name);
    return {
      match: async (k: string) => s.get(String(k))?.clone(),
      put: async (k: string, r: Response) => s.set(String(k), r.clone()),
    };
  },
};
const ctx = {
  location: { href: 'https://example.test/offline-shelter-map/index.html' },
  URL,
  Response,
  caches,
  crypto: webcrypto,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(join(process.cwd(), 'www/offline-core.js'), 'utf8'), ctx);
const c = vm.runInContext('OfflineCore', ctx) as typeof OfflineCore;
type MockEvent = {
  request?: { method: string; url: string; mode: string };
  respondWith?: (p: Promise<Response>) => void;
  data?: unknown;
  waitUntil?: (p: Promise<unknown>) => void;
};
type Handler = (event: MockEvent) => void;

test('download verification rejects truncated and corrupted responses', async () => {
  const body = new TextEncoder().encode('offline map');
  const f = { path: 'index.html', bytes: body.length, sha256: await c.digest(body) };
  assert.equal(await c.valid(new Response(body), f), true);
  assert.equal(await c.valid(new Response('offline ma'), f), false);
  assert.equal(await c.valid(new Response('offline mop'), f), false);
  assert.equal(await c.valid(new Response(body, { status: 404 }), f), false);
});
test('manifest rejects traversal and duplicate paths', () => {
  const f = { path: 'index.html', bytes: 0, sha256: '0'.repeat(64) };
  assert.equal(c.validateManifest({ version: 'v0123456789abcdef', files: [f] }).files.length, 1);
  for (const files of [
    [f, f],
    [f, { ...f, path: '../private' }],
    [f, { ...f, path: 'https://other.test/a' }],
  ])
    assert.throws(() => c.validateManifest({ version: 'v0123456789abcdef', files }));
});
test('active snapshot remains unchanged until explicit activation', async () => {
  assert.equal(await c.active(), null);
  await c.activate({ version: 'v0123456789abcdef', totalBytes: 10, files: [fixture] });
  await (await caches.open(c.cacheName('v1111111111111111'))).put('partial', new Response('unfinished'));
  assert.equal((await c.active()).version, 'v0123456789abcdef');
  assert.equal((await c.active()).count, 1);
});
test('worker serves saved navigation and unseen tiles without network', async () => {
  const events: Record<string, Handler> = {};
  const base = 'https://example.test/offline-shelter-map/';
  const stored = { version: 'v2222222222222222', totalBytes: 20, files: [fixture, fixture] };
  await c.activate(stored);
  const snapshot = await caches.open(c.cacheName(stored.version));
  await snapshot.put(base + 'index.html', new Response('<h1>offline</h1>'));
  await snapshot.put(base + 'data/tiles/13/1/2.json', new Response('{"tile":true}'));
  let networkCalls = 0;
  const context = {
    URL,
    Response,
    caches,
    OfflineCore: c,
    importScripts: () => {},
    fetch: async () => {
      networkCalls++;
      throw Error('Offline');
    },
    self: {
      location: base + 'sw.js',
      addEventListener: (type: string, fn: Handler) => (events[type] = fn),
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(join(process.cwd(), 'www/sw.js'), 'utf8'), context);
  async function request(url: string, mode = 'cors') {
    let result: Promise<Response>;
    events.fetch({ request: { method: 'GET', url, mode }, respondWith: (p) => (result = p) });
    return result;
  }
  assert.match(await (await request(base, 'navigate')).text(), /offline/);
  assert.equal(await (await request(base + 'data/tiles/13/1/2.json?v=1')).text(), '{"tile":true}');
  assert.equal(networkCalls, 0);
  assert.equal((await request(base + 'data/tiles/13/missing.json')).status, 503);
});

test('page can read saved tiles directly from the completed snapshot', async () => {
  const version = 'v3333333333333333',
    url = 'https://example.test/offline-shelter-map/data/tiles/13/1/2.json';
  await c.activate({ version, totalBytes: 2, files: [fixture] });
  await (await caches.open(c.cacheName(version))).put(url, new Response('[]'));
  assert.equal(await (await c.saved(url)).text(), '[]');
  assert.equal(await c.saved(url + 'missing'), undefined);
});

test('worker updates app code while keeping previously downloaded map data', async () => {
  const events: Record<string, Handler> = {},
    base = 'https://example.test/offline-shelter-map/',
    version = 'v4444444444444444';
  await c.activate({ version, totalBytes: 2, files: [fixture] });
  const snapshot = await caches.open(c.cacheName(version)),
    shell = await caches.open(c.prefix + 'shell-dev');
  for (const file of [
    'index.html',
    'ui.js',
    'data/places.json',
    'data/manifest.json',
    'data/tile-index.json',
  ]) {
    await snapshot.put(base + file, new Response('old ' + file));
    await shell.put(base + file, new Response('new ' + file));
  }
  const context = {
    URL,
    Response,
    caches,
    OfflineCore: c,
    importScripts: () => {},
    fetch: async () => {
      throw Error('offline');
    },
    self: {
      location: base + 'sw.js',
      addEventListener: (type: string, fn: Handler) => (events[type] = fn),
    },
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(join(process.cwd(), 'www/sw.js'), 'utf8'), context);
  async function request(file: string, mode = 'cors') {
    let result: Promise<Response>;
    events.fetch({
      request: { method: 'GET', url: base + file, mode },
      respondWith: (p) => (result = p),
    });
    return (await result).text();
  }
  assert.equal(await request('', 'navigate'), 'new index.html');
  assert.equal(await request('ui.js?v=31'), 'new ui.js');
  assert.equal(await request('data/places.json'), 'new data/places.json');
  assert.equal(await request('data/manifest.json'), 'new data/manifest.json');
  assert.equal(await request('data/tile-index.json'), 'old data/tile-index.json');
});

test('new shell waits for approval and only retires older shell caches on activation', async () => {
  const events: Record<string, Handler> = {},
    deleted: string[] = [];
  let skips = 0,
    claimed = false;
  const base = 'https://example.test/offline-shelter-map/';
  const old = c.prefix + 'shell-4',
    current = c.prefix + 'shell-dev';
  const body = 'new app',
    manifest = {
      version: 'v0123456789abcdef',
      files: [{ path: 'index.html', bytes: body.length, sha256: await c.digest(Buffer.from(body)) }],
    };
  const context = {
    URL,
    Response,
    OfflineCore: c,
    importScripts() {},
    caches: {
      ...caches,
      keys: async () => [old, current, c.meta, c.cacheName(manifest.version), 'other-shell-4'],
      delete: async (k: string) => deleted.push(k),
    },
    fetch: async (url: URL) =>
      new Response(url.pathname.endsWith('.json') ? JSON.stringify(manifest) : body),
    self: {
      location: base + 'sw.js',
      addEventListener: (type: string, fn: Handler) => (events[type] = fn),
      skipWaiting: async () => {
        skips++;
      },
      clients: {
        claim: async () => {
          claimed = true;
        },
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(join(process.cwd(), 'www/sw.js'), 'utf8'), context);
  async function trigger(type: string, data?: unknown) {
    let pending;
    events[type]({ data, waitUntil: (p) => (pending = p) });
    await pending;
  }
  await trigger('install');
  await trigger('message', { type: 'OTHER' });
  assert.equal(skips, 0);
  assert.deepEqual(deleted, []);
  await trigger('message', { type: 'APPLY_UPDATE' });
  assert.equal(skips, 1);
  await trigger('activate');
  assert.equal(claimed, true);
  assert.deepEqual(deleted, [old]);
});

test('activation prunes only obsolete maps and retries cleanup on a same-version update', async () => {
  const old = 'v5555555555555555',
    version = 'v6666666666666666',
    partial = c.cacheName('v7777777777777777'),
    keep = [c.meta, c.prefix + 'shell-dev', c.cacheName(old) + '-backup', 'other-data-' + old],
    manifest = { version, totalBytes: 2, files: [fixture] };
  await c.activate({ ...manifest, version: old });
  for (const name of [...keep, partial, c.cacheName(old)]) await caches.open(name);
  await (await caches.open(c.cacheName(version))).put('tile', new Response('ok'));
  const remove = caches.delete;
  try {
    caches.delete = async (name) => {
      if (name === c.cacheName(old)) throw Error('busy');
      return remove(name);
    };
    await c.activate(manifest);
  } finally {
    caches.delete = remove;
  }
  assert.equal((await c.active()).version, version);
  assert.equal(stores.has(partial), false);
  assert.equal(stores.has(c.cacheName(old)), true);
  await c.activate(manifest);
  assert.equal(stores.has(c.cacheName(old)), false);
  for (const name of keep) assert.ok(stores.has(name));
  assert.equal(await (await c.saved('tile')).text(), 'ok');
});
