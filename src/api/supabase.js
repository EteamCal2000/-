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
  let dataChannel = null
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

  // 공개 프로필 요약: 표정과 완료 횟수만 받는다 (번호·점수·원본 기록 없음)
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
        .select('*, members(*), join_requests(*)')
        .gte('depart_at', since)
        .order('depart_at', { ascending: true })
        .limit(200)
      if (error) throw new Error(error.message)
      // join_requests 는 RLS로 '내 요청'이나 '내가 모집한 팟의 요청'만 온다
      return data.map(({ join_requests, ...p }) => ({ ...p, requests: join_requests || [] }))
    },

    async getPod(id) {
      const { data, error } = await sb.from('pods').select('*, members(*), messages(*), join_requests(*)').eq('id', id).maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) return data
      const { join_requests, ...pod } = data
      pod.requests = (join_requests || []).sort((a, b) => a.created_at.localeCompare(b.created_at))
      pod.members.sort((a, b) => a.joined_at.localeCompare(b.joined_at))
      pod.messages.sort((a, b) => a.id - b.id)
      const ids = [pod.host_id, ...pod.members.map((m) => m.user_id), ...pod.requests.filter((r) => r.status === 'pending').map((r) => r.user_id)]
      pod.profiles = await trust(ids).catch(() => ({}))
      return pod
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
    cancelRequest: (podId) => rpc('cancel_request', { p_pod: podId }),
    respondRequest: (podId, userId, accept) => rpc('respond_request', { p_pod: podId, p_user: userId, p_accept: accept }),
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

    // 실시간 채널은 하나만 열고 구독자들에게 나눠 준다.
    // (같은 이름의 채널을 두 번 subscribe 하면 supabase-js 가 오류를 던져 화면 전체가 멈춘다)
    subscribe(onChange) {
      changeListeners.add(onChange)
      if (!dataChannel) {
        const fire = () => changeListeners.forEach((l) => l())
        dataChannel = sb
          .channel('gachika-all')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'pods' }, fire)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, fire)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, fire)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'join_requests' }, fire)
          .subscribe()
      }
      // 채널은 앱이 열려 있는 동안 유지한다 (화면 전환 때 닫았다 다시 열면 같은 이름 충돌이 생길 수 있음)
      return () => { changeListeners.delete(onChange) }
    },
  }
}
