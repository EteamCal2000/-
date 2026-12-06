// 공통 규칙 — 로컬 데모와 Supabase SQL이 같은 규칙을 따릅니다.
import { t, isEn } from '../i18n.js'

// ---- 장소 ----
// id = DB에 저장되는 이름(한국어). en = 영어 화면 표시. keys = 검색어(줄임말·영어 포함)
export const PLACE_LIST = [
  { id: '한동대 택시정류장', en: 'HGU Taxi Stand', keys: ['택정', '학교', 'handong', 'hgu', 'taxi', 'campus'] },
  { id: '한동대', en: 'Handong Univ. (HGU)', keys: ['학교', 'handong', 'campus', 'hgu'] },
  { id: '포항역', en: 'Pohang Station', keys: ['ktx', '기차', '역', 'station', 'train', 'srt'] },
  { id: '포항시외버스터미널', en: 'Intercity Bus Terminal', keys: ['시외', '터미널', 'pohang', 'bus', 'terminal', 'intercity'] },
  { id: '포항고속버스터미널', en: 'Express Bus Terminal', keys: ['고속', '터미널', 'pohang', 'bus', 'terminal', 'express'] },
  { id: '포항경주공항', en: 'Pohang-Gyeongju Airport', keys: ['공항', 'airport'] },
  { id: '양덕(다이소)', en: 'Yangdeok (Daiso)', keys: ['양덕', '다이소', 'yangdeok', 'daiso'] },
  { id: '그할마(GS)', en: 'Geuhalma (GS25)', keys: ['그할마', 'gs', 'geuhalma'] },
  { id: '유야', en: 'Yuya', keys: ['yuya'] },
  { id: '오흡', en: 'Oheub', keys: ['oheub'] },
  { id: '비벤', en: 'Biben', keys: ['biben'] },
  { id: '느헴', en: 'Neuhem', keys: ['neuhem'] },
  { id: '현동', en: 'Hyeon-dong', keys: ['hyeondong'] },
  { id: '궁물촌', en: 'Gungmulchon', keys: ['gungmulchon'] },
  { id: '영일대해수욕장', en: 'Yeongildae Beach', keys: ['영일대', '바다', 'beach', 'yeongildae'] },
]
export const PLACES = PLACE_LIST.map((p) => p.id)
const PLACE_BY_ID = Object.fromEntries(PLACE_LIST.map((p) => [p.id, p]))
export const isKnownPlace = (name) => !!PLACE_BY_ID[name]

// 화면에 보여줄 장소 이름 (직접 입력한 장소는 입력한 그대로)
export function placeLabel(name) {
  if (!name) return ''
  return isEn() && PLACE_BY_ID[name] ? PLACE_BY_ID[name].en : name
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '')
// 목록 필터: 보기에 있는 장소는 정확히, 직접 입력한 글자는 포함 여부로 비교
export function placeFilterMatch(podPlace, filter) {
  if (!filter) return true
  if (isKnownPlace(filter)) return podPlace === filter
  return norm(podPlace).includes(norm(filter)) || placeMatches(podPlace, filter)
}
export function placeMatches(name, query) {
  const q = norm(query)
  if (!q) return true
  const p = PLACE_BY_ID[name]
  const hay = [name, p?.en, ...(p?.keys || [])].map(norm)
  return hay.some((h) => h.includes(q))
}

export const CONFLICT_WINDOW_MIN = 60 // 같은 사람이 ±60분 안의 팟 두 곳에 동시에 확정될 수 없음

