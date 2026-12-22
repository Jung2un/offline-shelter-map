function icon(name: string, extra = '') {
  return `<svg class="icon ${extra}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}
function primaryColor() {
  return getComputedStyle(document.body).getPropertyValue('--primary').trim();
}
const cartIcon = icon('shopping-cart', 'cart-icon');
type Control<S> = S extends
  '#about' | '#detail' | '#region-dialog' | '#search-drawer' | '#safety-guide' | '#pin-name-dialog'
  ? HTMLDialogElement
  : S extends '#search' | '#region' | '#drawer-query' | '#region-query' | '#pin-name'
    ? HTMLInputElement
    : S extends '.offline-check'
      ? HTMLDetailsElement
      : S extends '#locate' | '#naver' | '#kakao'
        ? HTMLButtonElement
        : HTMLElement;
const $ = <S extends string>(s: S) => document.querySelector<Control<S>>(s),
  esc = (s: unknown) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const state: {
  places: Place[];
  filter: string;
  query: string;
  region: string;
  saved: Set<string>;
  limit: number;
  location: Point | null;
  selected: Place | null;
  moveTimer?: number;
} = {
  places: [],
  filter: 'shelter',
  query: '',
  region: '',
  saved: new Set(),
  limit: 40,
  location: null,
  selected: null,
};
function readLocal<T>(k: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
}
function persist(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    toast('저장 공간에 기록하지 못했습니다.');
    return false;
  }
}
state.saved = new Set(readLocal('saved', []));
let toastTimer: number;
function toast(s: string) {
  $('#toast').textContent = s;
  $('#toast').style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').style.display = 'none'), 4500);
}
function distance(a: Point, b: Point) {
  if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon)) return Infinity;
  const rad = Math.PI / 180;
  const dlat = (b.lat - a.lat) * rad,
    dlon = (b.lon - a.lon) * rad;
  const x =
    Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
function fmt(d: number) {
  if (!Number.isFinite(d)) return '좌표 없음';
  return d < 1000 ? Math.round(d / 10) * 10 + 'm' : (d / 1000).toFixed(1) + 'km';
}
function openExternalLink(url: string) {
  if (window.Android) Android.openExternal(url);
  else if (window.webkit?.messageHandlers?.external)
    window.webkit.messageHandlers.external.postMessage(url);
  else window.open(url, '_blank', 'noopener');
}
function queryPlaces(visibleOnly = false) {
  const point = state.location ? null : map.getCenter();
  const center = state.location || { lat: point.lat, lon: point.lng };
  const bounds = visibleOnly && state.filter !== 'saved' ? map.getBounds() : null;
  return state.places
    .filter((p) => {
      // Saved places belong to the user, independent of the current map or search.
      if (state.filter === 'saved') return state.saved.has(p.id);
      if (p.retired || p.kind !== state.filter || (state.region && p.region !== state.region))
        return false;
      if (state.query && !`${p.name} ${p.address} ${p.district}`.toLowerCase().includes(state.query))
        return false;
      return (
        !visibleOnly ||
        (Number.isFinite(p.lat) && Number.isFinite(p.lon) && bounds.contains([p.lat, p.lon]))
      );
    })
    .map((p) => ({ ...p, place: p, d: distance(center, p) }))
    .sort((a, b) => a.d - b.d);
}
function render(redraw = true) {
  $('.panel-controls').hidden = state.filter === 'saved';
  document.querySelectorAll<HTMLElement>('[data-filter]').forEach((b) => {
    b.classList.toggle('active', b.dataset.filter === state.filter);
    b.setAttribute('aria-pressed', String(b.dataset.filter === state.filter));
  });
  const saved = state.filter === 'saved',
    items = queryPlaces(true);
  const rows = saved ? items : items.slice(0, state.limit);
  $('#result-count').textContent =
    `${saved ? '저장한 곳' : state.filter === 'mart' ? '마트' : '대피소'} ${items.length.toLocaleString()}곳`;
  $('#sort-label').textContent = state.location ? 'GPS 기준 · 직선거리' : '지도 중심 기준 · 직선거리';
  MapViews.results($('#results'), rows, state.saved, saved, fmt);
  $('#more').hidden = rows.length === items.length;
  if (redraw) drawMarkers(items);
}
function drawMarkers(items: Place[]) {
  markerLayer.clearLayers();
  const b = map.getBounds().pad(0.05),
    z = map.getZoom(),
    groups = new Map<string, Place[]>();
  for (const p of items) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !b.contains([p.lat, p.lon])) continue;
    const xy = map.project([p.lat, p.lon], z),
      cell = z <= 12 ? 180 : z <= 14 ? 140 : z <= 16 ? 100 : 48,
      key = Math.floor(xy.x / cell) + ',' + Math.floor(xy.y / cell);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const group of groups.values()) {
    const p = group[0],
      many = group.length > 1,
      lat = group.reduce((s, a) => s + a.lat, 0) / group.length,
      lon = group.reduce((s, a) => s + a.lon, 0) / group.length;
    const marker = L.marker([lat, lon], {
      icon: L.divIcon({
        className: many ? 'cluster ' + p.kind : 'pin ' + p.kind,
        html: many
          ? p.kind === 'mart'
            ? cartIcon + '<b>' + group.length + '</b>'
            : String(group.length)
          : p.kind === 'shelter'
            ? icon('house')
            : p.kind === 'custom'
              ? icon('star')
              : cartIcon,
        iconSize: p.kind === 'mart' ? (many ? [48, 36] : [36, 36]) : many ? [34, 34] : [28, 28],
        iconAnchor: p.kind === 'mart' ? (many ? [24, 18] : [18, 18]) : many ? [17, 17] : [14, 14],
      }),
      title: many ? `${group.length}개 장소` : p.name,
    }).addTo(markerLayer);
    if (!many && p.kind === 'mart' && z >= 15)
      marker.bindTooltip(p.name, {
        permanent: true,
        direction: 'bottom',
        offset: [0, 15],
        className: 'mart-map-label',
      });
    marker.on('click', () => {
      if (many && z < 18) map.setView([lat, lon], Math.min(z + 2, 18));
      else if (many) {
        state.query = '';
        $('#search').value = '';
        state.limit = 100;
        window.setPlaceDrawer?.(true, true);
        map.panTo([lat, lon]);
        toast('겹친 장소는 가까운 순 목록에서 선택하세요.');
        render();
      } else showPlace(p.id);
    });
  }
}
function clearPlaceSelection() {
  if (selectedPlaceLayer) {
    selectedPlaceLayer.unbindTooltip();
    map.removeLayer(selectedPlaceLayer);
    selectedPlaceLayer = null;
  }
  state.selected = null;
}
function setPlaceFilter(filter: string) {
  if (state.filter !== filter) clearPlaceSelection();
  state.filter = filter;
}
function showPlace(id: string) {
  const p = state.places.find((p) => p.id === id);
  if (!p) return;
  clearPlaceSelection();
  state.selected = p;
  window.setPlaceDrawer?.(false);
  if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) {
    map.stop();
    map.setView([p.lat, p.lon], Math.max(17, map.getZoom()), { animate: true, duration: 0.45 });
    selectedPlaceLayer = L.circleMarker([p.lat, p.lon], {
      radius: 23,
      color: primaryColor(),
      weight: 4,
      fillColor: primaryColor(),
      fillOpacity: 0.2,
      interactive: false,
    }).addTo(map);
    selectedPlaceLayer.bindTooltip(esc(p.name), {
      permanent: true,
      direction: 'top',
      offset: [0, -24],
      className: 'selected-place-label',
    });
  }
  if (p.kind === 'custom') {
    showCustomPlace(p);
    return;
  }
  if (p.retired) {
    $('#detail-kind').textContent =
      p.kind === 'shelter' ? '대피시설 · ' + p.status : '마트 · ' + p.status;
    $('#detail-body').innerHTML =
      `<h2 id="place-title" tabindex="-1" autofocus>${esc(p.name)}</h2><p>${esc(p.address)}</p><p>${p.kind === 'shelter' ? '현재 대피소로 사용할 수 없어요. 다른 대피소를 선택하세요.' : '폐업한 매장입니다.'}</p><button id="save-place">저장 해제</button>`;
    $('#save-place').onclick = () => {
      const next = new Set(state.saved);
      next.delete(id);
      if (persist('saved', [...next])) {
        state.saved = next;
        clearPlaceSelection();
        $('#detail').close();
        render();
      }
    };
    if (!$('#detail').open) $('#detail').showModal();
    return;
  }
  $('#detail-kind').textContent = p.kind === 'shelter' ? '서울·경기 민방위 대피시설' : '서울 마트';
  $('#detail-body').innerHTML =
    `<h2 id="place-title" tabindex="-1" autofocus>${esc(p.name)}</h2><p class="detail-address">${esc(p.address || '주소 미등록')}</p><p class="detail-meta">${p.kind === 'shelter' ? (p.underground ? '지하층 표기 있음' : '지하층 정보 없음') : '마트·슈퍼'} · ${esc(p.updated || '자료 날짜 없음')}</p><div class="actions"><button id="save-place" class="primary">${saveLabel(state.saved.has(p.id))}</button></div><section class="external-maps">
  <h3>다른 지도에서 보기</h3>
  <p id="connection-note" role="status"></p>
  <button id="naver" aria-describedby="connection-note">네이버 지도에서 검색${icon('external-link')}</button>
  <button id="kakao" aria-describedby="connection-note">카카오맵에서 위치 보기${icon('external-link')}</button>
 </section><details><summary>출처·시설 정보</summary><dl class="facts"><dt>출처</dt><dd>${esc(p.source)}</dd><dt>원본 상태</dt><dd>${esc(p.status)}</dd><dt>좌표</dt><dd>${p.lat?.toFixed(6) ?? '미등록'}, ${p.lon?.toFixed(6) ?? '미등록'}</dd></dl><p class="muted">개방·통행 여부는 실시간으로 확인되지 않습니다. 거리는 직선거리입니다.${p.kind === 'shelter' ? ' 핵 방호 성능을 보장하지 않습니다.' : ''}</p></details>`;
  $('#save-place').onclick = () => {
    const next = new Set(state.saved);
    next.has(id) ? next.delete(id) : next.add(id);
    if (persist('saved', [...next])) {
      state.saved = next;
      $('#save-place').innerHTML = saveLabel(next.has(id));
      render();
    }
  };
  $('#naver').onclick = () =>
    openExternalLink('https://map.naver.com/p/search/' + encodeURIComponent(p.name + ' ' + p.district));
  $('#kakao').onclick = () =>
    openExternalLink(`https://map.kakao.com/link/map/${encodeURIComponent(p.name)},${p.lat},${p.lon}`);
  updateMapLinks();
  if (!$('#detail').open) $('#detail').showModal();
}
// Emergency results ignore the current drawer, search and viewport filters.
function nearestShelters(origin: Point, places: Place[]) {
  return places
    .filter((p) => p.kind === 'shelter' && !p.retired &&
      Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
      Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
    .map((p) => ({ p, d: distance(origin, p) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 3);
}

let emergencyActive = false;
let emergencyFix: ((point: Point | null, accuracy?: number) => void) | undefined;
function initEmergency() {
  const panel = $('#emergency'), open = $('#emergency-open'), list = $('#emergency-list');
  const layer = L.layerGroup();
  let center: L.LatLng, zoom: number, origin: Point;
  let rows: ReturnType<typeof nearestShelters> = [];
  let selected = -1;
  let gps = false;
  const hiddenLayers: L.Layer[] = [];
  function frame() {
    if (!emergencyActive) return;
    const bounds = L.latLngBounds([]);
    if (selected < 0) bounds.extend([origin.lat, origin.lon]);
    rows.forEach(({ p }, i) => {
      if (selected < 0 || selected === i) bounds.extend([p.lat, p.lon]);
    });
    map.stop();
    map.fitBounds(bounds, {
      animate: false, maxZoom: selected < 0 ? 17 : 18,
      paddingTopLeft: [30, 44],
      paddingBottomRight: [30, Math.min(panel.offsetHeight + 38, map.getSize().y - 64)],
    });
  }
  function choose(i: number) {
    selected = selected === i ? -1 : i;
    draw();
    list.querySelectorAll('button')[i]?.focus({ preventScroll: true });
  }
  function draw() {
    layer.clearLayers();
    list.replaceChildren();
    $('#emergency-title').textContent = rows.length ? '가까운 대피소 ' + rows.length + '곳' : '대피소 정보 없음';
    L.circleMarker([origin.lat, origin.lon], {
      radius: 8, color: '#fff', weight: 3, fillColor: gps ? '#2073de' : '#59665f',
      fillOpacity: 1, interactive: false,
    }).addTo(layer);
    rows.forEach(({ p, d }, i) => {
      const rank = i + 1;
      const row = document.createElement('button');
      row.setAttribute('aria-pressed', String(selected === i));
      row.innerHTML = '<i>' + rank + '</i><span><b>' + esc(p.name) + '</b><small>' +
        esc(p.address || '주소 미등록') + '</small></span><strong>' +
        (d < 10 ? '10m 미만' : fmt(d)) + '</strong>';
      row.onclick = () => choose(i);
      list.append(row);
      L.marker([p.lat, p.lon], {
        title: rank + '. ' + p.name, alt: rank + '. ' + p.name,
        zIndexOffset: selected === i ? 1000 : 3 - i,
        icon: L.divIcon({
          className: 'urgent-marker' + (i === 0 ? ' nearest' : '') + (i === selected ? ' chosen' : ''),
          html: '<b>' + rank + '</b>', iconSize: [44, 44],
        }),
      }).on('click', () => choose(i)).addTo(layer);
    });
    if (selected >= 0) {
      const back = document.createElement('button');
      back.id = 'urgent-all';
      back.textContent = '대피소 전체 보기';
      back.onclick = () => choose(selected);
      list.append(back);
    }
    frame();
  }
  function close() {
    if (!emergencyActive) return;
    emergencyActive = false;
    if (emergencyFix) {
      // Native bridges can reply after close. Consume that reply without moving the map.
      emergencyFix = window.Android || window.webkit?.messageHandlers?.location ? () => {} : undefined;
      ++locationRequestId;
      locationBusy(false);
      setLocationStatus('위치 확인을 종료했습니다.');
    }
    panel.hidden = true;
    document.body.classList.remove('urgent-mode');
    layer.clearLayers().remove();
    for (const item of hiddenLayers.splice(0)) item.addTo(map);
    map.stop();
    map.setView(center, zoom, { animate: false });
    clearTimeout(state.moveTimer);
    open.focus({ preventScroll: true });
  }
  open.onclick = () => {
    if (emergencyActive) return;
    map.stop();
    center = map.getCenter();
    zoom = map.getZoom();
    origin = { lat: center.lat, lon: center.lng };
    emergencyActive = true;
    gps = false;
    selected = -1;
    clearTimeout(state.moveTimer);
    for (const item of [markerLayer, locationLayer, selectedPlaceLayer]) {
      if (item && map.hasLayer(item)) {
        hiddenLayers.push(item);
        map.removeLayer(item);
      }
    }
    document.body.classList.add('urgent-mode');
    panel.hidden = false;
    layer.addTo(map);
    rows = nearestShelters(origin, state.places);
    $('#emergency-status').textContent = '위치 확인 중 · 지도 중심 기준 직선거리';
    draw();
    $('#emergency-title').focus({ preventScroll: true });
    emergencyFix = (point, accuracy) => {
      if (!emergencyActive) return;
      if (!point) {
        $('#emergency-status').textContent = '위치 확인 불가 · 지도 중심 기준 직선거리';
        return;
      }
      const id = rows[selected]?.p.id;
      gps = true;
      origin = point;
      rows = nearestShelters(origin, state.places);
      selected = rows.findIndex(({ p }) => p.id === id);
      $('#emergency-status').textContent = '내 위치 기준 직선거리' +
        (accuracy ? ' · 위치 오차 약 ' + Math.round(accuracy) + 'm' : '');
      draw();
    };
    if (!$('#locate').disabled) void requestCurrentLocation();
  };
  $('#emergency-close').onclick = close;
  window.addEventListener('resize', () => { if (emergencyActive) requestAnimationFrame(frame); });
  document.addEventListener('keydown', (e) => {
    if (emergencyActive && e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      close();
    }
  });
}
function locationBusy(busy: boolean) {
  const button = $('#locate');
  button.disabled = busy;
  button.querySelector('span').textContent = busy ? '확인 중' : '내 위치';
}
window.receiveLocation = (lat, lon, accuracy) => {
  locationBusy(false);
  if (emergencyFix) {
    const finish = emergencyFix;
    emergencyFix = undefined;
    const valid = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    setLocationStatus(valid ? '위치 확인 완료' : '위치 확인 불가');
    finish(valid ? { lat, lon } : null, accuracy);
    return;
  }
  setLocationStatus(`위치 확인 완료 · 오차 약 ${Math.round(accuracy || 0)}m`);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    toast('위치를 확인하지 못했습니다. 지도를 움직여 주변을 찾을 수 있습니다.');
    return;
  }
  state.location = { lat, lon };
  if (locationLayer) map.removeLayer(locationLayer);
  locationLayer = L.layerGroup([
    L.circle([lat, lon], {
      radius: Math.max(accuracy || 10, 5),
      color: primaryColor(),
      fillOpacity: 0.1,
      weight: 1,
    }),
    L.circleMarker([lat, lon], {
      radius: 7,
      color: '#fff',
      weight: 3,
      fillColor: primaryColor(),
      fillOpacity: 1,
    }),
  ]).addTo(map);
  map.setView([lat, lon], 15);
  render();
  toast(`현재 위치 확인 · 오차 약 ${Math.round(accuracy || 0)}m`);
};
window.locationFailed = (message) => {
  locationBusy(false);
  const text = message || 'GPS 위치를 확인하지 못했습니다. 지도 중심으로 검색할 수 있습니다.';
  $('#locate').title = text;
  setLocationStatus(text);
  if (emergencyFix) {
    const finish = emergencyFix;
    emergencyFix = undefined;
    finish(null);
    return;
  }
  toast(text);
};
function saveLabel(saved: boolean) {
  return saved ? icon('star-off') + ' 저장 해제' : icon('star') + ' 내 장소에 저장';
}
function updateMapLinks() {
  if (!state.selected || !$('#naver')) return;
  const offline = navigator.onLine === false;
  const { lat, lon } = state.selected;
  const noPosition = !Number.isFinite(lat) || !Number.isFinite(lon);
  $('#naver').disabled = offline;
  $('#kakao').disabled = offline || noPosition;
  $('#connection-note').textContent =
    (offline
      ? '오프라인 상태예요. 인터넷에 연결하면 열 수 있어요.'
      : '외부 지도를 열려면 인터넷이 필요해요.') +
    (noPosition ? ' 좌표가 없어 카카오맵에서 볼 수 없어요.' : '');
}
let map: L.Map,
  markerLayer: L.LayerGroup,
  locationLayer: L.LayerGroup,
  selectedPlaceLayer: L.CircleMarker;
(async () => {
  // Touch browsers can keep :focus-visible on the trigger after a dialog closes.
  document.addEventListener(
    'pointerdown',
    () => document.documentElement.classList.add('pointer-input'),
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Tab' || e.key.startsWith('Arrow'))
        document.documentElement.classList.remove('pointer-input');
    },
    true,
  );
  const startupTimer = setTimeout(() => {
    $('#startup-note').textContent = '평소보다 오래 걸리고 있어요. 기다리거나 다시 시도해 주세요.';
    $('#startup-actions').hidden = false;
  }, 8000);
  try {
    window.addEventListener('online', updateMapLinks);
    window.addEventListener('offline', updateMapLinks);
    initSafetyGuide();
    document
      .querySelectorAll<HTMLElement>('.close')
      .forEach((b) => (b.onclick = () => b.closest('dialog').close()));
    $('#startup-guide').onclick = () => $('#guide-open').click();
    $('#reload-map').onclick = () => location.reload();
    const result = await Promise.all([
      OfflineMap.init(),
      readJSON<Place[]>('data/places.json'),
      readJSON<{
        counts: { shelter: number; mart: number };
        collected: string;
        coverageNote: string;
        retired?: Place[];
        sources: { name: string; url: string; license: string }[];
      }>('data/manifest.json'),
    ]);
    map = result[0];
    state.places = result[1].concat(result[2].retired ?? []);
    const meta = result[2];
    markerLayer = L.layerGroup().addTo(map);
    $('#region').onchange = () => {
      const v = $('#region').value;
      $('#region-label').textContent = v || '서울·경기 전체';
      state.region = v.split(' ')[0];
      if (v.includes(' ')) {
        state.query = v.split(' ').slice(1).join(' ');
        $('#search').value = state.query;
      } else {
        state.query = '';
        $('#search').value = '';
      }
      state.limit = 40;
      const points = queryPlaces().filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      if (points.length)
        map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon])), {
          padding: [40, 40],
          maxZoom: 14,
        });
      render();
    };
    initSearchDrawer();
    $('#clear').onclick = () => {
      $('#search').value = '';
      state.query = '';
      render();
    };
    document.querySelectorAll<HTMLElement>('[data-filter]').forEach(
      (el) =>
        (el.onclick = () => {
          setPlaceFilter(el.dataset.filter);
          state.limit = 40;
          if (state.filter === 'saved') {
            state.query = '';
            state.region = '';
            $('#search').value = '';
            $('#region').value = '';
            $('#region-label').textContent = '서울·경기 전체';
          }
          window.setPlaceDrawer(true, !$('#panel').inert && $('#panel').classList.contains('expanded'));
          document
            .querySelectorAll<HTMLElement>('[data-filter]')
            .forEach((e) => e.classList.toggle('active', e === el));
          render();
        }),
    );
    $('#results').onclick = (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (el) showPlace(el.dataset.id);
    };
    $('#more').onclick = () => {
      state.limit += 40;
      render(false);
    };
    map.on('moveend', () => {
      if (emergencyActive) return;
      clearTimeout(state.moveTimer);
      state.moveTimer = setTimeout(() => {
        state.limit = 40;
        render();
      }, 120);
    });
    $('#zoom-in').onclick = () => map.zoomIn();
    $('#zoom-out').onclick = () => map.zoomOut();
    $('#locate').onclick = requestCurrentLocation;

    $('#coverage').innerHTML =
      `<div class="summary-grid"><div><b>${meta.counts.shelter.toLocaleString()}</b>대피시설 · 서울/경기</div><div><b>${meta.counts.mart.toLocaleString()}</b>마트 · 서울</div></div><p class="muted">수집일 ${esc(meta.collected)}<br>${esc(meta.coverageNote)}</p>`;
    $('#sources').innerHTML =
      '<h3>데이터 출처·라이선스</h3>' +
      meta.sources
        .map(
          (s: { name: string; url: string; license: string }) =>
            `<p>${esc(s.name)} · ${esc(s.license)}<br><button class="quiet source-button" data-url="${esc(s.url)}">원본 사이트 ${icon('external-link')} (인터넷 필요)</button></p>`,
        )
        .join('');
    document
      .querySelectorAll<HTMLElement>('.source-button')
      .forEach((b) => (b.onclick = () => openExternalLink(b.dataset.url)));
    $('#sources').insertAdjacentHTML(
      'beforeend',
      '<p>지도: © OpenStreetMap contributors · ODbL<br>https://www.openstreetmap.org/copyright<br>지형: Natural Earth · Public domain<br>역 위치: OpenStreetMap 수록 철도·지하철역. 누락된 역이 있을 수 있습니다.</p>',
    );
    initMapSettings();
    initCustomPins();
    if (!window.isNativeOfflineApp)
      MapViews.transfer($('#transfer'), state.places, (pins, ids) => {
        state.places = state.places.filter((p) => p.kind !== 'custom').concat(pins);
        customPlaces = pins;
        state.saved = new Set([...ids, ...pins.map((p) => p.id)]);
        window.dispatchEvent(new Event('offmap-restored'));
        render();
      });
    $('#retry-map').onclick = () => OfflineMap.draw();
    $('#map-settings').onclick = () => {
      $('#info').click();
      $('.settings-scroll').scrollTop = 0;
      if (!window.isNativeOfflineApp) $('.offline-check').open = true;
    };
    initRegionPicker();
    initDrawerMotion();
    initEmergency();
    render();
    document.fonts.ready.then(() => OfflineMap.draw());
    clearTimeout(startupTimer);
    $('#startup').hidden = true;
    $('main').inert = false;
    document.body.classList.remove('starting');
  } catch (e) {
    console.error(e);
    clearTimeout(startupTimer);
    $('#startup').classList.add('failed');
    $('#startup-title').textContent = '지도를 열지 못했어요';
    $('#startup-note').textContent = window.isNativeOfflineApp
      ? '앱을 다시 열어 주세요.'
      : '인터넷에 연결해 다시 시도한 뒤 지도 설정에서 저장 상태를 확인해 주세요.';
    $('#startup-actions').hidden = false;
  }
})();
