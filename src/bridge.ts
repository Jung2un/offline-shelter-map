import { snapshot } from './backup';
export const oldOrigin = 'https://jung2un.github.io';
export const destination = 'https://offmap-kr.vercel.app';
export const legacy =
  location.origin === oldOrigin && location.pathname.startsWith('/offline-shelter-map/');
const tile = /^data\/tiles\/\d+\/\d+\/\d+\.json$/;

// The sender only answers its own newly opened window. No coordinates in URLs.
export function send(report: (text: string) => void) {
  const data = snapshot(localStorage);
  const child = window.open(destination + '/#transfer', '_blank');
  if (!child) {
    report('새 창을 열 수 없어요. 장소 백업 파일을 이용해 주세요.');
    return;
  }
  const cancel = () => window.removeEventListener('message', ready);
  const timeout = setTimeout(() => {
    cancel();
    report('연결이 지연됩니다. 장소 백업 파일로 옮겨 주세요.');
  }, 90000);
  function ready(e: MessageEvent) {
    if (e.origin !== destination || e.source !== child || e.data !== 'offmap-ready') return;
    clearTimeout(timeout);
    cancel();
    const { port1, port2 } = new MessageChannel();
    const cache = OfflineCore.active()
      .then((a) => (a ? caches.open(OfflineCore.cacheName(a.version)) : null))
      .catch((): null => null);
    port1.onmessage = async ({ data: path }) => {
      if (typeof path !== 'string' || !tile.test(path)) return;
      let bytes: ArrayBuffer | undefined;
      try {
        const response = await (await cache)?.match(new URL(path, location.href));
        if (response?.ok) bytes = await response.arrayBuffer();
      } catch {}
      port1.postMessage({ path, bytes }, bytes ? [bytes] : []);
    };
    child.postMessage({ type: 'offmap-import', data }, destination, [port2]);
    report('새 주소에서 저장이 끝날 때까지 이 창을 열어 두세요.');
  }
  window.addEventListener('message', ready);
  report('새 주소에 연결 중…');
}

// Expose tiles as a read-only cache. OfflineCore checks each size and SHA-256
// against the new deployment before accepting it, or fetches a fresh copy.
export function tileSource(port: MessagePort) {
  const pending = new Map<string, (bytes?: ArrayBuffer) => void>();
  let connected = true;
  port.onmessage = ({ data }) => pending.get(data.path)?.(data.bytes);
  return {
    async match(url: URL): Promise<Response | undefined> {
      const path = url.pathname.slice(1);
      if (!connected || !tile.test(path)) return;
      return new Promise((resolve) => {
        const timeout = setTimeout(() => {
          connected = false;
          port.close();
          for (const finish of pending.values()) finish();
        }, 5000);
        pending.set(path, (bytes) => {
          clearTimeout(timeout);
          pending.delete(path);
          resolve(
            bytes instanceof ArrayBuffer
              ? new Response(bytes, { headers: { 'Content-Type': 'application/json' } })
              : undefined,
          );
        });
        port.postMessage(path);
      });
    },
  };
}
