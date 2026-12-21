import { source as compileSource } from './source';
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vm from 'node:vm';
const read = (file: string) => readFileSync(join(process.cwd(), 'www', file), 'utf8');

test('each dialog starts on its heading, not a control', () => {
  const html = read('index.html');
  const dialogs = [
    ...html.matchAll(/<dialog [^>]*aria-labelledby="([^"]+)"[^>]*>([\s\S]*?)<\/dialog>/g),
  ];
  assert.equal(dialogs.length, (html.match(/<dialog /g) || []).length);
  for (const [, heading, body] of dialogs) {
    const markup = heading === 'place-title' ? compileSource('app') + compileSource('pins') : body;
    assert.match(markup, new RegExp('<h2 id="' + heading + '" tabindex="-1" autofocus>'));
    assert.doesNotMatch(markup, /<(?:button|input|select|textarea)\b[^>]*\bautofocus/);
  }
});

test('station search resets a scrolled list and fits the visible keyboard viewport', () => {
  const nodes = new Map(),
    listeners = new Map(),
    classes = new Set(),
    props: Record<string, string> = {};
  const $ = (key: string) => {
    if (!nodes.has(key))
      nodes.set(key, {
        value: '',
        addEventListener() {},
        showModal() {
          this.open = true;
        },
        style: { setProperty: (key: string, value: string) => (props[key] = value) },
        classList: {
          toggle: (key: string, on: boolean) => (on ? classes.add(key) : classes.delete(key)),
        },
        setAttribute() {},
      });
    return nodes.get(key);
  };
  const station = { ...$('station'), dataset: { searchKind: 'station' } };
  const viewport = {
    height: 320,
    offsetTop: 50,
    addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
  };
  const stations = JSON.parse(read('data/stations.json'));
  const context = {
    MapViews: {
      recent() {},
      suggestions(list: HTMLElement, rows: { name: string }[]) {
        list.innerHTML = rows.map((r) => r.name).join(' ');
      },
    },
    $,
    window: { visualViewport: viewport },
    OfflineMap: { stations },
    state: { places: [] as Place[] },
    document: { querySelectorAll: () => [station] },
    readLocal: (): string[] => [],
    esc: String,
    icon: () => '',
  };
  vm.runInNewContext(compileSource('search') + ';initSearchDrawer()', context);
  $('#search').onclick();
  $('#search-suggestions').scrollTop = 900;
  $('#drawer-query').value = '마포';
  station.onclick();
  assert.equal($('#search-summary').textContent, '2개 결과');
  assert.match($('#search-suggestions').innerHTML, /마포역.*마포구청역/);
  assert.equal($('#search-suggestions').scrollTop, 0);
  assert.ok(classes.has('compact-search'));
  assert.equal(props['--search-height'], '320px');
  assert.equal(props['--search-top'], '50px');
  viewport.height = 812;
  listeners.get('resize')();
  assert.ok(!classes.has('compact-search'));
});