export const ERR = {
  FULL: '방금 자리가 다 찼어요. 다른 팟을 확인해 주세요.',
  LUGGAGE: '캐리어 자리가 부족해요. 캐리어 개수를 줄이거나 다른 팟을 찾아주세요.',
  DUPLICATE: '비슷한 시간에 이미 확정된 팟이 있어요. 중복 확정은 막혀 있어요.',
  DUPLICATE_REQUEST: '비슷한 시간에 이미 기다리는 탑승 요청이 있어요. 그 요청을 취소한 뒤 다시 요청해 주세요.',
  DECLINED: '모집자가 이번 팟 요청을 거절했어요. 다른 팟을 찾아봐 주세요.',
  NO_REQUEST: '기다리는 요청이 없어요.',
  REQUESTER_DEBT: '요청한 사람에게 보내지 않은 정산이 있어서 지금은 수락할 수 없어요.',
  REQUESTER_BUSY: '요청한 사람이 비슷한 시간의 다른 팟에 이미 확정돼서 요청이 닫혔어요.',
  CLOSED: '취소된 팟이에요.',
  DEPARTED: '이미 출발해서 정산 중인 팟이에요.',
  NOT_HOST: '모집자만 할 수 있어요.',
  NOT_MEMBER: '팟 멤버만 할 수 있어요.',
  BAD_FARE: '요금을 1,000원 이상으로 입력해 주세요.',
  TOO_EARLY: '탑승 확인은 출발 예정 10분 전부터 할 수 있어요.',
  BAD_PLACE: '장소를 1~30자로 입력해 주세요.',
  SAME_PLACE: '출발지와 도착지가 같아요.',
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
export const errText = (code) => t(ERR[code] || '잠시 후 다시 시도해 주세요.')

// ---- 전화번호 (화면 입력용. 최종 확인은 서버가 한다) ----
export const phoneDigits = (v) => String(v || '').replace(/\D/g, '').slice(0, 11)
export function formatPhone(v) {
  const d = phoneDigits(v)
  if (d.length < 4) return d
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
}
export const isValidPhone = (v) => /^010\d{8}$/.test(phoneDigits(v))

// ---- 표정 (CLAUDE.md '표정 점수') ----
// 점수 = 100 × (완료 + 3) ÷ (완료 + 3 + 3 × 최근 180일 노쇼). 서버(private.score_of)와 같은 식
export const APPROVAL_THRESHOLD = 75
export const NEWBIE_RIDES = 3
export const FACES = {
  egg: { emoji: '🥚', label: '새내기' },
  sparkle: { emoji: '😄', label: '반짝' },
  good: { emoji: '🙂', label: '좋음' },
  okay: { emoji: '😐', label: '보통' },
  sleepy: { emoji: '😴', label: '졸고 있어요' },
}
export function scoreOf(completed, noshowRecent) {
  const score = Math.round((100 * (completed + 3)) / (completed + 3 + 3 * noshowRecent))
  const face = noshowRecent === 0 && completed < NEWBIE_RIDES ? 'egg'
    : score >= 90 ? 'sparkle' : score >= 75 ? 'good' : score >= 55 ? 'okay' : 'sleepy'
  return { completed, noshow_recent: noshowRecent, score, face, needs_approval: score < APPROVAL_THRESHOLD }
}
export const faceOf = (key) => FACES[key] || FACES.egg
export const faceLabel = (key) => t(faceOf(key).label)
// 다른 사람에게 보이는 한 줄: 표정 + 완료 횟수
export const publicProfileText = (p) => `${faceLabel(p?.face)} · ${t('완료 {n}회', { n: p?.completed ?? 0 })}`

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

// 탑승 확인(노쇼 선택)을 열 수 있는 시각: 출발 예정 10분 전 (서버 set_fare 와 같음)
export const BOARDING_CHECK_LEAD_MIN = 10
export const boardingCheckOpensAt = (pod) => new Date(new Date(pod.depart_at).getTime() - BOARDING_CHECK_LEAD_MIN * 60000)

const STATE_LABEL = {
  open: '모집중',
  full: '마감',
  departed: '출발·정산중',
  cancelled: '취소됨',
  expired: '시간 지남',
}
export const stateLabel = (s) => t(STATE_LABEL[s])

const DOW = { ko: ['일', '월', '화', '수', '목', '금', '토'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] }
export function fmtTime(iso) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export function fmtDate(iso) {
  const d = new Date(iso)
  const today = new Date()
  const tmr = new Date(); tmr.setDate(today.getDate() + 1)
  const same = (a, b) => a.toDateString() === b.toDateString()
  const dow = (isEn() ? DOW.en : DOW.ko)[d.getDay()]
  const base = isEn() ? `${d.getMonth() + 1}/${d.getDate()} (${dow})` : `${d.getMonth() + 1}/${d.getDate()}(${dow})`
  if (same(d, today)) return `${t('오늘')} ${base}`
  if (same(d, tmr)) return `${t('내일')} ${base}`
  return base
}
export function won(n) {
  const v = Number(n || 0).toLocaleString('ko-KR')
  return isEn() ? `₩${v}` : `${v}원`
}

export function shareUrl(id) {
  return `${location.origin}${location.pathname}#/p/${id}`
}

export function shareText(pod) {
  const lug = pod.members.reduce((s, m) => s + m.luggage, 0)
  return [
    `[같이카] ${fmtDate(pod.depart_at)} ${fmtTime(pod.depart_at)}`,
    `${placeLabel(pod.origin)} → ${placeLabel(pod.dest)}`,
    t('현재 {n}/{cap} · 캐리어 {lug}/{maxLug}', { n: pod.members.length, cap: pod.capacity, lug, maxLug: pod.max_luggage }),
    pod.note ? t('메모: {note}', { note: pod.note }) : null,
    `👉 ${t('링크에서 바로 합류')}: ${shareUrl(pod.id)}`,
  ].filter(Boolean).join('\n')
}

// ---- 장소 즐겨찾기 (기기에 저장) ----
const FAV_KEY = 'gachika-fav-places'
export function getFavPlaces() {
  try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]') } catch { return [] }
}
export function toggleFavPlace(name) {
  const cur = getFavPlaces()
  const next = cur.includes(name) ? cur.filter((x) => x !== name) : [name, ...cur].slice(0, 12)
  try { localStorage.setItem(FAV_KEY, JSON.stringify(next)) } catch {}
  return next
}
