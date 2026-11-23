import { useEffect, useState } from 'react'
import { api } from '../api/index.js'
import { go, LoadError } from '../App.jsx'
import { ERR, fmtDate, fmtTime, won, trustText, NEW_MEMBER_RIDES } from '../lib/core.js'
import { DebtNotice } from './PodView.jsx'

export default function MeView({ me, account, onSignedOut, requireAccount, notify }) {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState(null)
  const [blocked, setBlocked] = useState(null)

  const load = () => {
    if (!account) return
    setError(null)
    Promise.all([api.trust([account.id]), api.myRecords()])
      .then(([t, records]) => setData({ trust: t[account.id], records: records || [] }))
      .catch((e) => { console.error(e); setError('ERR') })
  }
  useEffect(load, [account?.id]) // eslint-disable-line

  if (account === undefined) return <div className="page"><p className="muted center pad">불러오는 중…</p></div>
  if (!account) {
    return (
      <div className="page me-page">
        <h1>내 정보</h1>
        <div className="load-error">
          <h3>로그인하지 않았어요</h3>
          <p>둘러보기는 그대로 할 수 있어요. 팟을 올리거나 합류할 때 휴대전화 번호로 한 번만 가입하면 돼요.</p>
          <button className="btn solid" onClick={() => requireAccount('login', () => {})}>휴대전화로 시작하기</button>
        </div>
      </div>
    )
  }

  const t = data?.trust
  const v = trustText(t)

  const withdraw = async () => {
    if (!window.confirm('탈퇴하면 전화번호가 바로 삭제되고, 지금까지의 기록은 "탈퇴한 멤버"로만 남아요. 같은 번호로 다시 가입하면 새 멤버로 시작해요. 탈퇴할까요?')) return
    const r = await api.deleteAccount()
    if (r.ok) { notify('탈퇴했어요. 전화번호를 삭제했어요.', 'ok'); onSignedOut(); go('/') }
    else setBlocked(r)
  }

  return (
    <div className="page me-page">
      <button className="back" onClick={() => go('/')}>← 목록</button>
      <h1>{account.nickname}</h1>
      <p className="muted me-phone">{account.phone_masked} · 번호는 나만 볼 수 있어요</p>

      <section className="block">
        <h2 className="label">다른 사람에게 보이는 내 기록</h2>
        <div className="trust-card">
          <p className={`trust-big ${v.warn ? 'warn' : ''}`}>{data ? v.text : '불러오는 중…'}</p>
          {t && (
            <dl className="trust-grid">
              <div><dt>탑승</dt><dd>{t.rides}회</dd></div>
              <div><dt>정산</dt><dd>{t.settled}/{t.owed}</dd></div>
              <div><dt>노쇼 (90일)</dt><dd>{t.noshow}회</dd></div>
            </dl>
          )}
          <p className="muted small">정산까지 끝난 팟만 세요. 탑승 {NEW_MEMBER_RIDES}회 미만이면 “새 멤버”로 보여요. 날짜·경로·동승자·전화번호는 다른 사람에게 보이지 않아요.</p>
        </div>
      </section>

      {error && <LoadError what="내 기록을" onRetry={load} />}

      <section className="block">
        <h2 className="label">내 탑승 기록 (나만 보임)</h2>
        {data && data.records.length === 0 && <p className="muted">아직 정산까지 끝난 탑승이 없어요.</p>}
        {data && data.records.length > 0 && (
          <ul className="records">
            {data.records.map((r) => (
              <li key={r.pod}>
                <button className="record" onClick={() => go(`/p/${r.pod}`)}>
                  <span className="rec-when">{fmtDate(r.depart_at)} {fmtTime(r.depart_at)}</span>
                  <span className="rec-route">{r.origin} → {r.dest}</span>
                  <span className={`paid ${!r.boarded ? 'ns' : r.is_host || r.paid ? 'y' : 'n'}`}>
                    {!r.boarded ? '노쇼' : r.is_host ? `모집자 · ${won(r.fare)}` : r.paid ? `정산완료 · ${won(r.share)}` : `미정산 · ${won(r.share)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="block account-actions">
        {blocked && blocked.code === 'DEBT' && <DebtNotice debt={blocked.debt} />}
        {blocked && blocked.code !== 'DEBT' && (
          <div className="callout warn">
            {ERR[blocked.code] || '지금은 탈퇴할 수 없어요.'}
            {blocked.pod && <button className="link" onClick={() => go(`/p/${blocked.pod}`)}>팟 보러가기 →</button>}
          </div>
        )}
        <button className="btn wide" onClick={async () => { await api.signOut(); onSignedOut(); notify('이 기기에서 로그아웃했어요.'); go('/') }}>이 기기에서 로그아웃</button>
        <button className="btn danger-ghost wide" onClick={withdraw}>회원 탈퇴</button>
        <p className="muted small">미정산이 남아 있거나 출발 전인 팟에 참여 중이면 탈퇴할 수 없어요.</p>
      </section>
    </div>
  )
}
