import { createClient } from '@supabase/supabase-js'
import { sendCode, verifyCode, signOutSession } from '../auth/phoneAuth.js'

export function makeSupabaseApi(url, key) {
  const sb = createClient(url, key, { realtime: { params: { eventsPerSecond: 20 } } })

  // ---- 실시간 연결 상태 (화면 표시용 읽기 전용) ----
  let status = 'connecting'
  const statusListeners = new Set()
  const changeListeners = new Set()
  const setStatus = (next) => {
    if (next === status) return
    const recovered = status === 'disconnected' && next === 'connected'
    status = next
    statusListeners.forEach((l) => l(status))
    if (recovered) changeListeners.forEach((l) => l()) // 끊긴 동안 놓친 변경을 다시 불러온다
  }
  let statusChannel = null
  const watchStatus = () => {
    if (statusChannel) return
    statusChannel = sb.channel('gachika-status').subscribe((st) => {
      if (st === 'SUBSCRIBED') setStatus('connected')
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') setStatus('disconnected')
    })
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', () => setStatus('disconnected'))
    }
  }

  const rpc = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args)
    if (error) throw new Error(error.message)
    return data
  }

  // 신뢰 기록 요약: 숫자만 받는다 (번호·원본 기록 없음)
  const trust = async (ids) => {
    const uniq = [...new Set(ids.filter(Boolean))]
    if (!uniq.length) return {}
    const { data, error } = await sb.rpc('trust_summary', { p_ids: uniq })
    if (error) throw new Error(error.message)
    return Object.fromEntries((data || []).map((r) => [r.user_id, r]))
  }

  return {
    mode: 'live',

    async listPods() {
      const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString()
      const { data, error } = await sb
        .from('pods')
        .select('*, members(*)')
        .gte('depart_at', since)
        .order('depart_at', { ascending: true })
        .limit(200)
      if (error) throw new Error(error.message)
      return data
    },

    async getPod(id) {
      const { data, error } = await sb.from('pods').select('*, members(*), messages(*)').eq('id', id).maybeSingle()
      if (error) throw new Error(error.message)
      if (data) {
        data.members.sort((a, b) => a.joined_at.localeCompare(b.joined_at))
        data.messages.sort((a, b) => a.id - b.id)
        data.trust = await trust(data.members.map((m) => m.user_id)).catch(() => ({}))
      }
      return data
    },

    // ---- 계정 (인증 방식은 src/auth/phoneAuth.js 에서만 바뀐다) ----
    async me() {
      const { data } = await sb.auth.getSession()
      if (!data.session) return null
      return rpc('my_account')
    },
    sendCode: (digits) => sendCode(sb, digits),
    async signIn({ digits, code, nickname, consent }) {
      const v = await verifyCode(sb, digits, code)
      if (!v.ok) return v
      return rpc('sign_in_with_phone', { p_phone: digits, p_code: code, p_nickname: nickname || null, p_consent: !!consent })
    },
    async signOut() {
      await rpc('sign_out_device').catch(() => {})
      await signOutSession(sb)
    },
    async deleteAccount() {
      const r = await rpc('delete_account')
      if (r.ok) await signOutSession(sb)
      return r
    },
    myRecords: () => rpc('my_records'),
    trust,

    // 쓰기 함수에는 사용자 ID를 보내지 않는다. 서버가 로그인 세션으로 직접 판단한다.
    // (첫 인자 me 는 로컬 데모와 호출 모양을 맞추기 위한 것이며 서버로 보내지 않음)
    createPod: (_me, f) => rpc('create_pod', {
      p_origin: f.origin, p_dest: f.dest, p_at: f.departAt,
      p_capacity: f.capacity, p_max_luggage: f.maxLuggage, p_luggage: f.luggage, p_note: f.note,
    }),
    joinPod: (_me, podId, luggage) => rpc('join_pod', { p_pod: podId, p_luggage: luggage }),
    leavePod: (_me, podId) => rpc('leave_pod', { p_pod: podId }),
    setFare: (_me, podId, fare, noshow = []) => rpc('set_fare', { p_pod: podId, p_fare: fare, p_noshow: noshow }),
    markPaid: (_me, podId, paid) => rpc('mark_paid', { p_pod: podId, p_paid: paid }),
    sendMessage: (_me, podId, body) => rpc('send_message', { p_pod: podId, p_body: body }),

    status: () => status,
    onStatus(fn) {
      watchStatus()
      statusListeners.add(fn)
      fn(status)
      return () => statusListeners.delete(fn)
    },

    subscribe(onChange) {
      changeListeners.add(onChange)
      const ch = sb
        .channel('gachika-all')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pods' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
        .subscribe()
      return () => { changeListeners.delete(onChange); sb.removeChannel(ch) }
    },
  }
}
