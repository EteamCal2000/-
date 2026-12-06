import { useState } from 'react'
import { api } from '../api/index.js'
import { errText, formatPhone, phoneDigits, isValidPhone } from '../lib/core.js'
import { t } from '../i18n.js'
import { MOCK_OTP } from '../auth/phoneAuth.js'

const INTENT = {
  join: { title: '합류하려면 한 번만 가입해요', done: '가입하고 합류하기' },
  create: { title: '팟을 올리려면 한 번만 가입해요', done: '가입하고 팟 올리기' },
  login: { title: '휴대전화 번호로 시작하기', done: '가입하기' },
}

// 예전(기기 ID 시절) 닉네임이 있으면 가입 때 미리 채워 입력을 줄인다
function oldNickname() {
  try { return JSON.parse(localStorage.getItem('gachika-identity') || 'null')?.nickname || '' } catch { return '' }
}

// 가입·로그인 시트: ① 번호 + 동의 → ② 인증번호 → (새 번호만) ③ 닉네임
export default function AuthSheet({ intent = 'login', onDone, onCancel }) {
  const copy = INTENT[intent] || INTENT.login // 문구는 t()로 화면에서 번역
  const [step, setStep] = useState('phone')
  const [phone, setPhone] = useState('')
  const [consent, setConsent] = useState(false)
  const [code, setCode] = useState('')
  const [nickname, setNickname] = useState(oldNickname())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const digits = phoneDigits(phone)

  const fail = (r) => {
    if (r.message) console.error('[같이카] 로그인 오류:', r.code, r.message)
    // 로그인 세션을 못 만든 이유를 구체적으로 알려준다 (원문 오류는 콘솔에만)
    if (r.code === 'NO_SESSION' && /anonymous sign-ins are disabled/i.test(r.message || '')) {
      return setError(t('가입 기능이 아직 켜지지 않았어요. (관리자: Supabase에서 익명 로그인을 켜야 해요)'))
    }
    if (r.code === 'NO_SESSION' && /rate limit|too many/i.test(r.message || '')) {
      return setError(t('지금 가입 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'))
    }
    setError(errText(r.code))
  }

  const submitPhone = async (e) => {
    e.preventDefault()
    if (!isValidPhone(phone)) return setError(errText('BAD_PHONE'))
    if (!consent) return setError(errText('CONSENT_REQUIRED'))
    setBusy(true); setError(null)
    try {
      const r = await api.sendCode(digits)
      if (!r.ok) return fail(r)
      setStep('code')
    } catch (err) { console.error(err); fail({}) } finally { setBusy(false) }
  }

  const signIn = async (withProfile) => {
    setBusy(true); setError(null)
    try {
      const r = await api.signIn({ digits, code, nickname: withProfile ? nickname.trim() : null, consent })
      if (r.ok) return onDone(r.account, r.code === 'CREATED')
      if (r.code === 'NEED_PROFILE') { setStep('profile'); return }
      fail(r)
    } catch (err) { console.error(err); fail({}) } finally { setBusy(false) }
  }

  return (
    <div className="sheet-bg" onClick={onCancel}>
      <form className="sheet auth" onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          if (step === 'phone') return submitPhone(e)
          e.preventDefault()
          if (step === 'code') { if (!/^\d{4,6}$/.test(code)) return setError(errText('BAD_CODE')); return signIn(false) }
          if (!nickname.trim()) return setError(errText('BAD_NICKNAME'))
          return signIn(true)
        }}>
        <p className="steps">{step === 'phone' ? `1 / 2 · ${t('번호 확인')}` : step === 'code' ? `2 / 2 · ${t('번호 확인')}` : t('마지막 · 처음 가입')}</p>

        {step === 'phone' && <>
          <h3>{t(copy.title)}</h3>
          <p className="sub">{t('번호 하나에 계정 하나예요. 번호는 다른 사람에게 보이지 않고, 화면에는 닉네임만 보여요.')}</p>
          {MOCK_OTP && <TestNotice />}
          <label className="field-label" htmlFor="auth-phone">{t('휴대전화 번호')}</label>
          <input id="auth-phone" type="tel" inputMode="numeric" autoComplete="tel-national" autoFocus
            placeholder="010-0000-0000" value={formatPhone(phone)} onChange={(e) => setPhone(e.target.value)} />
          <label className="consent">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span><b>{t('[필수]')}</b> {t('개인정보 수집·이용에 동의해요')}</span>
          </label>
          <details className="consent-detail">
            <summary>{t('내용 보기')}</summary>
            <ul>
              <li>{t('수집 항목: 휴대전화 번호, 닉네임')}</li>
              <li>{t('목적: 1인 1계정 확인, 본인 확인, 정산·노쇼 기록과 표정 관리, 미정산 후 재가입 방지')}</li>
              <li>{t('보관 기간: 회원 탈퇴 시 즉시 삭제. 1년 동안 이용하지 않으면 안내 후 삭제')}</li>
              <li>{t('동의하지 않을 수 있어요. 이 경우 팟 모집·합류는 할 수 없고 둘러보기만 할 수 있어요.')}</li>
              <li>{t('전화번호는 다른 이용자에게 공개되지 않아요.')}</li>
            </ul>
          </details>
        </>}

        {step === 'code' && <>
          <h3>{t('인증번호를 입력해 주세요')}</h3>
          <p className="sub">{formatPhone(phone)} <button type="button" className="link" onClick={() => { setStep('phone'); setCode(''); setError(null) }}>{t('번호 바꾸기')}</button></p>
          {MOCK_OTP && <TestNotice />}
          <label className="field-label" htmlFor="auth-code">{t('인증번호')}</label>
          <input id="auth-code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6}
            placeholder={t('숫자 4~6자리')} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </>}

        {step === 'profile' && <>
          <h3>{t('처음 오셨네요. 닉네임을 정해 주세요')}</h3>
          <p className="sub">{t('동승자에게는 닉네임과 표정만 보여요. 12자까지 쓸 수 있어요.')}</p>
          <label className="field-label" htmlFor="auth-nick">{t('닉네임')}</label>
          <input id="auth-nick" autoFocus maxLength={12} placeholder={t('예: 로뎀관 칼빈')} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        </>}

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="row gap actions">
          <button type="button" className="btn ghost" onClick={onCancel}>{t('취소')}</button>
          <button className="btn primary grow" disabled={busy}>
            {busy ? t('확인 중…') : step === 'phone' ? t('인증번호 받기') : step === 'code' ? t('확인') : t(copy.done)}
          </button>
        </div>
      </form>
    </div>
  )
}

function TestNotice() {
  return (
    <p className="test-notice" role="note">
      <b>{t('테스트 단계')}</b> {t('실제 문자는 발송되지 않아요. 인증번호 칸에 아무 숫자나(4~6자리) 입력하세요.')}
    </p>
  )
}
