// Supabase 키가 없을 때 쓰는 로컬 데모 백엔드.
// 같은 브라우저의 탭끼리만 공유되며, 규칙은 supabase/schema.sql 과 동일합니다.
// 계정도 브라우저 안에서 흉내 냅니다(전화번호 1개 = 계정 1개, 번호는 계정 함수 밖으로 나가지 않음).
import { CONFLICT_WINDOW_MIN, BOARDING_CHECK_LEAD_MIN, splitFare, phoneDigits, scoreOf } from '../lib/core.js'
import { sendCode, verifyCode } from '../auth/phoneAuth.js'

const KEY = 'gachika-local-db-v4'
const SESSION = 'gachika-local-session'
let chan = null
try { chan = new BroadcastChannel('gachika') } catch {}

function seed() {
  const now = Date.now()
  const accounts = []
  const acc = (nickname) => { const a = { id: crypto.randomUUID(), phone: null, nickname, is_demo: true, created_at: new Date(now).toISOString() }; accounts.push(a); return a }
  const mk = (name, origin, dest, mins, cap, lug, note, extra) => {
    const id = crypto.randomUUID()
    const host = acc(name)
    const at = new Date(now + mins * 60000).toISOString()
    const members = [{ pod_id: id, user_id: host.id, nickname: name, luggage: 0, paid: false, boarded: true, joined_at: new Date(now - 600000).toISOString() }]
    for (let i = 1; i <= extra; i++) {
      const m = acc(`동승자${i}`)
      members.push({ pod_id: id, user_id: m.id, nickname: m.nickname, luggage: 0, paid: false, boarded: true, joined_at: new Date(now - 500000 + i).toISOString() })
    }
    return { id, host_id: host.id, host_name: name, origin, dest, depart_at: at, capacity: cap, max_luggage: lug, note, fare: null, fare_set_at: null, status: 'open', created_at: new Date(now - 600000).toISOString(), members, messages: [], requests: [] }
  }
  const pods = [
    mk('택정러', '한동대 택시정류장', '포항역', 90, 4, 2, 'KTX 타요', 1),
    mk('복학생', '한동대 택시정류장', '포항시외버스터미널', 150, 4, 2, '', 2),
    mk('도서관러', '포항역', '한동대', 200, 4, 3, '도착 기차 늦으면 채팅 주세요', 0),
    mk('야식러', '그할마(GS)', '유야', 40, 4, 1, '중간하차 가능', 3),
    mk('느헴주민', '한동대 택시정류장', '양덕(다이소)', 300, 3, 1, '', 0),
  ]
  return { pods, accounts, msgId: 1 }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const db = JSON.parse(raw)
      db.pods.forEach((p) => { p.requests ||= [] })
      return db
    }
  } catch {}
  const db = seed()
  save(db, false)
  return db
}
function save(db, notify = true) {
  try { localStorage.setItem(KEY, JSON.stringify(db)) } catch {}
  if (notify) { chan?.postMessage('changed'); listeners.forEach((l) => l()) }
}
const listeners = new Set()
chan && (chan.onmessage = () => listeners.forEach((l) => l()))

const delay = () => new Promise((r) => setTimeout(r, 120 + Math.random() * 180)) // 네트워크 지연 흉내
const clone = (x) => JSON.parse(JSON.stringify(x))
const getSession = () => { try { return localStorage.getItem(SESSION) } catch { return null } }
const setSession = (id) => { try { id ? localStorage.setItem(SESSION, id) : localStorage.removeItem(SESSION) } catch {} }
const mask = (p) => (p ? '010-****-' + p.slice(-4) : null)
const pub = (a) => ({ id: a.id, nickname: a.nickname, phone_masked: mask(a.phone), created_at: a.created_at })

// 서버의 private.current_account() 와 같은 역할: 화면이 보낸 ID가 아니라 세션으로 판단
function current(db) {
  const id = getSession()
  return db.accounts.find((a) => a.id === id && !a.deleted_at) || null
}

