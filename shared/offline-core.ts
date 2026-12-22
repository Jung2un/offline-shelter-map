interface AssetFile {
  path: string;
  bytes: number;
  sha256: string;
}
interface Inventory {
  version: string;
  files: AssetFile[];
  totalBytes: number;
}
interface FileSource {
  match(url: URL): Promise<Response | undefined>;
}
/* Shared by the page and worker. Cache names are scoped to this app URL. */
var OfflineCore = (function (root: typeof globalThis) {
  const prefix =
    'shelter-' + new URL('.', root.location.href).pathname.replace(/[^a-z0-9]/gi, '_') + '-';
  const meta = prefix + 'meta',
    pointer = new URL('__offline_active__', new URL('.', root.location.href)).href;
  const cacheName = (v: string) => prefix + 'data-' + v;
  async function digest(buffer: BufferSource) {
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');
  }
  async function valid(response: Response | undefined, file: AssetFile) {
    if (!response || !response.ok) return false;
    const b = await response.clone().arrayBuffer();
    return b.byteLength === file.bytes && (await digest(b)) === file.sha256;
  }
  async function active(): Promise<{ version: string; totalBytes: number; count: number } | null> {
    const r = await (await caches.open(meta)).match(pointer);
    return r ? await r.json() : null;
  }
  async function activate(manifest: Inventory) {
    await (
      await caches.open(meta)
    ).put(
      pointer,
      new Response(
        JSON.stringify({
          version: manifest.version,
          totalBytes: manifest.totalBytes,
          count: manifest.files.length,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    // The verified map is committed. Cleanup failures must not undo activation.
    try {
      for (const name of await otherSnapshots(manifest.version)) {
        if ((await active())?.version !== manifest.version) break;
        await caches.delete(name).catch(() => false);
      }
    } catch {
      // Retry on the next successful update, even for the same version.
    }
  }
  // Read the completed snapshot directly, including before a worker controls the page.
  async function saved(url: string) {
    const a = await active();
    if (!a) return null;
    return (await caches.open(cacheName(a.version))).match(url);
  }
  // Only exact map cache names for this app are eligible for reuse or deletion.
  async function otherSnapshots(version: string) {
    const target = cacheName(version),
      data = cacheName('');
    return (await caches.keys()).filter(
      (name) =>
        name !== target && name.startsWith(data) && /^v[0-9a-f]{16}$/.test(name.slice(data.length)),
    );
  }
  async function reuseSources(version: string): Promise<FileSource[]> {
    return Promise.all((await otherSnapshots(version)).map((name) => caches.open(name)));
  }
  async function prepareFile(
    cache: Cache,
    sources: FileSource[],
    url: URL,
    file: AssetFile,
    download: () => Promise<Response>,
  ) {
    if (await valid(await cache.match(url), file)) return 'reused';
    for (const source of sources) {
      const r = await source.match(url);
      if (r && (await valid(r, file))) {
        await cache.put(url, r);
        if (!(await valid(await cache.match(url), file)))
          throw Error('저장 파일 확인 실패: ' + file.path);
        return 'reused';
      }
    }
    const r = await download();
    if (!(await valid(r, file))) throw Error('파일 검사 실패: ' + file.path);
    await cache.put(url, r);
    if (!(await valid(await cache.match(url), file))) throw Error('저장 파일 확인 실패: ' + file.path);
    return 'downloaded';
  }
  function validateManifest(data: unknown): Inventory {
    const m = data as Inventory;
    if (!m || !/^v[0-9a-f]{16}$/.test(m.version) || !Array.isArray(m.files) || !m.files.length)
      throw Error('다운로드 목록이 올바르지 않습니다.');
    const seen = new Set();
    for (const f of m.files) {
      if (
        !/^[a-zA-Z0-9_./-]+$/.test(f.path) ||
        f.path.startsWith('/') ||
        f.path.split('/').includes('..') ||
        seen.has(f.path) ||
        !Number.isSafeInteger(f.bytes) ||
        f.bytes < 0 ||
        !/^[0-9a-f]{64}$/.test(f.sha256)
      )
        throw Error('잘못된 자산 목록');
      seen.add(f.path);
    }
    if (!seen.has('index.html')) throw Error('첫 화면 파일 누락');
    return m;
  }
  return {
    prefix,
    meta,
    pointer,
    cacheName,
    digest,
    valid,
    active,
    activate,
    saved,
    reuseSources,
    prepareFile,
    validateManifest,
  };
})(globalThis);
