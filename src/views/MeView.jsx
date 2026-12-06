import { useEffect, useState } from 'react'
import { api } from '../api/index.js'
import { go, LoadError } from '../App.jsx'
import { t, useLang, setLang } from '../i18n.js'
import { errText, fmtDate, fmtTime, won, faceLabel, placeLabel, APPROVAL_THRESHOLD, NEWBIE_RIDES, FACES } from '../lib/core.js'
import { DebtNotice } from './PodView.jsx'
import Face from './Face.jsx'

export default function MeView({ account, onSignedOut, requireAccount, notify }) {
  const lang = useLang()
  const [records, setRecords] = useState(undefined)
  const [error, setError] = useState(null)
  const [blocked, setBlocked] = useState(null)

  const load = () => {
    if (!account) return
    setError(null)
    api.myRecords().then((r) => setRecords(r || [])).catch((e) => { console.error(e); setError('ERR') })
  }
  useEffect(load, [account?.id]) // eslint-disable-line

  const LangSetting = (
    <section className="block">
      <h2 className="label">{t('언어')} · Language</h2>
      <div className="seg" role="group" aria-label="Language">
        <button type="button" className={lang === 'ko' ? 'on' : ''} onClick={() => setLang('ko')} lang="ko">한국어</button>
        <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')} lang="en">English</button>
      </div>
    </section>
  )

  if (account === undefined) return <div className="page"><p className="muted center pad">{t('불러오는 중…')}</p></div>
  if (!account) {
    return (
      <div className="page me-page">
        <h1>{t('내 정보')}</h1>
        <div className="load-error">
          <h3>{t('로그인하지 않았어요')}</h3>
          <p>{t('둘러보기는 그대로 할 수 있어요. 팟을 올리거나 합류할 때 휴대전화 번호로 한 번만 가입하면 돼요.')}</p>
          <button className="btn solid" onClick={() => requireAccount('login', () => {})}>{t('휴대전화로 시작하기')}</button>
        </div>
        {LangSetting}
      </div>
    )
  }

  const sc = account.score
  const withdraw = async () => {
    if (!window.confirm(t('탈퇴하면 전화번호가 바로 삭제되고, 지금까지의 기록은 "탈퇴한 멤버"로만 남아요. 같은 번호로 다시 가입하면 새 멤버로 시작해요. 탈퇴할까요?'))) return
    const r = await api.deleteAccount()
    if (r.ok) { notify(t('탈퇴했어요. 전화번호를 삭제했어요.'), 'ok'); onSignedOut(); go('/') }
    else setBlocked(r)
  }

  return (
    <div className="page me-page">
      <button className="back" onClick={() => go('/')}>← {t('목록')}</button>
      <h1>{account.nickname}</h1>
      <p className="muted me-phone">{account.phone_masked} · {t('번호는 나만 볼 수 있어요')}</p>

      <section className="block">
        <h2 className="label">{t('내 표정')}</h2>
        {sc ? (
          <div className="trust-card">
            <div className="face-hero">
              <Face face={sc.face} size="l" />
              <div>
                <p className="trust-big">{faceLabel(sc.face)}</p>
                <p className="muted small">{t('다른 사람에게는 표정과 완료 {n}회만 보여요', { n: sc.completed })}</p>
              </div>
            </div>
            <dl className="trust-grid">
              <div><dt>{t('점수')}</dt><dd>{sc.score}</dd></div>
              <div><dt>{t('완료')}</dt><dd>{t('{n}회', { n: sc.completed })}</dd></div>
              <div><dt>{t('노쇼 (최근 180일)')}</dt><dd>{t('{n}회', { n: sc.noshow_recent })}</dd></div>
            </dl>
            {sc.needs_approval
              ? <p className="callout">{t('지금은 합류할 때 모집자 확인이 필요해요(점수 {th}점 미만). 노쇼 없이 탈수록, 또 시간이 지날수록 회복돼요.', { th: APPROVAL_THRESHOLD })}</p>
              : <p className="muted small">{t('점수가 {th}점 이상이라 바로 합류할 수 있어요.', { th: APPROVAL_THRESHOLD })}</p>}
            <details className="consent-detail">
              <summary>{t('점수는 어떻게 정해지나요?')}</summary>
              <p className="formula">{t('점수 = 100 × (완료 + 3) ÷ (완료 + 3 + 3 × 최근 180일 노쇼)')}</p>
              <ul>
                <li>{t('완료: 정산까지 끝난 팟에 실제로 탄 횟수(모집자 포함)')}</li>
                <li>{t('노쇼: 모집자가 “안 왔어요”로 기록한 횟수. 기록은 계속 남지만 점수에는 최근 180일만 들어가요.')}</li>
                <li>{t('출발 전에 나가기(취소)는 점수에 넣지 않아요. 미리 나가면 자리가 바로 다른 사람에게 열리기 때문이에요.')}</li>
                <li>{t('노쇼 없이 완료 {n}회 미만이면 🥚 새내기예요.', { n: NEWBIE_RIDES })}</li>
              </ul>
              <ul className="face-legend">
                {['sparkle', 'good', 'okay', 'sleepy', 'egg'].map((k) => (
                  <li key={k}><span aria-hidden="true">{FACES[k].emoji}</span> {faceLabel(k)} <span className="muted">{
                    { sparkle: '90+', good: '75+', okay: '55+', sleepy: t('55 미만'), egg: t('새로 온 멤버') }[k]}</span></li>
                ))}
              </ul>
              <p className="muted small">{t('노쇼 기록 전체: {n}회 (나만 보임)', { n: sc.noshow_total ?? sc.noshow_recent })}</p>
            </details>
          </div>
        ) : <p className="muted">{t('불러오는 중…')}</p>}
      </section>

      {error && <LoadError what={t('내 기록을')} onRetry={load} />}

      <section className="block">
        <h2 className="label">{t('내 탑승 기록 (나만 보임)')}</h2>
        {records && records.length === 0 && <p className="muted">{t('아직 정산까지 끝난 탑승이 없어요.')}</p>}
        {records && records.length > 0 && (
          <ul className="records">
            {records.map((r) => (
              <li key={r.pod}>
                <button className="record" onClick={() => go(`/p/${r.pod}`)}>
                  <span className="rec-when">{fmtDate(r.depart_at)} {fmtTime(r.depart_at)}</span>
                  <span className="rec-route">{placeLabel(r.origin)} → {placeLabel(r.dest)}</span>
                  <span className={`paid ${!r.boarded ? 'ns' : r.is_host || r.paid ? 'y' : 'n'}`}>
                    {!r.boarded ? t('노쇼') : r.is_host ? `${t('모집자')} · ${won(r.fare)}` : r.paid ? `${t('정산완료')} · ${won(r.share)}` : `${t('미정산')} · ${won(r.share)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {LangSetting}

      <section className="block account-actions">
        {blocked && blocked.code === 'DEBT' && <DebtNotice debt={blocked.debt} />}
        {blocked && blocked.code !== 'DEBT' && (
          <div className="callout warn">
            {errText(blocked.code)}
            {blocked.pod && <button className="link" onClick={() => go(`/p/${blocked.pod}`)}>{t('팟 보러가기')} →</button>}
          </div>
        )}
        <button className="btn wide" onClick={async () => { await api.signOut(); onSignedOut(); notify(t('이 기기에서 로그아웃했어요.')); go('/') }}>{t('이 기기에서 로그아웃')}</button>
        <button className="btn danger-ghost wide" onClick={withdraw}>{t('회원 탈퇴')}</button>
        <p className="muted small">{t('미정산이 남아 있거나 출발 전인 팟에 참여 중이면 탈퇴할 수 없어요.')}</p>
      </section>
    </div>
  )
}