function conflicting(db, userId, at, except) {
  const t = new Date(at).getTime()
  return db.pods.find((p) =>
    p.id !== except && p.status === 'open' && p.fare == null &&
    p.members.some((m) => m.user_id === userId) &&
    Math.abs(new Date(p.depart_at).getTime() - t) < CONFLICT_WINDOW_MIN * 60000)
}
function unpaid(db, userId) {
  for (const p of db.pods) {
    if (p.fare == null || p.host_id === userId) continue
    const m = p.members.find((x) => x.user_id === userId)
    if (m && m.boarded !== false && !m.paid) {
      return { pod: p.id, amount: splitFare(p.fare, p.members.filter((x) => x.boarded !== false).length).per, host: p.host_name }
    }
  }
  return null
}
// 서버의 private.score_of 와 같은 규칙 (완료 = 정산된 팟에 실제 탑승, 노쇼는 최근 180일만 점수에 반영)
function scoreFor(db, id) {
  let completed = 0, recent = 0, total = 0
  for (const p of db.pods) {
    const m = p.members.find((x) => x.user_id === id)
    if (!m || p.fare == null) continue
    if (m.boarded !== false) { if (p.status === 'open') completed++ }
    else {
      total++
      if (Date.now() - new Date(p.depart_at).getTime() < 180 * 86400e3) recent++
    }
  }
  return { ...scoreOf(completed, recent), noshow_total: total }
}
// 다른 사람에게 주는 공개 요약: 표정과 완료 횟수만
function trustOf(db, ids) {
  const out = {}
  for (const id of [...new Set(ids.filter(Boolean))].slice(0, 30)) {
    const sc = scoreFor(db, id)
    out[id] = { user_id: id, completed: sc.completed, face: sc.face }
  }
  return out
}
// RLS 흉내: 요청은 본인 것과 내가 모집한 팟의 것만
function visibleRequests(p, meId) {
  return (p.requests || []).filter((r) => r.user_id === meId || p.host_id === meId)
}

