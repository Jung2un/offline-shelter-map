interface Snapshot {
  version: string;
  bucket?: string;
  totalBytes: number;
  count: number;
}
interface AssetFile {
  keyed?: boolean;
  path: string;
  bytes: number;
  sha256: string;
}
interface Inventory {
  mapVersion?: string;
  tilesOnly?: boolean;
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
  async function active(): Promise<Snapshot | null> {
    const r = await (await caches.open(meta)).match(pointer);
    return r ? await r.json() : null;
  }
  async function activate(manifest: Inventory, bucket?: string) {
    await (
      await caches.open(meta)
    ).put(
      pointer,
      new Response(
        JSON.stringify({
          version: manifest.version,
          bucket,
          totalBytes: manifest.totalBytes,
          count: manifest.files.length,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    // The verified map is committed. Cleanup failures must not undo activation.
    try {
      for (const name of await otherSnapshots(bucket || manifest.version)) {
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
    const cache = await caches.open(cacheName(a.bucket || a.version));
    if (!a.bucket) return cache.match(url);
    const id = a.bucket + '/' + a.version;
    if (lookup?.id !== id) {
      const m = await inventory(cache, a);
      if (!m) return null;
      lookup = { id, keys: new Map(m.files.map((f) => [new URL(f.path, base).href, fileURL(f).href])) };
    }
    const key = lookup.keys.get(url);
    return key ? cache.match(key) : null;
  }
  // A small active pointer selects one immutable inventory in the original cache.
  // Legacy URLs remain valid. Only changed tiles need a second key before commit.
  const base = new URL('.', root.location.href);
  let lookup: { id: string; keys: Map<string, string> } | undefined;
  function fileURL(f: AssetFile) {
    const url = new URL(f.path, base);
    if (f.keyed) url.searchParams.set('sha256', f.sha256);
    return url;
  }
  function listURL(version?: string) {
    const url = new URL('offline-manifest.json', base);
    if (version) url.searchParams.set('map', version);
    return url;
  }
  async function inventory(cache: Cache, a: Snapshot) {
    const r = await cache.match(listURL(a.bucket ? a.version : undefined));
    if (!r) return null;
    const m = validateManifest(await r.json());
    if (m.version !== a.version || m.files.length !== a.count) throw Error('저장 목록 오류');
    return m;
  }
  function mapOnly(m: Inventory): Inventory {
    if (!m.mapVersion) return m;
    const files = m.files.filter((f) => isMap(f.path)).map(({ path, bytes, sha256 }) => ({
      path, bytes, sha256,
    }));
    return validateManifest({
      version: m.mapVersion, tilesOnly: true, files,
      totalBytes: files.reduce((n, f) => n + f.bytes, 0),
    });
  }
  function isMap(path: string) {
    return path === 'data/tile-index.json' || path.startsWith('data/tiles/');
  }
  function plan(m: Inventory, previous: Inventory | null) {
    const old = new Map(previous?.files.map((f) => [f.path, f]));
    for (const f of m.files) {
      const prior = old.get(f.path);
      f.keyed = !!prior && (prior.keyed === true || prior.sha256 !== f.sha256);
    }
  }
  // Only delete unreferenced entries after reading the committed inventory.
  async function storage(clean = false) {
    const a = await active();
    let bytes = 0, spare = 0, unknown = 0, entries = 0;
    const bucket = a && (a.bucket || a.version);
    const names = await otherSnapshots('');
    if (a && !names.includes(cacheName(bucket!))) throw Error('저장 지도 누락');
    for (const name of names) {
      const cache = await caches.open(name);
      const current = a && name === cacheName(bucket!) ? a : null;
      const keep = new Set<string>();
      if (current) {
        const m = await inventory(cache, current);
        if (!m) throw Error('저장 목록 누락');
        keep.add(listURL(current.bucket ? current.version : undefined).href);
        for (const f of m.files) keep.add(fileURL(f).href);
        bytes = m.files.reduce((n, f) => n + f.bytes, 0);
      }
      const keys = await cache.keys();
      const sizes = new Map<string, number>();
      for (const key of keys) {
        if (keep.has(key.url) || !key.url.startsWith(listURL().href)) continue;
        try {
          const r = await cache.match(key.url);
          if (r) for (const f of validateManifest(await r.json()).files)
            sizes.set(fileURL(f).href, f.bytes);
        } catch { /* Interrupted legacy downloads may lack metadata. */ }
      }
      const obsolete = keys.filter((key) => !keep.has(key.url));
      entries += obsolete.length;
      for (const key of obsolete) {
        if (key.url.startsWith(listURL().href)) continue;
        if (sizes.has(key.url)) spare += sizes.get(key.url)!;
        else unknown++;
      }
      if (!clean) continue;
      const now = await active();
      if (now?.version !== a?.version || now?.bucket !== a?.bucket) throw Error('지도 변경 중');
      if (!current) await caches.delete(name);
      else for (let i = 0; i < obsolete.length; i += 12)
        await Promise.all(obsolete.slice(i, i + 12).map((key) => cache.delete(key.url)));
    }
    return { bytes, spare, unknown, entries };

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
      const r = await source.match(new URL(file.path, base));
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
    if (m.tilesOnly) {
      if (!seen.has('data/tile-index.json') || !m.files.every((f) => isMap(f.path)) ||
          !m.files.some((f) => f.path.startsWith('data/tiles/'))) throw Error('지도 목록 오류');
    } else if (!seen.has('index.html')) throw Error('첫 화면 파일 누락');
    return m;
  }
  return {
    mapOnly, plan, storage, inventory, fileURL, listURL,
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
