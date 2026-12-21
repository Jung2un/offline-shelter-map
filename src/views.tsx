import { memo, ReactNode } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Transfer, TransferProps } from './transfer';

// The native dialogs and keyboard handlers read the DOM immediately after painting.
const roots = new WeakMap<HTMLElement, Root>();
function paint(el: HTMLElement, view: ReactNode) {
  let root = roots.get(el);
  if (!root) {
    root = createRoot(el);
    roots.set(el, root);
  }
  flushSync(() => root.render(view));
}
function Icon({ name }: { name: string }) {
  return (
    <svg className={'icon ' + (name === 'shopping-cart' ? 'cart-icon' : '')} aria-hidden="true">
      <use href={'#i-' + name} />
    </svg>
  );
}
const icons = {
  shelter: 'house',
  mart: 'shopping-cart',
  custom: 'star',
  station: 'train-front',
  region: 'map-pin',
};
const labels = { shelter: '대피소', mart: '마트', custom: '내 장소', station: '역', region: '지역' };
const PlaceRow = memo(function PlaceRow({
  place: p,
  saved,
  distance,
}: {
  place: Place;
  saved: boolean;
  distance: string;
}) {
  return (
    <button className="place" data-id={p.id} role="listitem">
      <span className={'place-icon ' + p.kind}>
        <Icon name={icons[p.kind]} />
      </span>
      <span className="place-content">
        <strong>
          {p.retired ? `[${p.status}] ` : null}
          {p.name} {saved && <Icon name="star" />}
        </strong>
        <p>{p.address || '주소 미등록'}</p>
        <small>
          {p.district} ·{' '}
          {p.kind === 'shelter' ? '민방위 대피시설' : p.kind === 'custom' ? '내가 추가한 장소' : '마트'}
          {p.underground === true ? ' · 지하 확인' : ''}
        </small>
      </span>
      <span className="distance">{distance}</span>
    </button>
  );
});
export function results(
  el: HTMLElement,
  rows: (Place & { d: number; place: Place })[],
  saved: Set<string>,
  onlySaved: boolean,
  fmt: (d: number) => string,
) {
  paint(
    el,
    rows.length ? (
      rows.map((p) => (
        <PlaceRow key={p.id} place={p.place} saved={saved.has(p.id)} distance={fmt(p.d)} />
      ))
    ) : (
      <div className="empty">
        {onlySaved ? (
          '아직 저장한 장소가 없어요.'
        ) : (
          <>
            이 지도 안에는 해당 장소가 없습니다.
            <br />
            지도를 움직이거나 확대해 보세요.
          </>
        )}
      </div>
    ),
  );
}
export type Suggestion = { name: string; kind?: keyof typeof labels; address?: string; id?: string };
export function suggestions(el: HTMLElement, rows: Suggestion[], more: boolean) {
  paint(
    el,
    <>
      {rows.length ? (
        rows.map((p, i) => (
          <button key={p.id || p.name} className="suggestion" data-result={i}>
            <span className={'suggestion-symbol ' + (p.kind || 'region')}>
              <Icon name={icons[p.kind || 'region']} />
            </span>
            <span>
              <strong>{p.name}</strong>
              <small>{!p.kind ? '이 지역 지도로 이동' : p.address || '주소 미등록'}</small>
              <em>{labels[p.kind || 'region']}</em>
            </span>
            <span className="suggestion-arrow">↗</span>
          </button>
        ))
      ) : (
        <div className="search-empty">
          <b>검색 결과가 없어요</b>
          <p>지역명이나 도로명으로 다시 찾아보세요.</p>
        </div>
      )}
      {more && (
        <button className="search-more" data-more="true">
          검색 결과 더 보기
        </button>
      )}
    </>,
  );
}
export function recent(el: HTMLElement, items: string[], clear: () => void) {
  paint(
    el,
    <>
      {items.length > 0 && (
        <>
          <div className="suggestion-heading">
            <strong>최근 검색</strong>
            <button id="clear-recent" className="quiet" onClick={clear}>
              전체 지우기
            </button>
          </div>
          <div className="recent-chips">
            {items.map((item, i) => (
              <button key={i} data-recent={i}>
                {item}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="suggestion-heading">
        <strong>지역으로 이동</strong>
      </div>
      <div className="quick-regions">
        <button data-region="서울특별시">
          서울<span>25개 구 →</span>
        </button>
        <button data-region="경기도">
          경기<span>31개 시·군 →</span>
        </button>
      </div>
      <p className="search-hint">장소명이나 주소 일부만 입력해도 찾을 수 있어요.</p>
    </>,
  );
}
export function regions(el: HTMLElement, entries: string[][], selected: string) {
  paint(
    el,
    entries.length ? (
      entries.map(([value, label]) => (
        <button
          key={value}
          type="button"
          className={'region-option ' + (value === selected ? 'selected' : '')}
          data-region-value={value}
          aria-pressed={value === selected}
        >
          <span>{label}</span>
          <span aria-hidden="true">{selected === value && <Icon name="check" />}</span>
        </button>
      ))
    ) : (
      <p className="region-empty">일치하는 지역이 없습니다.</p>
    ),
  );
}
export function lines(el: HTMLElement, lines: TransitLine[], draft: Set<string>) {
  paint(
    el,
    lines.map((l) => (
      <button
        key={l.id}
        className={'line-choice ' + (draft.has(l.id) ? 'selected' : '')}
        data-line={l.id}
        aria-pressed={draft.has(l.id)}
      >
        <i style={{ background: l.color }} />
        <span>{l.name}</span>
        <b aria-hidden="true">{draft.has(l.id) && <Icon name="check" />}</b>
      </button>
    )),
  );
}
export function kit(
  el: HTMLElement,
  groups: [string, string, string[][]][],
  briefs: Record<string, string>,
  checked: Set<string>,
) {
  paint(
    el,
    groups.map(([title, , items]) => (
      <section key={title} className="guide-group">
        <h3>{title}</h3>
        {items.map(([id, label, note]) => (
          <div className="kit-row" key={id}>
            <label className="kit-item">
              <input type="checkbox" data-kit={id} defaultChecked={checked.has(id)} />
              <span>
                <b>{label}</b>
                <small>{briefs[id]}</small>
              </span>
            </label>
            <details className="kit-detail">
              <summary aria-label={label + ' 자세히'}>자세히</summary>
              <p>{note}</p>
            </details>
          </div>
        ))}
      </section>
    )),
  );
}
export function transfer(el: HTMLElement, places: Place[], onMerge: TransferProps['onMerge']) {
  paint(el, <Transfer places={places} onMerge={onMerge} />);
}
