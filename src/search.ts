function initSearchDrawer() {
  const dialog = $('#search-drawer'),
    input = $('#drawer-query'),
    list = $('#search-suggestions');
  // Mobile keyboards can shrink and pan the visual viewport without resizing the layout.
  const viewport = window.visualViewport;
  function fitSearch() {
    if (!dialog.open) return;
    const height = viewport?.height ?? window.innerHeight;
    dialog.classList.toggle('compact-search', height < 540);
    dialog.style.setProperty('--search-height', height + 'px');
    dialog.style.setProperty('--search-top', (viewport?.offsetTop ?? 0) + 'px');
  }
  type Row = {
    type: 'place' | 'region';
    name: string;
    kind?: Place['kind'] | 'station';
    id?: string;
    lat?: number;
    lon?: number;
    address?: string;
  };
  let kind = 'all',
    rows: Row[] = [],
    timer: number,
    composing = false,
    limit = 40;
  let recent: string[] = [];
  function loadRecent() {
    const stored = readLocal<string[]>('recent-searches', []);
    recent = Array.isArray(stored) ? stored.filter((x) => typeof x === 'string').slice(0, 6) : [];
  }
  const normalize = (s: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/\s+/g, '');
  const regions = [
    ...new Set(state.places.filter((p) => p.kind !== 'custom').map((p) => p.region + ' ' + p.district)),
  ].filter((s) => !s.includes('미기재'));
  const stations = (OfflineMap.stations || []).map((s, i) => ({
    id: 'station-' + i,
    name: s[0].endsWith('역') ? s[0] : s[0] + '역',
    lon: s[1],
    lat: s[2],
    kind: 'station' as const,
    address: s[5]?.length
      ? s[5].map((id) => (/^\d$/.test(id) ? id + '호선' : id)).join(' · ')
      : '철도·지하철역',
  }));
  const indexItems = (items: Array<Place | (typeof stations)[number]>) =>
    items.map((p) => ({
      p,
      key: normalize(p.name + ' ' + p.address + ' ' + ('district' in p ? p.district : '')),
      name: normalize(p.name),
    }));
  let indexed: Place[], cache: ReturnType<typeof indexItems>;
  function candidates() {
    if (indexed !== state.places) {
      indexed = state.places;
      cache = indexItems([...indexed.filter((p) => !p.retired), ...stations]);
    }
    return cache;
  }
  function remember(q: string) {
    if (!q) return;
    recent = [q, ...recent.filter((x) => x !== q)].slice(0, 6);
    persist('recent-searches', recent);
  }
  function paint(keepScroll = false) {
    if (!keepScroll) list.scrollTop = 0;
    const q = input.value.trim(),
      needle = normalize(q);
    $('#drawer-clear').hidden = !q;
    if (!needle) {
      rows = [];
      $('#search-summary').textContent = '';
      MapViews.recent(list, recent, () => {
        recent = [];
        persist('recent-searches', []);
        paint();
      });
      return;
    }
    const regional =
      kind === 'all'
        ? regions
            .filter((s) => normalize(s).includes(needle))
            .map((name) => ({ type: 'region' as const, name }))
        : [];
    const matches = candidates().filter(
      (x) => (kind === 'all' || x.p.kind === kind) && x.key.includes(needle),
    );
    matches.sort(
      (a, b) =>
        Number(b.name === needle) - Number(a.name === needle) ||
        Number(b.name.startsWith(needle)) - Number(a.name.startsWith(needle)),
    );
    rows = [...regional, ...matches.slice(0, limit).map((x) => ({ type: 'place' as const, ...x.p }))];
    $('#search-summary').textContent =
      `${(regional.length + matches.length).toLocaleString()}개 결과${matches.length > limit ? ' · ' + limit + '개씩 보기' : ''}`;
    MapViews.suggestions(list, rows, matches.length > limit);
  }
  function resetFilters() {
    state.query = '';
    state.region = '';
    $('#search').value = '';
    $('#region').value = '';
    $('#region-label').textContent = '서울·경기 전체';
    state.limit = 40;
  }
  function choose(row: Row) {
    remember(input.value.trim());
    dialog.close();
    input.blur();
    resetFilters();
    window.setPlaceDrawer?.(false);
    if (row.type === 'region') {
      const points = state.places.filter(
        (p) =>
          (p.region + ' ' + p.district === row.name || p.region === row.name) &&
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lon),
      );
      if (points.length)
        map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lon])), {
          padding: [25, 25],
          maxZoom: 14,
        });
      render();
      return;
    }
    if (row.kind === 'station') {
      map.setView([row.lat, row.lon], 16);
      render();
      toast(row.name);
      return;
    }
    setPlaceFilter(row.kind === 'custom' ? 'saved' : row.kind);
    document
      .querySelectorAll<HTMLElement>('[data-filter]')
      .forEach((b) => b.classList.toggle('active', b.dataset.filter === state.filter));
    render();
    showPlace(row.id);
  }
  function open() {
    loadRecent();
    limit = 40;
    input.value = $('#search').value;
    kind = 'all';
    document.querySelectorAll<HTMLElement>('[data-search-kind]').forEach((b) => {
      const on = b.dataset.searchKind === kind;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    paint();
    dialog.showModal();
    fitSearch();
    (viewport || window).addEventListener('resize', fitSearch);
    viewport?.addEventListener('scroll', fitSearch);
  }
  $('#search').onclick = open;
  $('#search').onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };
  input.addEventListener('compositionstart', () => (composing = true));
  input.addEventListener('compositionend', () => {
    composing = false;
    paint();
  });
  input.oninput = () => {
    limit = 40;
    if (composing) return;
    clearTimeout(timer);
    timer = setTimeout(paint, 140);
  };
  input.onkeydown = (e) => {
    if (e.isComposing || composing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timer);
      paint();
      if (rows[0]) choose(rows[0]);
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      list.querySelector('button')?.focus();
    }
  };
  $('#drawer-clear').onclick = () => {
    input.value = '';
    paint();
  };
  document.querySelectorAll<HTMLElement>('[data-search-kind]').forEach(
    (b) =>
      (b.onclick = () => {
        limit = 40;
        kind = b.dataset.searchKind;
        document.querySelectorAll<HTMLElement>('[data-search-kind]').forEach((x) => {
          x.classList.toggle('active', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        paint();
      }),
  );
  list.onclick = (e) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!button) return;
    if (button.dataset.more) {
      limit += 40;
      paint(true);
      return;
    }
    if (button.dataset.result !== undefined) choose(rows[+button.dataset.result]);
    if (button.dataset.recent !== undefined) {
      input.value = recent[+button.dataset.recent];
      paint();
    }
    if (button.dataset.region) {
      input.value = button.dataset.region;
      paint();
    }
  };
  list.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const buttons = [...list.querySelectorAll('button')],
      i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    if (e.key === 'ArrowUp' && i <= 0) input.focus();
    else
      buttons[Math.max(0, Math.min(buttons.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    (viewport || window).removeEventListener('resize', fitSearch);
    viewport?.removeEventListener('scroll', fitSearch);
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        dialog.close();
    }
  });
}
