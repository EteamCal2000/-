import { useMemo, useState } from 'react'
import { api } from '../api/index.js'
import { useLive, go, LoadError } from '../App.jsx'
import { t } from '../i18n.js'
import { podState, stateLabel, fmtDate, fmtTime, myDebt, placeLabel, isKnownPlace, placeFilterMatch } from '../lib/core.js'
import { DebtNotice } from './PodView.jsx'
import PlacePicker from './PlacePicker.jsx'
import Seats from './Seats.jsx'

const DAYS = [
  { k: 'all', label: '전체' },
  { k: 'today', label: '오늘' },
  { k: 'tomorrow', label: '내일' },
]

export default function ListView({ me }) {
  // 로그인 상태가 바뀌면 다시 불러온다 (탑승 요청은 본인·모집자에게만 보이므로)
  const { data: pods, error, reload } = useLive(() => api.listPods(), [me.id])
  const [origin, setOrigin] = useState('')
  const [dest, setDest] = useState('')
  const [day, setDay] = useState('all')
  const [onlyOpen, setOnlyOpen] = useState(true)

  const mine = useMemo(() => (pods || []).filter((p) =>
    p.members.some((m) => m.user_id === me.id && m.boarded !== false) && ['open', 'full', 'departed'].includes(podState(p))), [pods, me.id])
  // 내가 보낸, 아직 기다리는 탑승 요청
  const waiting = useMemo(() => (pods || []).filter((p) =>
    (p.requests || []).some((r) => r.user_id === me.id && r.status === 'pending') && podState(p) !== 'cancelled'), [pods, me.id])
  // 직접 입력으로 올라온 장소도 필터에서 고를 수 있게
  const customPlaces = useMemo(() => [...new Set((pods || []).flatMap((p) => [p.origin, p.dest]).filter((x) => !isKnownPlace(x)))], [pods])

  const shown = useMemo(() => {
    const today = new Date()
    const tmr = new Date(); tmr.setDate(today.getDate() + 1)
    return (pods || []).filter((p) => {
      const s = podState(p)
      if (s === 'cancelled' || s === 'expired') return false
      if (onlyOpen && s !== 'open') return false
      if (!placeFilterMatch(p.origin, origin)) return false
      if (!placeFilterMatch(p.dest, dest)) return false
      const d = new Date(p.depart_at).toDateString()
      if (day === 'today' && d !== today.toDateString()) return false
      if (day === 'tomorrow' && d !== tmr.toDateString()) return false
      return true
    })
  }, [pods, origin, dest, day, onlyOpen])

  const debt = myDebt(pods, me)

  return (
    <div className="page">
      {debt && <div className="debt-top"><DebtNotice debt={debt} /></div>}
      {mine.length > 0 && (
        <section className="mine">
          <h2 className="label">{t('내가 확정된 팟')}</h2>
          {mine.map((p) => <PodCard key={p.id} pod={p} me={me} />)}
        </section>
      )}
      {waiting.length > 0 && (
        <section className="mine">
          <h2 className="label">{t('모집자 확인을 기다리는 요청')}</h2>
          {waiting.map((p) => <PodCard key={p.id} pod={p} me={me} />)}
        </section>
      )}

      <section className="filters">
        <div className="route-pick">
          <PlacePicker mode="filter" label={t('출발지')} value={origin} onChange={setOrigin} extraPlaces={customPlaces} />
          <button className="swap" aria-label={t('출발지와 도착지 바꾸기')} onClick={() => { setOrigin(dest); setDest(origin) }}>⇄</button>
          <PlacePicker mode="filter" label={t('도착지')} value={dest} onChange={setDest} extraPlaces={customPlaces} />
        </div>
        <div className="chips">
          {DAYS.map((d) => (
            <button key={d.k} className={`chip ${day === d.k ? 'on' : ''}`} onClick={() => setDay(d.k)}>{t(d.label)}</button>
          ))}
          <label className="toggle">
            <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
            {t('자리 있는 팟만')}
          </label>
        </div>
      </section>

      {error && <LoadError what={t('팟 목록을')} onRetry={reload} compact={!!pods} />}
      {!pods && !error && <p className="muted center pad">{t('불러오는 중…')}</p>}
      {pods && shown.length === 0 && (
        <div className="empty">
          <p>{t('조건에 맞는 팟이 없어요.')}</p>
          <button className="btn" onClick={() => go('/new')}>{t('내가 팟 만들기')}</button>
        </div>
      )}
      <div className="list">
        {shown.map((p) => <PodCard key={p.id} pod={p} me={me} />)}
      </div>

      <button className="fab" onClick={() => go('/new')}>＋ {t('팟 만들기')}</button>
      <p className="foot"><a href="#/about">{t('이 앱은 어떻게 설계됐나요?')}</a></p>
    </div>
  )
}

export function PodCard({ pod, me }) {
  const s = podState(pod)
  const lug = pod.members.reduce((a, m) => a + m.luggage, 0)
  const isMine = pod.members.some((m) => m.user_id === me.id)
  const isHost = pod.host_id === me.id
  const myReq = (pod.requests || []).find((r) => r.user_id === me.id && r.status === 'pending')
  const reqCount = isHost && pod.fare == null ? (pod.requests || []).filter((r) => r.status === 'pending').length : 0
  const left = pod.capacity - pod.members.length
  return (
    <button className={`card state-${s}`} onClick={() => go(`/p/${pod.id}`)}>
      <div className="when">
        <span className="time">{fmtTime(pod.depart_at)}</span>
        <span className="date">{fmtDate(pod.depart_at)}</span>
      </div>
      <div className="body">
        <div className="route">
          <span>{placeLabel(pod.origin)}</span><span className="arrow">→</span><span>{placeLabel(pod.dest)}</span>
        </div>
        <div className="meta">
          <Seats n={pod.members.length} cap={pod.capacity} />
          <span>{t('캐리어 {n}/{max}', { n: lug, max: pod.max_luggage })}</span>
          {isMine && <span className="tag mine-tag">{t('내 팟')}</span>}
          {myReq && <span className="tag">{t('요청 대기')}</span>}
          {reqCount > 0 && <span className="tag">{t('요청 {n}', { n: reqCount })}</span>}
        </div>
      </div>
      <div className={`badge b-${s}`}>
        {s === 'open' ? t('{n}자리', { n: left }) : stateLabel(s)}
      </div>
    </button>
  )
}