export function makeLocalApi() {
  return {
    mode: 'local',
    async listPods() {
      await delay()
      const since = Date.now() - 6 * 3600 * 1000
      const db = load()
      const meId = current(db)?.id
      return clone(db.pods.filter((p) => new Date(p.depart_at).getTime() >= since)
        .sort((a, b) => a.depart_at.localeCompare(b.depart_at))
        .map((p) => ({ ...p, messages: undefined, requests: visibleRequests(p, meId) })))
    },
    async getPod(id) {
      await delay()
      const db = load()
      const p = db.pods.find((x) => x.id === id)
      if (!p) return null
      const requests = visibleRequests(p, current(db)?.id)
      const ids = [p.host_id, ...p.members.map((m) => m.user_id), ...requests.filter((r) => r.status === 'pending').map((r) => r.user_id)]
      return { ...clone(p), requests: clone(requests), profiles: trustOf(db, ids) }
    },

    // ---- 계정 ----
    async me() {
      await delay()
      const db = load()
      const a = current(db)
      return a ? { ...pub(a), score: scoreFor(db, a.id), approval_threshold: 75 } : null
    },
    sendCode: (digits) => sendCode(null, digits),
    async signIn({ digits, code, nickname, consent }) {
      await delay()
      const v = await verifyCode(null, digits, code)
      if (!v.ok) return v
      if (!/^010\d{8}$/.test(phoneDigits(digits))) return { ok: false, code: 'BAD_PHONE' }
      const phone = '+82' + phoneDigits(digits).slice(1)
      const db = load()
      let a = db.accounts.find((x) => x.phone === phone)
      let created = false
      if (!a) {
        const nick = (nickname || '').trim()
        if (!nick) return { ok: false, code: 'NEED_PROFILE' }
        if (nick.length > 12) return { ok: false, code: 'BAD_NICKNAME' }
        if (!consent) return { ok: false, code: 'CONSENT_REQUIRED' }
        a = { id: crypto.randomUUID(), phone, nickname: nick, is_demo: false, consented_at: new Date().toISOString(), created_at: new Date().toISOString() }
        db.accounts.push(a)
        created = true
        save(db, false)
      }
      setSession(a.id)
      return { ok: true, code: created ? 'CREATED' : 'SIGNED_IN', account: pub(a) }
    },
    async signOut() { setSession(null) },
    async deleteAccount() {
      await delay()
      const db = load()
      const a = current(db)
      if (!a) return { ok: false, code: 'AUTH_REQUIRED' }
      const debt = unpaid(db, a.id)
      if (debt) return { ok: false, code: 'DEBT', debt }
      const active = db.pods.find((p) => p.status === 'open' && p.fare == null &&
        new Date(p.depart_at).getTime() > Date.now() - 86400e3 && p.members.some((m) => m.user_id === a.id))
      if (active) return { ok: false, code: 'ACTIVE_POD', pod: active.id }
      const label = '탈퇴한 멤버'
      a.phone = null; a.nickname = label; a.deleted_at = new Date().toISOString()
      for (const p of db.pods) {
        p.requests.forEach((r) => { if (r.user_id === a.id) { r.nickname = label; if (r.status === 'pending') { r.status = 'cancelled'; r.decided_at = new Date().toISOString() } } })
        if (p.host_id === a.id) p.host_name = label
        p.members.forEach((m) => { if (m.user_id === a.id) m.nickname = label })
        p.messages.forEach((m) => { if (m.user_id === a.id) m.nickname = label })
      }
      save(db)
      setSession(null)
      return { ok: true, code: 'DELETED' }
    },
    async myRecords() {
      await delay()
      const db = load()
      const a = current(db)
      if (!a) return []
      return db.pods
        .filter((p) => p.fare != null && p.status === 'open' && p.members.some((m) => m.user_id === a.id))
        .map((p) => {
          const m = p.members.find((x) => x.user_id === a.id)
          return { pod: p.id, depart_at: p.depart_at, origin: p.origin, dest: p.dest, fare: p.fare, is_host: p.host_id === a.id,
            boarded: m.boarded !== false, paid: m.paid, share: splitFare(p.fare, p.members.filter((x) => x.boarded !== false).length).per }
        })
        .sort((x, y) => y.depart_at.localeCompare(x.depart_at))
    },
    async trust(ids) { return trustOf(load(), ids) },

    // ---- 팟 (화면이 넘긴 me 는 쓰지 않고 세션으로 판단: 서버와 같은 규칙) ----
    async createPod(_me, f) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const debt = unpaid(db, me.id)
      if (debt) return { ok: false, code: 'DEBT', debt }
      const c = conflicting(db, me.id, f.departAt, null)
      if (c) return { ok: false, code: 'DUPLICATE', conflict: c.id }
      if (f.luggage > f.maxLuggage) return { ok: false, code: 'LUGGAGE' }
      const origin = String(f.origin || '').trim(), dest = String(f.dest || '').trim()
      if (!origin || !dest || origin.length > 30 || dest.length > 30) return { ok: false, code: 'BAD_PLACE' }
      if (origin === dest) return { ok: false, code: 'SAME_PLACE' }
      const id = crypto.randomUUID()
      db.pods.push({
        id, host_id: me.id, host_name: me.nickname, origin, dest, depart_at: f.departAt,
        capacity: f.capacity, max_luggage: f.maxLuggage, note: f.note || '', fare: null, fare_set_at: null, status: 'open',
        created_at: new Date().toISOString(),
        members: [{ pod_id: id, user_id: me.id, nickname: me.nickname, luggage: f.luggage, paid: false, boarded: true, joined_at: new Date().toISOString() }],
        messages: [], requests: [],
      })
      save(db)
      return { ok: true, code: 'CREATED', id }
    },
    async joinPod(_me, podId, luggage) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const debt = unpaid(db, me.id)
      if (debt) return { ok: false, code: 'DEBT', debt }
      const p = db.pods.find((x) => x.id === podId)
      if (!p || p.status !== 'open') return { ok: false, code: 'CLOSED' }
      if (p.fare != null) return { ok: false, code: 'DEPARTED' }
      if (p.members.some((m) => m.user_id === me.id)) return { ok: true, code: 'ALREADY' }
      const c = conflicting(db, me.id, p.depart_at, podId)
      if (c) return { ok: false, code: 'DUPLICATE', conflict: c.id }
      if (p.members.length >= p.capacity) return { ok: false, code: 'FULL' }
      if (p.members.reduce((s, m) => s + m.luggage, 0) + luggage > p.max_luggage) return { ok: false, code: 'LUGGAGE' }
      // 점수가 기준 미만이면 모집자에게 탑승 요청 (서버 join_pod 와 같음)
      if (scoreFor(db, me.id).needs_approval) {
        const mine = p.requests.find((r) => r.user_id === me.id)
        if (mine?.status === 'pending') return { ok: true, code: 'ALREADY_REQUESTED' }
        if (mine?.status === 'declined') return { ok: false, code: 'DECLINED' }
        const t0 = new Date(p.depart_at).getTime()
        const other = db.pods.some((q) => q.id !== podId && q.requests.some((r) => r.user_id === me.id && r.status === 'pending') &&
          Math.abs(new Date(q.depart_at).getTime() - t0) < 3600e3)
        if (other) return { ok: false, code: 'DUPLICATE_REQUEST' }
        const req = { pod_id: podId, user_id: me.id, nickname: me.nickname, luggage, status: 'pending', created_at: new Date().toISOString(), decided_at: null }
        if (mine) Object.assign(mine, req); else p.requests.push(req)
        save(db)
        return { ok: true, code: 'REQUESTED' }
      }
      p.members.push({ pod_id: podId, user_id: me.id, nickname: me.nickname, luggage, paid: false, boarded: true, joined_at: new Date().toISOString() })
      save(db)
      return { ok: true, code: 'JOINED', count: p.members.length }
    },
    async leavePod(_me, podId) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const p = db.pods.find((x) => x.id === podId)
      if (!p) return { ok: false, code: 'CLOSED' }
      if (p.fare != null) return { ok: false, code: 'DEPARTED' }
      if (p.host_id === me.id) {
        p.status = 'cancelled'
        p.requests.forEach((r) => { if (r.status === 'pending') { r.status = 'expired'; r.decided_at = new Date().toISOString() } })
      } else p.members = p.members.filter((m) => m.user_id !== me.id)
      save(db)
      return { ok: true, code: 'LEFT' }
    },
    async setFare(_me, podId, fare, noshow = []) {
      await delay()
      if (!fare || fare < 1000 || fare > 200000) return { ok: false, code: 'BAD_FARE' }
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const p = db.pods.find((x) => x.id === podId)
      if (!p || p.host_id !== me.id || p.status !== 'open' || p.fare != null) return { ok: false, code: 'NOT_HOST' }
      if (new Date(p.depart_at).getTime() > Date.now() + BOARDING_CHECK_LEAD_MIN * 60000) return { ok: false, code: 'TOO_EARLY' }
      p.requests.forEach((r) => { if (r.status === 'pending') { r.status = 'expired'; r.decided_at = new Date().toISOString() } })
      p.fare = fare
      p.fare_set_at = new Date().toISOString()
      p.members.forEach((m) => {
        if (m.user_id === me.id) m.paid = true
        else if (noshow.includes(m.user_id)) { m.boarded = false; m.paid = true }
      })
      save(db)
      return { ok: true, code: 'FARE_SET' }
    },
    async cancelRequest(podId) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const r = db.pods.find((x) => x.id === podId)?.requests.find((x) => x.user_id === me.id && x.status === 'pending')
      if (!r) return { ok: false, code: 'NO_REQUEST' }
      r.status = 'cancelled'; r.decided_at = new Date().toISOString()
      save(db)
      return { ok: true, code: 'CANCELLED' }
    },
    async respondRequest(podId, userId, accept) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const p = db.pods.find((x) => x.id === podId)
      if (!p || p.host_id !== me.id) return { ok: false, code: 'NOT_HOST' }
      const r = p.requests.find((x) => x.user_id === userId && x.status === 'pending')
      if (!r) return { ok: false, code: 'NO_REQUEST' }
      const decide = (st) => { r.status = st; r.decided_at = new Date().toISOString(); save(db) }
      if (!accept) { decide('declined'); return { ok: true, code: 'DECLINED' } }
      if (p.status !== 'open' || p.fare != null) return { ok: false, code: 'CLOSED' }
      if (unpaid(db, userId)) return { ok: false, code: 'REQUESTER_DEBT' }
      if (conflicting(db, userId, p.depart_at, podId)) { decide('expired'); return { ok: false, code: 'REQUESTER_BUSY' } }
      if (p.members.length >= p.capacity) return { ok: false, code: 'FULL' }
      if (p.members.reduce((s, m) => s + m.luggage, 0) + r.luggage > p.max_luggage) return { ok: false, code: 'LUGGAGE' }
      p.members.push({ pod_id: podId, user_id: userId, nickname: r.nickname, luggage: r.luggage, paid: false, boarded: true, joined_at: new Date().toISOString() })
      decide('accepted')
      return { ok: true, code: 'ACCEPTED' }
    },
    async markPaid(_me, podId, paid) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const p = db.pods.find((x) => x.id === podId)
      const m = p?.members.find((x) => x.user_id === me.id)
      if (!m || p.fare == null || m.boarded === false) return { ok: false, code: 'NOT_MEMBER' }
      m.paid = paid
      save(db)
      return { ok: true, code: 'PAID' }
    },
    async sendMessage(_me, podId, body) {
      await delay()
      const db = load()
      const me = current(db)
      if (!me) return { ok: false, code: 'AUTH_REQUIRED' }
      const p = db.pods.find((x) => x.id === podId)
      const m = p?.members.find((x) => x.user_id === me.id)
      if (!m) return { ok: false, code: 'NOT_MEMBER' }
      p.messages.push({ id: db.msgId++, pod_id: podId, user_id: me.id, nickname: m.nickname, body: body.trim().slice(0, 500), created_at: new Date().toISOString() })
      save(db)
      return { ok: true, code: 'SENT' }
    },
    // 로컬 데모는 네트워크가 없으므로 항상 연결 상태
    status: () => 'connected',
    onStatus(fn) { fn('connected'); return () => {} },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
