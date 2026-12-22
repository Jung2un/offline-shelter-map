(async function () {
  const native = !!(window.Android || window.webkit?.messageHandlers?.location);
  window.isNativeOfflineApp = native;
  type ElementFor<S> = S extends '#download-progress' | '#verify-progress'
    ? HTMLProgressElement
    : S extends '.offline-check'
      ? HTMLDetailsElement
      : S extends '#download-start' | '#download-pause' | '#download-verify' | '#verify-pause'
        ? HTMLButtonElement
        : HTMLElement;
  const q = <S extends string>(s: S) => document.querySelector<ElementFor<S>>(s),
    status = q('#download-status'),
    note = q('#download-note'),
    start = q('#download-start'),
    pause = q('#download-pause'),
    verify = q('#download-verify'),
    progress = q('#download-progress');
  if (native) {
    q('#offline-download').hidden = true;
    q('#offline-state').textContent = '오프라인 사용 가능';
    return;
  }
  q('#offline-help').hidden = true;
  const setStatus = (s: string) => {
    status.textContent = s;
  };
  const help = q('#verify-help'),
    checkStatus = q('#verify-status'),
    checkNote = q('#verify-note');
  let updates: ReturnType<typeof watchAppUpdates>;
  let busy = false,
    controller: AbortController | null = null;
  const base = new URL('./', location.href);
  function controls(running: boolean, verifyOnly = false) {
    busy = running;
    updates?.setBusy(running);
    start.disabled = running;
    clean.disabled = running;
    refresh.disabled = running;
    verify.disabled = running;
    pause.hidden = !running || verifyOnly;
    q('#verify-pause').hidden = !running || !verifyOnly;
  }
  async function getManifest() {
    // Cached metadata cannot establish whether a newer map exists.
    const response = await fetch(new URL('offline-manifest.json?offline-network=1', base), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw Error('인터넷 연결 후 다시 시도해 주세요.');
    return OfflineCore.mapOnly(OfflineCore.validateManifest(await response.json()));
  }
  async function inspect() {
    const a = await OfflineCore.active();
    if (!a) {
      q('.offline-check').hidden = true;
      setStatus('아직 저장하지 않았어요');
      note.textContent = '약 771MB · Wi-Fi 사용 권장';
      return;
    }
    const c = await caches.open(OfflineCore.cacheName(a.bucket || a.version));
    const m = await OfflineCore.inventory(c, a);
    if (!m) {
      setStatus('저장 목록 누락');
      start.textContent = '지도 다시 받기';
      return;
    }
    const keys = new Set((await c.keys()).map((r) => r.url));
    const complete = m.files.every((f) => keys.has(OfflineCore.fileURL(f).href));
    setStatus(complete ? '오프라인 준비 완료' : '일부 파일 누락 · 이어받기 필요');
    progress.hidden = complete;
    progress.max = m.files.length;
    progress.value = m.files.filter((f) => keys.has(OfflineCore.fileURL(f).href)).length;
    note.textContent = '';
    start.textContent = complete ? '지도 업데이트 확인' : '지도 이어받기';
  }
  async function run(verifyOnly: boolean) {
    if (busy) return;
    const progress = q(verifyOnly ? '#verify-progress' : '#download-progress'),
      note = q(verifyOnly ? '#verify-note' : '#download-note');
    const report = verifyOnly
      ? (s: string) => {
          checkStatus.textContent = s;
        }
      : setStatus;
    checkStatus.textContent = checkNote.textContent = '';
    help.hidden = verifyOnly;
    verify.hidden = verifyOnly;
    note.textContent = '';
    let verified = false;
    controls(true, verifyOnly);
    controller = new AbortController();
    progress.hidden = false;
    progress.value = 0;
    progress.setAttribute('aria-label', verifyOnly ? '저장된 지도 확인 진행률' : '지도 저장 진행률');
    pause.textContent = verifyOnly ? '검사 중지' : '일시중지';
    try {
      await navigator.serviceWorker.ready;
      const action = async () => {
        const active = await OfflineCore.active();
        report(verifyOnly ? '지도 파일 검사 중' : active ? '업데이트 확인 중' : '다운로드 준비 중');
        let manifest: Inventory;
        if (verifyOnly) {
          if (!active) throw Error('먼저 지도를 저장해 주세요.');
          const cache = await caches.open(OfflineCore.cacheName(active.bucket || active.version));
          const saved = await OfflineCore.inventory(cache, active);
          if (!saved) throw Error('저장 목록이 없어요. 지도를 다시 받아 주세요.');
          manifest = saved;
        } else {
          try {
            manifest = await getManifest();
          } catch (e) {
            if (e.name === 'AbortError') throw e;
            report(active ? '업데이트 확인 실패' : '다운로드 준비 실패');
            note.textContent = '인터넷 연결 후 다시 시도해 주세요.';
            return;
          }
        }
        const m = manifest,
          bucket = m.tilesOnly && active ? active.bucket || active.version : m.version,
          c = await caches.open(OfflineCore.cacheName(bucket)),
          sources = verifyOnly ? [] : await OfflineCore.reuseSources(bucket);
        let sameMap = false;
        if (!verifyOnly && m.tilesOnly && active) {
          const previous = await OfflineCore.inventory(c, active).catch((): null => null);
          if (previous) {
            OfflineCore.plan(m, previous);
            sameMap = !!active.bucket && active.version === m.version &&
              previous.files.length === m.files.length &&
              previous.files.every((f, i) => f.path === m.files[i].path && f.sha256 === m.files[i].sha256);
          } else for (const f of m.files) f.keyed = true;
        }
        const list = OfflineCore.listURL(m.tilesOnly ? m.version : undefined);
        const writeList = () => c.put(list,
          new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/json' } }),
        );
        if (!verifyOnly && window.oldTileSource) sources.push(window.oldTileSource);
        if (!verifyOnly) {
          if (navigator.storage?.persist) await navigator.storage.persist();
          const estimate = await navigator.storage?.estimate?.();
          const keys = new Set((await c.keys()).map((r) => r.url));
          const needed = m.files
            .filter((f) => !keys.has(OfflineCore.fileURL(f).href))
            .reduce((n, f) => n + f.bytes, 0);
          if (estimate?.quota && estimate.quota - estimate.usage < needed * 1.1)
            throw Error('저장 공간이 부족합니다. 여유 공간을 확보한 뒤 다시 시도하세요.');
        }
        // Record staged sizes for interrupted downloads. Never overwrite an active list.
        if (!verifyOnly && m.tilesOnly && !(active?.bucket && active.version === m.version))
          await writeList();
        if (!verifyOnly) report(active ? '지도 업데이트 중' : '지도 저장 중');
        let done = 0,
          cursor = 0,
          downloaded = 0;
        const failures: string[] = [];
        async function worker() {
          while (cursor < m.files.length && !controller.signal.aborted) {
            const f = m.files[cursor++],
              url = OfflineCore.fileURL(f);
            try {
              if (verifyOnly) {
                if (!(await OfflineCore.valid(await c.match(url), f)))
                  throw Error('파일 검사 실패: ' + f.path);
              } else {
                const result = await OfflineCore.prepareFile(c, sources, url, f, () => {
                  const u = new URL(f.path, base);
                  u.searchParams.set('offline-network', '1');
                  return fetch(u, { cache: 'no-store', signal: controller.signal });
                });
                if (result !== 'reused') downloaded++;
              }
              done++;
              progress.max = m.files.length;
              progress.value = done;
              note.textContent = Math.floor((100 * done) / m.files.length) + '%';
            } catch (e) {
              if (e.name === 'AbortError') break;
              if (e.name === 'QuotaExceededError') {
                controller.abort();
                throw Error('저장 공간이 부족합니다. 공간 확보 후 이어받아 주세요.');
              }
              failures.push(f.path);
            }
          }
        }
        const results = await Promise.allSettled([worker(), worker(), worker()]);
        const error = results.find((r) => r.status === 'rejected');
        if (error) throw error.reason;
        note.textContent = '';
        if (controller.signal.aborted) {
          report(verifyOnly ? '검사 중지' : '다운로드 일시중지');
          if (!verifyOnly) start.textContent = '지도 이어받기';
          return;
        }
        if (failures.length) {
          report(verifyOnly ? '지도 파일 오류 발견' : '지도 저장 실패');
          if (verifyOnly) setStatus('지도 복구 필요');
          note.textContent = verifyOnly
            ? '인터넷에 연결한 뒤 지도 복구를 눌러 주세요.'
            : '연결을 확인하고 다시 시도해 주세요.';
          start.textContent = verifyOnly ? '지도 복구' : '지도 이어받기';
          return;
        }
        if (verifyOnly) {
          report('검사 완료 · 이상 없음');
          verified = true;
          return;
        }
        if (!sameMap) {
          if (!m.tilesOnly || (active?.bucket && active.version === m.version)) await writeList();
          await OfflineCore.activate(m, m.tilesOnly ? bucket : undefined);
        }
        if (m.tilesOnly) await OfflineCore.storage(true).catch((): void => {});
        if (!sameMap || downloaded) window.dispatchEvent(new Event('offline-map-ready'));
        report(
          !active
            ? '지도 저장 완료'
            : active.version === m.version && !downloaded
              ? '이미 최신 지도예요'
              : '지도 업데이트 완료',
        );
        q('.offline-check').hidden = false;
        start.textContent = '지도 업데이트 확인';
      };
      if (navigator.locks)
        await navigator.locks.request(
          OfflineCore.prefix + 'download',
          { ifAvailable: true },
          async (lock) => {
            if (!lock) throw Error('다른 창에서 다운로드 중입니다. 해당 창에서 진행해 주세요.');
            await action();
          },
        );
      else await action();
    } catch (e) {
      const paused = controller.signal.aborted && e.name === 'AbortError';
      report(paused ? '다운로드 일시중지' : verifyOnly ? '검사 실패' : '지도 저장 실패');
      note.textContent = paused ? '' : e.message || '다시 시도해 주세요.';
      if (paused) start.textContent = '지도 이어받기';
    } finally {
      progress.hidden = true;
      controls(false);
      controller = null;
      if ((q('#map-storage') as HTMLDetailsElement).open) void showStorage();
      if (verifyOnly) {
        verify.hidden = verified;
        if (!q('.offline-check').open) resetCheck();
      }
    }
  }
  const clean = q('#storage-clean') as HTMLButtonElement,
    refresh = q('#storage-refresh') as HTMLButtonElement,
    usage = q('#storage-usage');
  async function showStorage() {
    try {
      const { bytes, spare, unknown, entries } = await OfflineCore.storage();
      const size = (n: number) => n && n < 100000 ? '<0.1 MB' : (n / 1e6).toFixed(1) + ' MB';
      usage.textContent = '사용 중인 지도 ' + size(bytes) + ' · 정리 가능 ' + size(spare) +
        (unknown ? ' 외 크기 미상 ' + unknown + '개' : '');
      clean.disabled = busy || !entries || !navigator.locks;
      if (!navigator.locks) usage.textContent += ' · 이 브라우저에서는 수동 정리를 지원하지 않아요.';
    } catch {
      usage.textContent = '저장 목록 확인 실패 · 지도 업데이트 후 다시 확인해 주세요.';
      clean.disabled = true;
    }
  }
  refresh.onclick = showStorage;
  q('#map-storage').ontoggle = () => {
    if ((q('#map-storage') as HTMLDetailsElement).open) void showStorage();
  };
  clean.onclick = async () => {
    if (busy || !navigator.locks || !window.confirm(
      '이전 지도와 중단된 다운로드를 정리할까요? 현재 지도와 저장한 장소는 유지됩니다.',
    )) return;
    controls(true);
    usage.textContent = '정리 중…';
    try {
      await navigator.locks.request(OfflineCore.prefix + 'download', { ifAvailable: true }, async (lock) => {
        if (!lock) throw Error('다른 창에서 다운로드 중입니다.');
        await OfflineCore.storage(true);
      });
      controls(false);
      await showStorage();
    } catch {
      controls(false);
      usage.textContent = '정리하지 못했어요. 다른 창의 다운로드와 저장 목록을 확인해 주세요.';
    }
  };
  function resetCheck() {
    help.hidden = verify.hidden = false;
    checkStatus.textContent = checkNote.textContent = '';
  }
  q('.offline-check').ontoggle = () => {
    if (!busy && !q('.offline-check').open) resetCheck();
  };
  start.onclick = () => run(false);
  verify.onclick = () => run(true);
  pause.onclick = q('#verify-pause').onclick = () => controller?.abort();
  window.addEventListener('beforeunload', (e) => {
    if (busy) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  if (!isSecureContext || !('serviceWorker' in navigator) || !('caches' in window)) {
    setStatus('HTTPS 주소로 접속해 주세요');
    note.textContent = '이 브라우저에서는 오프라인 저장을 사용할 수 없습니다.';
    start.disabled = true;
    verify.disabled = true;
    return;
  }
  start.disabled = true;
  verify.disabled = true;
  try {
    const registration = await navigator.serviceWorker.register(new URL('sw.js', base), {
      scope: base.pathname,
      updateViaCache: 'none',
    });
    if (registration) updates = watchAppUpdates(registration);
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) =>
        setTimeout(() => reject(Error('저장 기능 준비 시간이 초과되었습니다.')), 90000),
      ),
    ]);
    try {
      await inspect();
    } catch {
      setStatus('저장 목록 오류');
      start.textContent = '지도 다시 받기';
    }
    start.disabled = false;
    verify.disabled = false;
  } catch (e) {
    setStatus('오프라인 준비 실패');
    note.textContent = '인터넷 연결 후 앱을 다시 열어 주세요.';
  }
})();
