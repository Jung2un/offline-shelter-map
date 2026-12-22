import { test } from 'node:test';
import { source as compileSource } from './source';

import * as vm from 'node:vm';
import * as assert from 'node:assert/strict';
const code = compileSource('app').split('(async () => {')[0];
const storage = new Map();
const context = vm.createContext({
  console,
  setTimeout,
  clearTimeout,
  window: {},
  document: { querySelector: () => ({ style: {} }) },
  localStorage: {
    getItem: (k: string) => storage.get(k) || null,
    setItem: (k: string, v: string) => storage.set(k, v),
  },
});
vm.runInContext(code, context);
vm.runInContext('map={getCenter:()=>({lat:37.5665,lng:126.978})}', context);
const api = vm.runInContext('({state,distance,fmt,esc,queryPlaces,persist})', context);
const { state, distance, fmt, esc, queryPlaces } = api;
assert.equal(distance({ lat: 37, lon: 127 }, { lat: 37, lon: 127 }), 0);
assert.equal(distance({ lat: 37, lon: 127 }, { lat: null, lon: null }), Infinity);
assert.equal(fmt(Infinity), '좌표 없음');
assert.ok(Math.abs(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111195) < 20);
assert.equal(esc('<img onerror="x">'), '&lt;img onerror=&quot;x&quot;&gt;');
state.places = [
  {
    id: 'a',
    kind: 'shelter',
    region: '서울특별시',
    district: '중구',
    name: '시청 지하',
    address: '서울 중구',
    lat: 37.5665,
    lon: 126.978,
  },
  {
    id: 'b',
    kind: 'shelter',
    region: '경기도',
    district: '수원시',
    name: '수원 대피소',
    address: '경기도 수원시',
    lat: 37.27,
    lon: 127.01,
  },
  {
    id: 'c',
    kind: 'shelter',
    region: '서울특별시',
    district: '중구',
    name: '좌표 없는 시설',
    address: '서울 중구',
    lat: null,
    lon: null,
  },
  {
    id: 'd',
    kind: 'mart',
    region: '서울특별시',
    district: '중구',
    name: '동네마트',
    address: '서울 중구',
    lat: 37.565,
    lon: 126.977,
  },
];
assert.equal(queryPlaces()[0].id, 'a');
assert.equal(queryPlaces().at(-1).id, 'c');
state.query = '수원';
assert.equal(queryPlaces().length, 1);
assert.equal(queryPlaces()[0].id, 'b');
state.query = '';
state.region = '서울특별시';
assert.equal(queryPlaces().length, 2);
state.filter = 'mart';
assert.equal(queryPlaces()[0].id, 'd');
state.saved.add('b');
state.region = '';
state.filter = 'saved';
assert.equal(queryPlaces().length, 1);
assert.equal(queryPlaces()[0].id, 'b');
state.filter = 'shelter';
state.location = { lat: 37.27, lon: 127.01 };
assert.equal(queryPlaces()[0].id, 'b');
state.query = '없는검색어';
assert.equal(queryPlaces().length, 0);
assert.ok(api.persist('saved', ['b']));
assert.equal(storage.get('saved'), '["b"]');
vm.runInContext(
  'map.getBounds=()=>({contains:([lat,lon])=>lat>37.55&&lat<37.58&&lon>126.96&&lon<126.99})',
  context,
);
state.query = '';
state.region = '';
state.filter = 'shelter';
assert.deepEqual(
  Array.from(queryPlaces(true), (p: { id: string }) => p.id),
  ['a'],
);
assert.equal(queryPlaces(false).length, 3);
vm.runInContext('map.getBounds=()=>({contains:([lat])=>lat>37.26&&lat<37.28})', context);
assert.deepEqual(
  Array.from(queryPlaces(true), (p: { id: string }) => p.id),
  ['b'],
);
console.log(
  'PASS: missing coordinates, distance, text escaping, region/search filters, favorites, GPS sorting, local persistence.',
);

{
  const elements: Record<string, { disabled?: boolean; textContent?: string }> = {
    '#naver': {},
    '#kakao': {},
    '#connection-note': {},
  };
  context.document.querySelector = (s: string) => elements[s];
  context.navigator = { onLine: false };
  state.selected = { lat: 37, lon: 127 };
  const update = vm.runInContext('updateMapLinks', context);
  update();
  assert.ok(elements['#naver'].disabled && elements['#kakao'].disabled);
  context.navigator.onLine = true;
  update();
  assert.ok(!elements['#naver'].disabled && !elements['#kakao'].disabled);
  state.selected.lon = null;
  update();
  assert.ok(!elements['#naver'].disabled && elements['#kakao'].disabled);
}

test('saved list includes all kinds outside viewport and ignores search filters', () => {
  const pin = { id: 'custom-home', name: '집', kind: 'custom', lat: 35.1, lon: 129 };
  state.places.push(pin, { ...pin, id: 'mart-2', kind: 'mart' });
  state.saved = new Set(['a', 'b', 'd', 'mart-2', pin.id]);
  state.filter = 'saved';
  state.region = '경기도';
  state.query = '수원';
  assert.deepEqual(Array.from(queryPlaces(true), (p: { id: string }) => p.id).sort(), [
    'a',
    'b',
    'custom-home',
    'd',
    'mart-2',
  ]);
  state.saved.delete('b');
  assert.deepEqual(Array.from(queryPlaces(true), (p: { id: string }) => p.id).sort(), [
    'a',
    'custom-home',
    'd',
    'mart-2',
  ]);
});

test('switching categories clears only the previous selection and its tooltip', () => {
  const change = vm.runInContext('setPlaceFilter', context);
  for (const [from, to] of [
    ['shelter', 'mart'],
    ['mart', 'shelter'],
    ['shelter', 'saved'],
    ['saved', 'mart'],
  ]) {
    const calls: string[] = [];
    context.ring = {
      unbindTooltip() {
        calls.push('tooltip');
      },
    };
    context.remove = (layer: unknown) => {
      assert.equal(layer, context.ring);
      calls.push('ring');
    };
    vm.runInContext('map.removeLayer=remove;selectedPlaceLayer=ring', context);
    state.filter = from;
    state.selected = { id: 'a' };
    change(from);
    assert.deepEqual(calls, []);
    change(to);
    assert.deepEqual(calls, ['tooltip', 'ring']);
    assert.equal(state.selected, null);
    assert.equal(vm.runInContext('selectedPlaceLayer', context), null);
    assert.equal(state.filter, to);
  }
});

test('emergency ranking excludes invalid, retired and non-shelter places regardless of filters', () => {
  const nearby = vm.runInContext('nearestShelters', context);
  const point = { lat: 37, lon: 127 };
  const site = { kind: 'shelter', ...point };
  const sites = [
    { ...site, retired: true }, { ...site, kind: 'mart' }, { ...site, kind: 'custom' },
    { ...site, lat: null }, { ...site, lon: NaN }, { ...site, lat: 361 },
    ...[4, 1, 3, 2].map((id) => ({ ...site, id, lat: 37 + id / 1000 })),
  ];
  assert.equal(nearby(point, sites).map((r: { p: { id: number } }) => r.p.id).join(), '1,2,3');
  assert.equal(nearby(point, sites.slice(0, 6)).length, 0);
  assert.equal(nearby(point, [site]).length, 1);
});
