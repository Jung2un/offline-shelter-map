import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Backup, merge, snapshot, validate } from './backup';
import { oldOrigin, destination, legacy, send, tileSource } from './bridge';
export type TransferProps = { places: Place[]; onMerge: (pins: Place[], ids: string[]) => void };
export function Transfer({ places, onMerge }: TransferProps) {
  const [message, report] = useState('');
  const [incoming, setIncoming] = useState<Backup | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [receiving] = useState(() => location.origin === destination && location.hash === '#transfer');
  const [notice, setNotice] = useState(() => {
    try {
      return legacy && navigator.onLine && !localStorage.getItem('offmap-notice');
    } catch {
      return false;
    }
  });
  function dismiss() {
    setNotice(false);
    try {
      localStorage.setItem('offmap-notice', '1');
    } catch {}
  }
  useEffect(() => {
    if (!receiving) return;
    document.querySelector<HTMLButtonElement>('#info')?.click();
    history.replaceState(null, '', location.pathname + location.search);
    const parent = window.opener;
    if (!parent) {
      report('이전 앱에서 백업한 장소 파일을 선택해 주세요.');
      return;
    }
    function accept(e: MessageEvent) {
      if (
        e.source !== parent ||
        e.origin !== oldOrigin ||
        e.data?.type !== 'offmap-import' ||
        !e.ports[0]
      )
        return;
      cleanup();
      try {
        setIncoming(validate(e.data.data));
        window.oldTileSource = tileSource(e.ports[0]);
        report(
          '두 창을 열어 두고 아래에서 지도를 저장하세요. 기존 파일을 복사하고 부족한 파일만 내려받아요. 연결이 끊기면 최대 771MB를 사용해요.',
        );
      } catch {
        report('장소를 읽지 못했어요. 백업 파일을 확인해 주세요.');
      }
    }
    const timer = setTimeout(() => {
      cleanup();
      report('연결할 수 없어요. 장소 파일을 가져와 주세요.');
    }, 15000);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener('message', accept);
    }
    window.addEventListener('message', accept);
    parent.postMessage('offmap-ready', oldOrigin);
    return cleanup;
  }, []);
  function backup() {
    try {
      const link = document.createElement('a');
      link.download = 'offmap-places.json';
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(snapshot(localStorage))], { type: 'application/json' }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      report(
        '새 앱의 지도 설정에서 이 파일을 가져오세요. 위치와 검색 기록이 포함되어 있으니 안전하게 보관해 주세요.',
      );
    } catch {
      report('저장한 장소를 읽을 수 없어요.');
    }
  }
  async function read(file: File) {
    setIncoming(null);
    try {
      if (file.size > 8 * 1024 * 1024) throw Error();
      setIncoming(validate(JSON.parse(await file.text())));
      report('');
    } catch {
      report('올바른 장소 백업 파일을 선택해 주세요.');
    }
  }
  function apply() {
    if (!incoming) return;
    try {
      const result = merge(localStorage, incoming, new Set(places.map((p) => p.id)));
      onMerge(result.allPins, result.ids);
      setIncoming(null);
      report(
        (result.added ? result.added + '곳 추가 완료. ' : '설정을 확인하고 기존 장소를 유지했어요. ') +
          (result.missing ? result.missing + '곳은 현재 목록에 없어요. ' : '') +
          (window.oldTileSource
            ? '두 창을 열어 둔 채 아래에서 지도를 저장하세요. 연결이 끊기면 최대 771MB를 사용해요.'
            : '아래에서 오프라인 지도를 저장하세요.'),
      );
    } catch {
      report('저장하지 못했어요. 저장 공간과 브라우저 권한을 확인해 주세요.');
    }
  }
  return (
    <>
      {notice &&
        createPortal(
          <aside className="move-notice">
            <button
              onClick={() => {
                dismiss();
                document.querySelector<HTMLButtonElement>('#info')?.click();
              }}
            >
              새 주소로 지도와 장소 옮기기
            </button>
            <button aria-label="이전 안내 닫기" onClick={dismiss}>
              <svg className="icon" aria-hidden="true">
                <use href="#i-x" />
              </svg>
            </button>
          </aside>,
          document.querySelector('.map-dock')!,
        )}
      <details open={legacy || receiving} className="transfer-panel">
        <summary>{legacy ? '새 주소로 옮기기' : '저장한 장소 옮기기'}</summary>
        {legacy ? (
          <>
            <p>
              즐겨찾기, 핀, 최근 검색, 준비물 체크와 노선 설정을 복사해요. 기존 앱의 데이터는 그대로
              남아요.
            </p>
            <button
              className="primary"
              onClick={() => {
                try {
                  send(report);
                } catch {
                  report('이전 앱의 장소를 읽을 수 없어요.');
                }
              }}
            >
              offmap-kr.vercel.app으로 옮기기
            </button>
            <p>
              홈 화면 앱은 장소를 백업한 뒤{' '}
              <a href={destination} target="_blank" rel="noopener">
                새 주소
              </a>
              를 홈 화면에 추가하고 그 앱에서 가져오세요.
            </p>
          </>
        ) : (
          <p>
            기존 앱의 지도 설정에서 백업한 파일을 불러와요. 장소·최근 검색·준비물은 합치고, 노선은 이
            앱의 설정을 우선해요.
          </p>
        )}
        <div>
          <button onClick={backup}>장소·설정 백업</button>
          <button onClick={() => input.current?.click()}>백업 가져오기</button>
        </div>
        <input
          hidden
          type="file"
          accept=".json,application/json"
          ref={input}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void read(file);
          }}
        />
        {incoming && (
          <div>
            <button className="primary" onClick={apply}>
              즐겨찾기 {incoming.saved.length}곳 · 핀 {incoming.pins.length}개 합치기
            </button>
            <button
              onClick={() => {
                setIncoming(null);
                report('');
              }}
            >
              취소
            </button>
          </div>
        )}
        <p role="status">{message}</p>
      </details>
    </>
  );
}
