function initRegionPicker() {
  const dialog = $('#region-dialog'),
    query = $('#region-query'),
    options = $('#region-options');
  const districts = [
    ...new Set(state.places.filter((p) => p.kind !== 'custom').map((p) => p.region + ' ' + p.district)),
  ]
    .filter((d) => !d.includes('미기재'))
    .sort();
  const entries = [
    ['', '서울·경기 전체'],
    ['서울특별시', '서울 전체'],
    ['경기도', '경기 전체'],
    ...districts.map((d) => [d, d.replace('서울특별시 ', '서울 · ').replace('경기도 ', '경기 · ')]),
  ];
  function paint() {
    const term = query.value.replace(/\s/g, '').toLowerCase();
    MapViews.regions(
      options,
      entries.filter(([value, label]) =>
        (value + label).replace(/\s/g, '').toLowerCase().includes(term),
      ),
      $('#region').value,
    );
    options.scrollTop = 0;
  }
  // iOS can pan the visual viewport independently of the layout viewport.
  const viewport = window.visualViewport;
  function fitDialog() {
    if (!dialog.open || !viewport) return;
    dialog.style.setProperty('--visible-height', viewport.height + 'px');
    dialog.style.setProperty('--visible-top', viewport.offsetTop + 'px');
  }
  $('#region-picker').onclick = () => {
    query.value = '';
    paint();
    dialog.showModal();
    fitDialog();
    viewport?.addEventListener('resize', fitDialog);
    viewport?.addEventListener('scroll', fitDialog);
  };
  query.oninput = paint;
  query.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      options.querySelector('button')?.focus();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      options.querySelector('button')?.click();
    }
  };
  options.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-region-value]');
    if (!b) return;
    $('#region').value = b.dataset.regionValue;
    $('#region').dispatchEvent(new Event('change'));
    dialog.close();
  };
  options.onkeydown = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const buttons = [...options.querySelectorAll('button')],
      i = buttons.indexOf(document.activeElement as HTMLButtonElement),
      next = i + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) query.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  };
  $('#region-done').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    viewport?.removeEventListener('resize', fitDialog);
    viewport?.removeEventListener('scroll', fitDialog);
  });
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  });
}
