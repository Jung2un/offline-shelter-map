export type Backup = {
  format: 'offmap-1';
  saved: string[];
  pins: Place[];
  recent?: string[];
  kit?: string[];
  lines?: string[];
};
function strings(value: unknown) {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length > 1000 ||
    value.some((item) => typeof item !== 'string' || item.length > 4096)
  )
    return invalid();
  return [...new Set<string>(value)];
}
const invalid = () => {
  throw Error('올바른 오프맵 장소 백업 파일을 선택해 주세요.');
};
function pin(p: Place): Place {
  if (
    !p ||
    typeof p.id !== 'string' ||
    !/^custom-[a-z0-9-]{1,100}$/i.test(p.id) ||
    typeof p.name !== 'string' ||
    !p.name.trim() ||
    p.name.length > 60 ||
    !Number.isFinite(p.lat) ||
    !Number.isFinite(p.lon) ||
    Math.abs(p.lat) > 90 ||
    Math.abs(p.lon) > 180
  )
    invalid();
  return {
    id: p.id,
    name: p.name,
    lat: p.lat,
    lon: p.lon,
    kind: 'custom',
    region: '',
    district: '내 장소',
    address: '지도에서 직접 지정한 위치',
  };
}
export function validate(data: unknown): Backup {
  const b = data as Backup;
  if (
    !b ||
    b.format !== 'offmap-1' ||
    !Array.isArray(b.saved) ||
    !Array.isArray(b.pins) ||
    b.saved.length + b.pins.length > 60000 ||
    b.saved.some((id) => typeof id !== 'string' || !id || id.length > 200)
  )
    invalid();
  const pins = b.pins.map(pin);
  if (new Set(pins.map((p) => p.id)).size !== pins.length) invalid();
  return {
    format: 'offmap-1',
    recent: strings(b.recent),
    kit: strings(b.kit),
    lines: strings(b.lines),
    saved: [...new Set(b.saved.filter((id) => !id.startsWith('custom-')))],
    pins,
  };
}
export function snapshot(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Backup {
  const read = (key: string) => {
    const raw = storage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  };
  return validate({
    format: 'offmap-1',
    saved: read('saved') ?? [],
    pins: read('custom-places') ?? [],
    recent: read('recent-searches'),
    kit: read('emergency-kit-v1'),
    lines: read('transit-lines'),
  });
}
export function merge(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  incoming: Backup,
  known: Set<string>,
) {
  const local = snapshot(storage);
  // Retain existing raw objects and all IDs, including currently unavailable facilities.
  const originals: Place[] = JSON.parse(storage.getItem('custom-places') ?? '[]');
  const pins = new Map<string, Place>(originals.map((p) => [p.id, p]));
  const saved = new Set<string>(JSON.parse(storage.getItem('saved') ?? '[]'));
  const previousCount = saved.size;
  let missing = 0;
  let newlyUnavailable = 0;
  for (const id of incoming.saved) {
    if (!known.has(id)) {
      missing++;
      if (!saved.has(id)) newlyUnavailable++;
    }
    saved.add(id);
  }
  for (const p of incoming.pins) {
    let id = p.id;
    // A renamed pin on the destination must survive. Keep both and make retries idempotent.
    for (let i = 1; pins.has(id); i++) {
      const existing = pins.get(id)!;
      if (existing.name === p.name && existing.lat === p.lat && existing.lon === p.lon) break;
      id = p.id.slice(0, 90) + '-' + i;
    }
    if (!pins.has(id)) pins.set(id, { ...p, id });
  }
  const ids = [...saved],
    allPins = [...pins.values()];
  const changes = new Map<string, unknown>();
  if (saved.size > previousCount) changes.set('saved', ids);
  if (pins.size > local.pins.length) changes.set('custom-places', allPins);
  if (incoming.recent?.length)
    changes.set('recent-searches', [...new Set([...(local.recent ?? []), ...incoming.recent])]);
  if (incoming.kit?.length)
    changes.set('emergency-kit-v1', [...new Set([...(local.kit ?? []), ...incoming.kit])]);
  // An empty selection deliberately hides all lines.
  if (incoming.lines !== undefined && local.lines === undefined)
    changes.set('transit-lines', incoming.lines);
  const undo: [string, string | null][] = [];
  try {
    for (const [key, value] of changes) {
      const old = storage.getItem(key),
        next = JSON.stringify(value);
      if (old === next) continue;
      storage.setItem(key, next);
      undo.push([key, old]);
    }
  } catch (error) {
    for (const [key, value] of undo.reverse()) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
    }
    throw error;
  }
  return {
    ids,
    allPins: allPins.map(pin),
    missing,
    added: ids.length + allPins.length - previousCount - local.pins.length - newlyUnavailable,
  };
}
