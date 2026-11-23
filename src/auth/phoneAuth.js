// =============================================================
// 전화번호 인증 — 교체 지점은 이 파일 하나 + DB 설정 한 줄
//
// 지금(테스트 단계, 비용 0원)
//   - 문자를 보내지 않는다. 인증번호는 숫자 4~6자리면 통과한다.
//   - 로그인 세션은 Supabase 익명 로그인으로 만든다(무료).
//   - 서버(sign_in_with_phone)도 private.settings 의 mock_otp = 'true' 일 때만 이 방식을 받아준다.
//
// 실제 문자 인증으로 바꿀 때
//   1) 아래 MOCK_OTP 를 false 로 바꾼다.
//   2) Supabase 대시보드에서 Phone 공급자와 SMS 업체(유료)를 설정한다.
//   3) SQL: update private.settings set value = 'false' where key = 'mock_otp';
//      → 서버는 사용자가 입력한 번호 대신 Supabase가 문자로 인증한 번호(auth.jwt()의 phone)만 인정한다.
//   화면·DB 구조·나머지 코드는 바꿀 필요 없다.
// =============================================================

export const MOCK_OTP = true

const toE164 = (digits) => '+82' + digits.slice(1) // 01012345678 → +821012345678

// 인증번호 보내기
export async function sendCode(sb, digits) {
  if (MOCK_OTP) return { ok: true, mock: true }
  const { error } = await sb.auth.signInWithOtp({ phone: toE164(digits) })
  return error ? { ok: false, code: 'SEND_FAILED', message: error.message } : { ok: true }
}

// 인증번호 확인 → 성공하면 서버가 인정하는 로그인 세션이 생긴다
export async function verifyCode(sb, digits, code) {
  if (MOCK_OTP) {
    if (!/^\d{4,6}$/.test(code)) return { ok: false, code: 'BAD_CODE' }
    if (sb) {
      const { data } = await sb.auth.getSession()
      if (!data.session) {
        const { error } = await sb.auth.signInAnonymously()
        if (error) return { ok: false, code: 'NO_SESSION', message: error.message }
      }
    }
    return { ok: true }
  }
  const { error } = await sb.auth.verifyOtp({ phone: toE164(digits), token: code, type: 'sms' })
  return error ? { ok: false, code: 'BAD_CODE', message: error.message } : { ok: true }
}

// 이 기기에서 로그아웃
export async function signOutSession(sb) {
  if (sb) await sb.auth.signOut()
}
