// Run after npm run build and restoring tiles. Serve both origins with a small real tile inventory.
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright-core';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as crypto from 'node:crypto';
import * as assert from 'node:assert/strict';
const requests: string[] = [],
  servers: http.Server[] = [];
let old: string, newSite: string;
const files = new Map<string, Buffer>();
function serve(legacy: boolean) {
  const prefix = legacy ? '/offline-shelter-map/' : '/';
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.slice(prefix.length) || 'index.html';
    const data = files.get(path);
    if (!data) return res.writeHead(404).end();
    if (!legacy && path.startsWith('data/tiles/') && url.searchParams.has('offline-network'))
      requests.push(path);
    res.setHeader(
      'Content-Type',
      path.endsWith('.js')
        ? 'application/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : path.endsWith('.html')
            ? 'text/html'
            : path.endsWith('.json')
              ? 'application/json'
              : 'application/octet-stream',
    );
    res.end(data);
  });
  servers.push(server);
  return new Promise<string>((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve('http://127.0.0.1:' + (server.address() as AddressInfo).port),
    ),
  );
}
async function run() {
  old = await serve(true);
  newSite = await serve(false);
  for (const file of fs.readdirSync('www', { recursive: true, encoding: 'utf8' })) {
    if (!fs.statSync('www/' + file).isFile() || file === 'offline-manifest.json') continue;
    const name = file.replaceAll('\\', '/');
    if (name.startsWith('data/tiles/') && !/^data\/tiles\/13\/698[456]\/317[123].json$/.test(name))
      continue;
    let data = fs.readFileSync('www/' + file);
    if (name === 'ui.js')
      data = Buffer.from(
        data
          .toString()
          .replaceAll('https://jung2un.github.io', old)
          .replaceAll('https://offmap-kr.vercel.app', newSite),
      );
    files.set(name, data);
  }
  const release = new Map(files);
  const previous = process.env.PREVIOUS_WWW;
  if (previous) {
    for (const name of ['sw.js', 'offline-core.js', 'data/manifest.json', 'data/places.json'])
      files.set(name, fs.readFileSync(previous + '/' + name));
  } else {
    files.set(
      'sw.js',
      Buffer.from(release.get('sw.js').toString().replace('shell-', 'shell-previous-')),
    );
  }
  function publish(version: string) {
    files.delete('offline-manifest.json');
    const inventory = [...files].map(([path, b]) => ({
      path,
      bytes: b.length,
      sha256: crypto.createHash('sha256').update(b).digest('hex'),
    }));
    assert.equal(inventory.filter((f) => f.path.startsWith('data/tiles/')).length, 9);
    files.set(
      'offline-manifest.json',
      Buffer.from(
        JSON.stringify({
          version,
          mapVersion: 'v9999999999999999',
          totalBytes: inventory.reduce((n, f) => n + f.bytes, 0),
          files: inventory,
        }),
      ),
    );
  }
  publish('v0000000000000001');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--no-sandbox', '--disable-gpu'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    context.setDefaultTimeout(16000);
    const errors: Error[] = [];
    context.on('page', (p) =>
      p.on('pageerror', (error) => {
        console.log(error);
        errors.push(error);
      }),
    );
    const p = await context.newPage();
    await p.goto(old + '/offline-shelter-map/');
    await p.click('.move-notice button:first-child');
    await p.waitForSelector('#about[open]');
    const places: Place[] = JSON.parse(files.get('data/places.json').toString());
    const saved = ['mart', 'shelter'].map((kind) => places.find((p) => p.kind === kind).id);
    const retired: Place = JSON.parse(release.get('data/manifest.json').toString()).retired[0];
    saved.push(retired.id);
    await p.evaluate((ids) => {
      localStorage.setItem('recent-searches', '["시청"]');
      localStorage.setItem('emergency-kit-v1', '["water"]');
      localStorage.setItem('transit-lines', '["1"]');
      localStorage.setItem('saved', JSON.stringify(ids));
      localStorage.setItem(
        'custom-places',
        JSON.stringify([{ id: 'custom-test', lat: 37.56, lon: 127, name: '모임' }]),
      );
    }, saved);
    async function download(page: Page) {
      await page.click('#download-start');
      await page.getByText('지도 저장 완료', { exact: true }).waitFor();
    }
    const before = await p.evaluate(() => JSON.stringify(localStorage));
    await p.reload();
    await p.click('#info');
    assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), before);
    await download(p);
    await p.click('#map-storage summary');
    await p.waitForFunction(() => document.querySelector('#storage-usage').textContent.includes('사용 중인 지도'));
    await p.evaluate(async () => {
      const core = (window as any).OfflineCore;
      const cache = await caches.open(core.cacheName('v1234567890abcdef'));
      await cache.put(new URL('orphan', location.href), new Response('old'));
    });
    await p.click('#storage-refresh');
    p.once('dialog', (dialog) => dialog.accept());
    await p.click('#storage-clean');
    await p.waitForFunction(async () => !(await caches.keys()).some((k) => k.endsWith('data-v1234567890abcdef')));
    assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), before);
    console.log('source cache and manual cleanup ready');
    await p.click('#about .close');
    for (const [name, bytes] of release) files.set(name, bytes);
    publish('v0000000000000002');
    await p.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    await p.click('#update-later');
    await p.click('#info');
    await p.click('#show-update');
    await Promise.all([p.waitForEvent('load'), p.click('#update-now')]);
    await p.click('#info');
    await p.getByText('오프라인 준비 완료', { exact: true }).waitFor();
    assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), before);
    assert.match(await p.textContent('#coverage'), /6,946/);
    console.log('deferred update, latest shelter data, five settings and active offline snapshot OK');
    await p.evaluate(async () => {
      const cache = await caches.open((await caches.keys()).find((k) => k.includes('data-v')));
      await cache.put(new URL('data/tiles/13/6985/3172.json', location.href), new Response('bad'));
    });
    const popup = p.waitForEvent('popup');
    await p.click('#transfer button.primary');
    const page = await popup;
    await page.getByText(/합치기/).click();
    await page.getByText(/4곳 추가 완료/).waitFor();
    assert.equal(await page.locator('.line-choice.selected').count(), 1);
    assert.equal(await page.isChecked('[data-kit=water]'), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('recent-searches')), '["시청"]');
    assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), before);
    await download(page);
    assert.deepEqual(requests, ['data/tiles/13/6985/3172.json']);
    console.log('merged favorites, pin and 8 cached tiles; redownloaded only the corrupted tile');
    const downloaded = p.waitForEvent('download');
    await p.getByText('장소·설정 백업', { exact: true }).click();
    const backup = await (await downloaded).path();
    const separate = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const installed = await separate.newPage();
    await installed.goto(newSite + '/');
    await installed.evaluate(() => {
      localStorage.setItem('recent-searches', '["광화문"]');
      localStorage.setItem('transit-lines', '[]');
      localStorage.setItem('emergency-kit-v1', '["light"]');
    });
    await installed.click('#info');
    await installed.click('#transfer summary');
    await installed.setInputFiles('#transfer input', backup);
    await installed.getByText(/합치기/).click();
    await installed.getByText(/4곳 추가 완료/).waitFor();
    assert.deepEqual(
      await installed.evaluate(() =>
        ['recent-searches', 'emergency-kit-v1', 'transit-lines'].map((k) =>
          JSON.parse(localStorage.getItem(k)),
        ),
      ),
      [['광화문', '시청'], ['light', 'water'], []],
    );
    await installed.click('#about .close');
    await installed.click('[data-filter=saved]');
    assert.equal(await installed.locator('.place').count(), 4);
    await separate.close();
    console.log('backup into isolated app storage OK');
    await context.setOffline(true);
    await page.goto(newSite + '/');
    await page.waitForSelector('#startup', { state: 'hidden' });
    assert.deepEqual((await page.locator('#map-footer button').allTextContents()).map(s => s.trim()),
      ['대피소', '마트', '저장', '대피요령', '긴급대피']);
    await page.setViewportSize({ width: 320, height: 640 });
    assert.ok(await page.locator('#map-footer button').evaluateAll(buttons =>
      buttons.every(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right <= innerWidth)));
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'permissions', {configurable: true, value: {query: async () => ({state:'denied'})}});
    });
    await page.click('#emergency-open');
    await page.getByText('위치 확인 불가 · 지도 중심 기준 직선거리').waitFor();
    assert.equal(await page.locator('#emergency-list button').count(), 3);
    assert.equal(await page.locator('.urgent-marker').count(), 3);
    await page.locator('#emergency-list button').nth(1).click();
    await page.waitForSelector('.urgent-marker.chosen');
    await page.click('#urgent-all');
    await page.click('#emergency-close');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.click('[data-filter=saved]');
    assert.equal(await page.locator('.place').count(), 4);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'permissions', {configurable: true, value: {query: async () => ({state:'granted'})}});
      Object.defineProperty(navigator, 'geolocation', {configurable: true, value: {
        getCurrentPosition: (success: PositionCallback) => success({
          coords: { latitude: 37.5665, longitude: 126.978, accuracy: 12 }
        } as GeolocationPosition),
      }});
    });
    await page.click('#emergency-open');
    await page.getByText('내 위치 기준 직선거리 · 위치 오차 약 12m').waitFor();
    assert.equal(await page.locator('.urgent-marker').count(), 3);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#emergency', { state: 'hidden' });
    assert.ok(await page.locator('[data-filter=saved]').evaluate(el => el.classList.contains('active')));
    assert.equal(await page.locator('.place').count(), 4);
    console.log('Emergency footer, offline GPS fallback, three markers, selection and restore OK');
    await page.locator('[data-id="' + retired.id + '"]').click();
    assert.match(await page.innerText('#detail-body'), /다른 대피소/);
    assert.equal(await page.locator('#naver').count(), 0);
    await page.click('#detail .close');
    await page.click('[data-filter=shelter]');
    await page.click('#search');
    await page.fill('#drawer-query', retired.name);
    await page.getByText('검색 결과가 없어요').waitFor();
    await page.click('[data-search-kind=station]');
    await page.fill('#drawer-query', '마포');
    await page.waitForSelector('.suggestion');
    assert.deepEqual(await page.locator('.suggestion strong').allTextContents(), [
      '마포역',
      '마포구청역',
    ]);
    await page.locator('.suggestion').first().click();
    await page.click('[data-filter=shelter]');
    await page.click('#search');
    await page.click('[data-recent]');
    await page.click('#drawer-clear');
    await page.click('#clear-recent');
    assert.equal(await page.locator('[data-recent]').count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search-drawer', { state: 'hidden' });
    await page.click('#region-picker');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'region-title');
    await page.fill('#region-query', '마포');
    assert.equal(await page.locator('.region-option').count(), 1);
    await page.click('#region-done');
    await page.locator('.place').first().click();
    assert.equal(await page.isDisabled('#naver'), true);
    await page.click('#save-place');
    await page.click('#detail .close');
    await page.click('[data-filter=mart]');
    await page.waitForSelector('.selected-place-label', { state: 'detached' });
    assert.equal(await page.locator('.selected-place-label').count(), 0);
    await page.click('#guide-open');
    await page.click('[data-guide-tab=kit]');
    await page.click('[data-kit=food]');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('emergency-kit-v1'))), [
      'water',
      'food',
    ]);
    await page.click('#safety-guide .close');
    await page.click('#add-pin');
    await page.click('#pin-confirm');
    await page.fill('#pin-name', '새 장소');
    await page.click('#pin-name-form [type=submit]');
    await page.click('#detail .close');
    await page.reload();
    await page.click('[data-filter=saved]');
    assert.equal(await page.locator('.place').count(), 6);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('custom-places')).length), 2);
    assert.deepEqual(errors, []);
    console.log('offline restart, saved list, station and recent search OK');
  } finally {
    await browser.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => servers.forEach((s) => s.close()));
