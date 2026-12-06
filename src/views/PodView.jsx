import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { api } from '../api/index.js'
import { useLive, go, LoadError } from '../App.jsx'
import { t } from '../i18n.js'
import {
  errText, podState, stateLabel, fmtDate, fmtTime, won, splitFare, shareText, shareUrl, boarded,
  placeLabel, faceLabel, publicProfileText, boardingCheckOpensAt,
} from '../lib/core.js'
import Seats from './Seats.jsx'
import Face from './Face.jsx'

export default function PodView({ id, me, notify, requireAccount }) {
  const { data: pod, error, reload } = useLive(() => api.getPod(id), [id, me.id])
  const isNew = location.hash.includes('new=1')
  const [showShare, setShowShare] = useState(isNew)

  if (error && !pod) return <div className="page"><LoadError what={t('팟 정보를')} onRetry={reload} /></div>
  if (pod === undefined) return <div className="page"><p className="muted center pad">{t('불러오는 중…')}</p></div>
  if (!pod) return <div className="page"><p className="center pad">{t('없는 팟이에요.')}</p><button className="btn" onClick={() => go('/')}>{t('목록으로')}</button></div>

  const s = podState(pod)
  const myMember = pod.members.find((m) => m.user_id === me.id)
  const isHost = pod.host_id === me.id
  const lug = pod.members.reduce((a, m) => a + m.luggage, 0)
  const prof = (uid) => pod.profiles?.[uid]
  const hostProf = prof(pod.host_id)
  const pending = (pod.requests || []).filter((r) => r.status === 'pending')

  return (
    <div className="page pod">
      <button className="back" onClick={() => go('/')}>← {t('목록')}</button>

      <section className={`hero state-${s}`}>
        <div className="hero-top">
          <span className="date">{fmtDate(pod.depart_at)}</span>
          <span className={`badge b-${s}`}>{stateLabel(s)}</span>
        </div>
        <div className="hero-time">{fmtTime(pod.depart_at)}</div>
        <div className="hero-route">{placeLabel(pod.origin)} <span className="arrow">→</span> {placeLabel(pod.dest)}</div>
        {pod.note && <p className="note">“{pod.note}”</p>}
        <p className="host-line">
          {t('모집자')} {pod.host_name} ·{' '}
          <Face face={hostProf?.face} size="s" /> {publicProfileText(hostProf)}
        </p>
        <div className="hero-meta">
          <Seats n={pod.members.length} cap={pod.capacity} big />
          <span className="lug">{t('캐리어 {n}/{max}', { n: lug, max: pod.max_luggage })}</span>
        </div>
      </section>

      {isNew && isHost && (
        <div className="callout">
          <b>{t('팟이 올라갔어요.')}</b> {t('아래 글을 복사해 기존 같이카 톡방에 붙여넣으세요. 링크를 누른 사람은 바로 합류하고(처음이면 휴대전화로 한 번만 가입), 인원은 자동으로 갱신돼요.')}
        </div>
      )}

      {error && <LoadError what={t('최신 팟 정보를')} onRetry={reload} compact />}

      {/* 합류 전에는 합류 버튼이 첫 화면 안에 보이도록 탑승자 목록보다 먼저 */}
      {!myMember && <JoinBox pod={pod} s={s} me={me} notify={notify} requireAccount={requireAccount} reload={reload} />}

      {isHost && pending.length > 0 && pod.fare == null && s !== 'cancelled' && (
        <Requests pod={pod} requests={pending} prof={prof} notify={notify} reload={reload} />
      )}

      <section className="block">
        <h2 className="label">{t('확정된 탑승자')}</h2>
        <ul className="members">
          {pod.members.map((m) => (
            <li key={m.user_id} className={m.user_id === me.id ? 'me' : ''}>
              <Face face={prof(m.user_id)?.face} />
              <span className="nm">{m.nickname}{m.user_id === pod.host_id && <em> {t('모집자')}</em>}{m.user_id === me.id && <em className="you"> {t('나')}</em>}
                <small className="trust">{publicProfileText(prof(m.user_id))}</small></span>
              <span className="muted">{m.luggage ? t('캐리어 {n}', { n: m.luggage }) : ''}</span>
              {pod.fare != null && (m.boarded === false
                ? <span className="paid ns">{t('노쇼')}</span>
                : <span className={`paid ${m.paid ? 'y' : 'n'}`}>{m.paid ? t('정산완료') : t('미정산')}</span>)}
            </li>
          ))}
          {Array.from({ length: Math.max(0, pod.capacity - pod.members.length) }).map((_, i) => (
            <li key={'e' + i} className="empty-seat"><span className="face face-m face-empty" aria-hidden="true">·</span><span className="muted">{t('빈자리')}</span></li>
          ))}
        </ul>
      </section>

      {pod.fare != null && <Settlement pod={pod} me={me} isHost={isHost} notify={notify} />}

      {myMember && pod.fare == null && s !== 'cancelled' && isHost && <BoardingCheck pod={pod} me={me} notify={notify} />}

      {(myMember || isNew) && s !== 'cancelled' && (
        <section className="block">
          <button className="btn wide" onClick={() => setShowShare((v) => !v)}>
            {showShare ? t('공유 닫기') : t('카톡방에 공유 · QR')}
          </button>
          {showShare && <SharePanel pod={pod} notify={notify} />}
        </section>
      )}

      {myMember && s !== 'cancelled' && <Chat pod={pod} me={me} notify={notify} />}

      {myMember && pod.fare == null && s !== 'cancelled' && (
        <button className="btn danger-ghost wide" onClick={async () => {
          const msg = isHost ? t('모집자가 나가면 팟이 취소돼요. 취소할까요?') : t('이 팟에서 나갈까요? 자리가 바로 다른 사람에게 열려요.')
          if (!window.confirm(msg)) return
          const r = await api.leavePod(me, pod.id)
          if (!r.ok) return notify(errText(r.code), 'warn')
          notify(isHost ? t('팟을 취소했어요.') : t('나갔어요. 빈자리가 실시간으로 다시 열렸어요.'))
          if (isHost) go('/')
        }}>{isHost ? t('팟 취소하기') : t('팟에서 나가기')}</button>
      )}
    </div>
  )
}

