// 공통 규칙 — 로컬 데모와 Supabase SQL이 같은 규칙을 따릅니다.

export const PLACES = [
  '한동대 택시정류장',
  '한동대',
  '포항역',
  '포항시외버스터미널',
  '포항고속버스터미널',
  '양덕(다이소)',
  '그할마(GS)',
  '유야',
  '오흡',
  '비벤',
  '느헴',
  '현동',
  '궁물촌',
]

export const CONFLICT_WINDOW_MIN = 60 // 같은 사람이 ±60분 안의 팟 두 곳에 동시에 확정될 수 없음

export const ERR = {
  FULL: '방금 자리가 다 찼어요. 다른 팟을 확인해 주세요.',
  LUGGAGE: '캐리어 자리가 부족해요. 캐리어 개수를 줄이거나 다른 팟을 찾아주세요.',
  DUPLICATE: '비슷한 시간에 이미 확정된 팟이 있어요. 중복 확정은 막혀 있어요.',
  CLOSED: '취소된 팟이에요.',
  DEPARTED: '이미 출발해서 정산 중인 팟이에요.',
  NOT_HOST: '모집자만 할 수 있어요.',
  NOT_MEMBER: '팟 멤버만 할 수 있어요.',
  BAD_FARE: '요금을 1,000원 이상으로 입력해 주세요.',
  DEBT: '보내지 않은 정산이 있어요. 정산을 마쳐야 새 팟에 참여할 수 있어요.',
  AUTH_REQUIRED: '로그인이 필요해요.',
  NO_SESSION: '로그인 준비에 실패했어요. 잠시 후 다시 시도해 주세요.',
  BAD_PHONE: '010으로 시작하는 휴대전화 번호 11자리를 입력해 주세요.',
  BAD_CODE: '인증번호는 숫자 4~6자리예요.',
  NOT_VERIFIED: '문자 인증이 끝나지 않았어요. 인증번호를 다시 받아 주세요.',
  BAD_NICKNAME: '닉네임은 1~12자로 정해 주세요.',
  CONSENT_REQUIRED: '개인정보 수집·이용에 동의해야 가입할 수 있어요.',
  ACTIVE_POD: '출발 전인 팟에 참여 중이에요. 팟에서 나가거나 정산을 마친 뒤 탈퇴할 수 있어요.',
}

// ---- 전화번호 (화면 입력용. 최종 확인은 서버가 한다) ----
export const phoneDigits = (v) => String(v || '').replace(/\D/g, '').slice(0, 11)
export function formatPhone(v) {
  const d = phoneDigits(v)
  if (d.length < 4) return d
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
}
export const isValidPhone = (v) => /^010\d{8}$/.test(phoneDigits(v))

// ---- 신뢰 기록 요약 → 화면 문구 (CLAUDE.md '정산 기록 공개 범위') ----
export const NEW_MEMBER_RIDES = 3
export function trustText(t) {
  if (!t || t.rides < NEW_MEMBER_RIDES) return { text: '새 멤버 · 아직 기록이 적어요', warn: false, isNew: true }
  const parts = [`탑승 ${t.rides}회`]
  if (t.owed > 0) parts.push(`정산 ${t.settled}/${t.owed}`)
  parts.push(`노쇼 ${t.noshow}회`)
  return { text: parts.join(' · '), warn: t.noshow > 0 || t.settled < t.owed, isNew: false }
}

// 정산: 동승자는 1/n을 10원 단위 올림, 나머지는 먼저 결제한 Host 몫
export function splitFare(fare, n) {
  if (!fare || !n) return { per: 0, host: 0 }
  if (n === 1) return { per: 0, host: fare }
  const per = Math.ceil(fare / n / 10) * 10
  return { per, host: fare - per * (n - 1) }
}

// 실제 탑승한 사람(노쇼 제외) 기준으로 나눔
export const boarded = (pod) => pod.members.filter((m) => m.boarded !== false)

// 내가 탔는데 아직 송금 안 한 정산 (있으면 새 팟 참여 불가)
export function myDebt(pods, me) {
  for (const p of pods || []) {
    if (p.fare == null || p.host_id === me.id) continue
    const m = p.members.find((x) => x.user_id === me.id)
    if (m && m.boarded !== false && !m.paid) return { pod: p.id, amount: splitFare(p.fare, boarded(p).length).per, host: p.host_name }
  }
  return null
}

export function podState(pod) {
  if (pod.status === 'cancelled') return 'cancelled'
  if (pod.fare != null) return 'departed'
  if (pod.members.length >= pod.capacity) return 'full'
  if (new Date(pod.depart_at).getTime() < Date.now() - 20 * 60 * 1000) return 'expired'
  return 'open'
}

export const STATE_LABEL = {
  open: '모집중',
  full: '마감',
  departed: '출발·정산중',
  cancelled: '취소됨',
  expired: '시간 지남',
}

const DOW = ['일', '월', '화', '수', '목', '금', '토']
export function fmtTime(iso) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export function fmtDate(iso) {
  const d = new Date(iso)
  const today = new Date()
  const tmr = new Date(); tmr.setDate(today.getDate() + 1)
  const same = (a, b) => a.toDateString() === b.toDateString()
  const base = `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]})`
  if (same(d, today)) return `오늘 ${base}`
  if (same(d, tmr)) return `내일 ${base}`
  return base
}
export function won(n) {
  return `${Number(n || 0).toLocaleString('ko-KR')}원`
}

export function shareUrl(id) {
  return `${location.origin}${location.pathname}#/p/${id}`
}

export function shareText(pod) {
  const lug = pod.members.reduce((s, m) => s + m.luggage, 0)
  return [
    `[같이카] ${fmtDate(pod.depart_at)} ${fmtTime(pod.depart_at)}`,
    `${pod.origin} → ${pod.dest}`,
    `현재 ${pod.members.length}/${pod.capacity} · 캐리어 ${lug}/${pod.max_luggage}`,
    pod.note ? `메모: ${pod.note}` : null,
    `👉 링크에서 바로 합류: ${shareUrl(pod.id)}`,
  ].filter(Boolean).join('\n')
}
