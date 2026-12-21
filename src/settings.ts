function initMapSettings() {
  const dialog = $('#about'),
    allIds = OfflineMap.transit.map((l) => l.id);
  function loadLines() {
    const saved = readLocal('transit-lines', null);
    OfflineMap.selectedLines = Array.isArray(saved)
      ? new Set(saved.filter((id) => allIds.includes(id)))
      : null;
  }
  loadLines();
  let draft = new Set<string>();
  function paint() {
    MapViews.lines($('#transit-lines'), OfflineMap.transit, draft);
    $('#line-count').textContent =
      draft.size === allIds.length
        ? '전체 노선'
        : draft.size
          ? `${draft.size}개 노선 선택`
          : '지하철 숨김';
    $('#lines-all').textContent = draft.size === allIds.length ? '전체 해제' : '전체 선택';
  }
  function resetDraft() {
    draft = new Set(OfflineMap.selectedLines === null ? allIds : OfflineMap.selectedLines);
    paint();
  }
  window.addEventListener('offmap-restored', () => {
    loadLines();
    resetDraft();
    OfflineMap.draw();
  });
  $('#info').onclick = () => {
    resetDraft();
    dialog.showModal();
  };
  $('#transit-lines').onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-line]');
    if (!b) return;
    draft.has(b.dataset.line) ? draft.delete(b.dataset.line) : draft.add(b.dataset.line);
    paint();
  };
  $('#lines-all').onclick = () => {
    draft = new Set(draft.size === allIds.length ? [] : allIds);
    paint();
  };
  $('#lines-save').onclick = () => {
    if (!persist('transit-lines', [...draft])) return;
    OfflineMap.selectedLines = new Set(draft);
    OfflineMap.draw();
    dialog.close();
    toast('지도 설정을 저장했습니다.');
  };
  $('#location-retry').onclick = requestCurrentLocation;
  OfflineMap.draw();
}