function JoinBox({ pod, s, me, notify, requireAccount, reload }) {
  const [luggage, setLuggage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const lugLeft = pod.max_luggage - pod.members.reduce((a, m) => a + m.luggage, 0)
  const myReq = (pod.requests || []).find((r) => r.user_id === me.id)
  const needsApproval = !!me.score?.needs_approval

  if (myReq?.status === 'pending') {
    return (
      <section className="block joinbox waiting">
        <p className="wait-title">{t('탑승 요청을 보냈어요')}</p>
        <p className="promise">{t('모집자가 확인하면 바로 확정되고, 이 화면에 표시돼요.')}</p>
        <button className="btn wide" disabled={busy} onClick={async () => {
          setBusy(true)
          const r = await api.cancelRequest(pod.id)
          setBusy(false)
          if (!r.ok) return notify(errText(r.code), 'warn')
          notify(t('탑승 요청을 취소했어요.')); reload()
        }}>{t('요청 취소')}</button>
      </section>
    )
  }
  if (myReq?.status === 'declined') {
    return <section className="block"><div className="closed">{t('모집자가 이번 팟 요청을 거절했어요. 다른 팟을 찾아봐 주세요.')}</div></section>
  }
  if (s !== 'open') {
    return <section className="block"><div className="closed">{s === 'full' ? t('자리가 다 찼어요. 누가 나가면 여기서 바로 보여요.') : t('{state} 팟이에요.', { state: stateLabel(s) })}</div></section>
  }

  const join = () => requireAccount('join', async (who) => {
    setBusy(true); setResult(null)
    const t0 = performance.now()
    try {
      const r = await api.joinPod(who, pod.id, luggage)
      const sec = ((performance.now() - t0) / 1000).toFixed(2)
      if (r.ok && (r.code === 'REQUESTED' || r.code === 'ALREADY_REQUESTED')) {
        notify(t('탑승 요청을 보냈어요. 모집자가 확인하면 확정돼요.'), 'ok')
      } else if (r.ok) {
        notify(t('확정! {sec}초 만에 자리가 확보됐어요.', { sec }), 'ok')
      } else {
        setResult({ ok: false, code: r.code, conflict: r.conflict, debt: r.debt })
        notify(errText(r.code), 'warn')
      }
      reload()
    } catch (e) {
      console.error(e); notify(t('잠시 후 다시 시도해 주세요.'), 'warn')
    } finally { setBusy(false) }
  })

  return (
    <section className="block joinbox">
      <div className="field"><span>{t('내 캐리어')}<small className="muted">{t('남은 자리 {n}', { n: lugLeft })}</small></span>
        <div className="seg">
          {[0, 1, 2].map((n) => (
            <button type="button" key={n} disabled={n > lugLeft} className={luggage === n ? 'on' : ''} onClick={() => setLuggage(n)}>{n}</button>
          ))}
        </div>
      </div>
      <button className="btn primary wide big" disabled={busy} onClick={join}>
        {busy ? t('확인 중…') : needsApproval ? t('탑승 요청하기') : t('바로 합류하기')}
      </button>
      <p className="promise">{needsApproval ? t('모집자가 확인하면 확정돼요') : t('답장 기다릴 필요 없이 바로 확정돼요')}</p>
      {!me.id && <p className="promise-sub">{t('처음이면 휴대전화 번호로 한 번만 가입해요')}</p>}
      {needsApproval && <p className="promise-sub">{t('최근 노쇼 기록이 있어 확인이 필요해요 · 완료할수록 회복돼요')}</p>}
      {result && !result.ok && result.code === 'DEBT' && <DebtNotice debt={result.debt} />}
      {result && !result.ok && result.code === 'DUPLICATE' && (
        <div className="callout warn">
          {t('비슷한 시간에 이미 확정된 팟이 있어서 중복 확정이 막혔어요. 여러 팟에 걸어두고 나중에 취소 연락하는 일을 없애기 위한 규칙이에요.')}
          <button className="link" onClick={() => go(`/p/${result.conflict}`)}>{t('내 팟 보러가기')} →</button>
        </div>
      )}
    </section>
  )
}

// 모집자: 점수가 기준 미만인 사람의 탑승 요청을 표정과 완료 횟수를 보고 수락/거절
function Requests({ pod, requests, prof, notify, reload }) {
  const [busy, setBusy] = useState(null)
  const respond = async (r, accept) => {
    setBusy(r.user_id)
    const res = await api.respondRequest(pod.id, r.user_id, accept)
    setBusy(null)
    if (!res.ok) { notify(errText(res.code), 'warn'); return reload() }
    notify(accept ? t('{name}님 탑승을 확정했어요.', { name: r.nickname }) : t('요청을 거절했어요.'), accept ? 'ok' : 'info')
    reload()
  }
  return (
    <section className="block requests">
      <h2 className="label">{t('탑승 요청 {n}건', { n: requests.length })}</h2>
      <p className="muted small req-hint">{t('표정을 보고 함께 탈지 정해 주세요. 수락하면 바로 확정돼요.')}</p>
      <ul className="members">
        {requests.map((r) => (
          <li key={r.user_id}>
            <Face face={prof(r.user_id)?.face} />
            <span className="nm">{r.nickname}
              <small className="trust">{publicProfileText(prof(r.user_id))}{r.luggage ? ` · ${t('캐리어 {n}', { n: r.luggage })}` : ''}</small></span>
            <span className="req-actions">
              <button className="btn" disabled={busy === r.user_id} onClick={() => respond(r, false)}>{t('거절')}</button>
              <button className="btn solid" disabled={busy === r.user_id} onClick={() => respond(r, true)}>{t('수락')}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function DebtNotice({ debt }) {
  if (!debt) return null
  return (
    <div className="callout warn">
      <b>{t('{host}님에게 보내지 않은 정산 {amount}이 있어요.', { host: debt.host, amount: won(debt.amount) })}</b>{' '}
      {t('정산을 마치기 전까지는 새 팟을 만들거나 합류하거나 탈퇴할 수 없어요. 송금하면 바로 풀려요.')}
      <button className="link" onClick={() => go(`/p/${debt.pod}`)}>{t('정산하러 가기')} →</button>
    </div>
  )
}

// 모집자: ① 누가 탔는지 확인(노쇼 선택) → ② 요금 입력 → 탄 사람끼리 나눠 정산
function BoardingCheck({ pod, me, notify }) {
  const [step, setStep] = useState(0) // 0 닫힘, 1 탑승 확인, 2 요금
  const [fare, setFare] = useState('')
  const [rode, setRode] = useState(() => Object.fromEntries(pod.members.map((m) => [m.user_id, true])))
  const [busy, setBusy] = useState(false)
  const opensAt = boardingCheckOpensAt(pod)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(iv) }, [])
  const isOpen = now >= opensAt.getTime()

  const riders = pod.members.filter((m) => rode[m.user_id] !== false)
  const noshows = pod.members.filter((m) => rode[m.user_id] === false)
  const sp = splitFare(Number(fare), riders.length)

  if (step === 0) {
    return (
      <section className="block">
        <button className="btn wide" disabled={!isOpen} onClick={() => setStep(1)}>
          {isOpen ? t('택시 도착 · 탑승 확인하고 정산하기') : t('탑승 확인은 {time}부터 열려요', { time: fmtTime(opensAt) })}
        </button>
        {!isOpen && <p className="muted small center">{t('택시가 올 때쯤(출발 10분 전)부터 누가 왔는지 확인할 수 있어요.')}</p>}
      </section>
    )
  }

  if (step === 1) {
    return (
      <section className="block farebox">
        <h2 className="label">{t('1/2 · 누가 탔나요?')}</h2>
        <ul className="rode">
          {pod.members.map((m) => (
            <li key={m.user_id}>
              <span className="rode-name">{m.nickname}{m.user_id === me.id ? ` (${t('나')})` : ''}</span>
              {m.user_id === me.id ? <span className="muted small">{t('탔어요')}</span> : (
                <span className="seg rode-seg" role="group" aria-label={m.nickname}>
                  <button type="button" className={rode[m.user_id] !== false ? 'on' : ''} onClick={() => setRode({ ...rode, [m.user_id]: true })}>{t('탔어요')}</button>
                  <button type="button" className={rode[m.user_id] === false ? 'on ns' : ''} onClick={() => setRode({ ...rode, [m.user_id]: false })}>{t('안 왔어요')}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {noshows.length > 0 && (
          <p className="callout warn">{t('{names}님은 노쇼로 기록돼요. 정산에서 빠지고, 표정 점수에 반영돼요.', { names: noshows.map((m) => m.nickname).join(', ') })}</p>
        )}
        <div className="row gap">
          <button className="btn ghost" onClick={() => setStep(0)}>{t('닫기')}</button>
          <button className="btn solid grow" onClick={() => setStep(2)}>{t('다음 · 요금 입력')}</button>
        </div>
      </section>
    )
  }

  return (
    <section className="block farebox">
      <h2 className="label">{t('2/2 · 택시 요금')}</h2>
      <div className="fare-input">
        <input inputMode="numeric" placeholder={t('예: 13800')} value={fare} onChange={(e) => setFare(e.target.value.replace(/\D/g, ''))} autoFocus aria-label={t('택시 요금')} />
        <span>{t('원')}</span>
      </div>
      <p className="muted">
        {t('탄 사람 {n}명이 나눠요', { n: riders.length })}
        {Number(fare) > 0 && <> · {t('동승자 1인')} <b>{won(sp.per)}</b> · {t('내 몫')} {won(sp.host)}</>}
      </p>
      {noshows.length > 0 && <p className="small warn-text">{t('노쇼 {n}명은 정산에서 빠져요', { n: noshows.length })}</p>}
      <div className="row gap">
        <button className="btn ghost" onClick={() => setStep(1)}>{t('이전')}</button>
        <button className="btn primary grow" disabled={!fare || busy} onClick={async () => {
          if (noshows.length && !window.confirm(t('{names}님을 노쇼로 기록할까요? 정산 요청을 보내면 되돌릴 수 없어요.', { names: noshows.map((m) => m.nickname).join(', ') }))) return
          setBusy(true)
          const r = await api.setFare(me, pod.id, Number(fare), noshows.map((m) => m.user_id))
          setBusy(false)
          if (!r.ok) return notify(errText(r.code), 'warn')
          notify(t('정산 요청을 보냈어요. 동승자 화면에 금액이 바로 떠요.'), 'ok')
        }}>{t('정산 요청 보내기')}</button>
      </div>
    </section>
  )
}

function Settlement({ pod, me, isHost, notify }) {
  const riders = boarded(pod)
  const n = riders.length
  const sp = splitFare(pod.fare, n)
  const mine = pod.members.find((m) => m.user_id === me.id)
  const paidCount = riders.filter((m) => m.paid).length
  const done = paidCount === n
  return (
    <section className={`block settle ${done ? 'done' : ''}`}>
      <h2 className="label">{t('도착 · 정산')} {done ? `· ${t('완료')}` : `· ${paidCount}/${n}`}</h2>
      <div className="settle-grid">
        <div><span className="muted">{t('총 요금')}</span><b>{won(pod.fare)}</b></div>
        <div><span className="muted">{t('동승자 1인')}</span><b>{won(sp.per)}</b></div>
        <div><span className="muted">{t('모집자 몫')}</span><b>{won(sp.host)}</b></div>
      </div>
      {!done && <p className="small warn-text">{t('송금 표시를 안 한 사람은 정산을 마칠 때까지 새 팟에 참여할 수 없어요.')}</p>}
      {mine && !isHost && mine.boarded === false && <p className="callout warn">{t('이 팟에서 노쇼로 기록됐어요. 정산에서 빠졌고, 표정 점수에 반영돼요.')}</p>}
      {mine && !isHost && mine.boarded !== false && (
        mine.paid
          ? <p className="ok-text">{t('송금 완료로 표시했어요.')} <button className="link" onClick={() => api.markPaid(me, pod.id, false)}>{t('취소')}</button></p>
          : <button className="btn primary wide big" onClick={async () => {
              const r = await api.markPaid(me, pod.id, true)
              if (r.ok) notify(t('{amount} 송금 완료로 표시했어요.', { amount: won(sp.per) }), 'ok')
            }}>{t('{host}님에게 {amount} 송금하기', { host: pod.host_name, amount: won(sp.per) })}</button>
      )}
      <p className="muted small">{t('베타에서는 실제 송금 없이 완료 표시만 해요.')}</p>
    </section>
  )
}

function SharePanel({ pod, notify }) {
  const [qr, setQr] = useState(null)
  const text = shareText(pod)
  useEffect(() => {
    QRCode.toDataURL(shareUrl(pod.id), { width: 520, margin: 1, color: { dark: '#14213d', light: '#ffffff' } }).then(setQr)
  }, [pod.id])
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); notify(t('복사했어요. 같이카 톡방에 붙여넣으세요.'), 'ok') }
    catch { notify(t('복사가 막혔어요. 글을 길게 눌러 복사해 주세요.'), 'warn') }
  }
  return (
    <div className="share">
      <pre className="share-text">{text}</pre>
      <div className="row gap">
        <button className="btn solid grow" onClick={copy}>{t('톡방용 글 복사')}</button>
        {navigator.share && <button className="btn" onClick={() => navigator.share({ text }).catch(() => {})}>{t('공유…')}</button>}
      </div>
      {qr && (
        <figure className="qr">
          <img src={qr} alt={t('이 팟으로 바로 들어오는 QR 코드')} />
          <figcaption>{t('찍으면 이 팟으로 바로 들어와요')}</figcaption>
        </figure>
      )}
    </div>
  )
}

function Chat({ pod, me, notify }) {
  const [v, setV] = useState('')
  const endRef = useRef(null)
  const msgs = pod.messages || []
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }) }, [msgs.length])
  const send = async (e) => {
    e.preventDefault()
    const body = v.trim()
    if (!body) return
    setV('')
    const r = await api.sendMessage(me, pod.id, body)
    if (!r.ok) notify(errText(r.code), 'warn')
  }
  return (
    <section className="block chat">
      <h2 className="label">{t('탑승자 채팅')} <span className="muted small">· {t('전화번호 공개 없이 연락')}</span></h2>
      <div className="msgs">
        {msgs.length === 0 && <p className="muted small center">{t('“택정 앞 벤치에서 만나요”처럼 남겨보세요.')}</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`msg ${m.user_id === me.id ? 'me' : ''}`}>
            {m.user_id !== me.id && <span className="sender">{m.nickname}</span>}
            <span className="bubble">{m.body}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form className="row gap" onSubmit={send}>
        <input className="grow" placeholder={t('메시지')} value={v} onChange={(e) => setV(e.target.value)} maxLength={500} aria-label={t('메시지')} />
        <button className="btn solid">{t('전송')}</button>
      </form>
    </section>
  )
}
