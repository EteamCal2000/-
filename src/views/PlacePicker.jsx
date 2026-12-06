import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n.js'
import { PLACES, placeLabel, placeMatches, isKnownPlace, getFavPlaces, toggleFavPlace } from '../lib/core.js'

// 장소 선택: 검색 + 즐겨찾기(★, 이 기기에 저장) + '기타' 직접 입력
//   mode 'pick'  : 팟 만들기 (직접 입력 가능)
//   mode 'filter': 목록 필터 ('전체' 포함, 지금 올라온 팟의 직접 입력 장소도 보여줌)
export default function PlacePicker({ value, onChange, label, mode = 'pick', extraPlaces = [] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={`place-btn ${value ? '' : 'empty'}`} onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span className="place-cap">{label}</span>
        <span className="place-val">{value ? placeLabel(value) : t('전체')}</span>
      </button>
      {open && createPortal(
        <PlaceSheet value={value} label={label} mode={mode} extraPlaces={extraPlaces}
          onClose={() => setOpen(false)} onPick={(v) => { onChange(v); setOpen(false) }} />,
        document.body,
      )}
    </>
  )
}

function PlaceSheet({ value, label, mode, extraPlaces, onPick, onClose }) {
  const [q, setQ] = useState('')
  const [favs, setFavs] = useState(getFavPlaces())
  const [custom, setCustom] = useState(null) // 직접 입력 중인 값 (null = 닫힘)
  const inputRef = useRef(null)

  const all = useMemo(() => {
    const set = new Set([...PLACES, ...extraPlaces.filter(Boolean), ...favs])
    return [...set]
  }, [extraPlaces, favs])
  const hits = all.filter((p) => placeMatches(p, q))
  const favHits = hits.filter((p) => favs.includes(p))
  const restHits = hits.filter((p) => !favs.includes(p))
  const query = q.trim()
  const exact = all.some((p) => p === query || placeLabel(p) === query)

  const Row = ({ name }) => (
    <li className={`place-row ${name === value ? 'on' : ''}`}>
      <button type="button" className="place-pick" onClick={() => onPick(name)}>
        <span>{placeLabel(name)}</span>
        {!isKnownPlace(name) && <small className="place-tag">{t('직접 입력')}</small>}
        {name === value && <span className="place-check" aria-label={t('선택됨')}>✓</span>}
      </button>
      <button type="button" className={`star ${favs.includes(name) ? 'on' : ''}`}
        aria-label={favs.includes(name) ? t('즐겨찾기에서 빼기') : t('즐겨찾기에 추가')} aria-pressed={favs.includes(name)}
        onClick={() => setFavs(toggleFavPlace(name))}>{favs.includes(name) ? '★' : '☆'}</button>
    </li>
  )

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet place-sheet" role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()}>
        <h3>{t('{label} 고르기', { label })}</h3>
        <input ref={inputRef} type="search" className="place-search" autoFocus placeholder={t('장소 검색 (예: 역, 터미널, 양덕)')}
          value={q} onChange={(e) => { setQ(e.target.value); setCustom(null) }} />

        <div className="place-scroll">
          {mode === 'filter' && !query && (
            <ul className="place-list">
              <li className={`place-row ${!value ? 'on' : ''}`}>
                <button type="button" className="place-pick" onClick={() => onPick('')}>
                  <span>{t('전체')}</span>{!value && <span className="place-check">✓</span>}
                </button>
              </li>
            </ul>
          )}

          {favHits.length > 0 && <>
            <p className="place-sec">★ {t('즐겨찾기')}</p>
            <ul className="place-list">{favHits.map((p) => <Row key={p} name={p} />)}</ul>
          </>}

          {restHits.length > 0 && <>
            <p className="place-sec">{query ? t('검색 결과') : t('장소')}</p>
            <ul className="place-list">{restHits.map((p) => <Row key={p} name={p} />)}</ul>
          </>}

          {hits.length === 0 && <p className="muted place-empty">{t('“{q}”에 맞는 장소가 없어요.', { q: query })}</p>}

          {mode === 'pick' && (
            <div className="place-custom">
              {custom === null ? (
                <button type="button" className="btn wide" onClick={() => setCustom(query)}>
                  {query && !exact ? t('“{q}” 직접 입력해서 쓰기', { q: query }) : t('기타 · 목록에 없는 곳 직접 입력')}
                </button>
              ) : (
                // 팟 만들기 폼 안에서 열리므로 <form>을 중첩하지 않고 Enter 키로 처리
                <div className="row gap">
                  <input className="grow" autoFocus maxLength={30} placeholder={t('예: 로뎀관 앞')} value={custom}
                    onChange={(e) => setCustom(e.target.value)} aria-label={t('장소 직접 입력')}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (custom.trim()) onPick(custom.trim().slice(0, 30)) } }} />
                  <button type="button" className="btn solid" disabled={!custom.trim()} onClick={() => onPick(custom.trim().slice(0, 30))}>{t('정하기')}</button>
                </div>
              )}
            </div>
          )}
        </div>

        <button type="button" className="btn ghost wide" onClick={onClose}>{t('닫기')}</button>
      </div>
    </div>
  )
}
