import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api/index.js'
import ListView from './views/ListView.jsx'
import CreateView from './views/CreateView.jsx'
import PodView from './views/PodView.jsx'
import AboutView from './views/AboutView.jsx'
import AuthSheet from './views/AuthSheet.jsx'
import MeView from './views/MeView.jsx'
import { t, useLang, setLang } from './i18n.js'

function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/'
  const m = h.match(/^\/p\/([\w-]+)/)
  if (m) return { name: 'pod', id: m[1] }
  if (h.startsWith('/new')) return { name: 'new' }
  if (h.startsWith('/about')) return { name: 'about' }
  if (h.startsWith('/me')) return { name: 'me' }
  return { name: 'list' }
}

export const go = (path) => { location.hash = path }

const LOAD_TIMEOUT_MS = 10000 // 이 시간 안에 응답이 없으면 '불러오기 실패'로 안내

// 실시간 변경을 짧게 묶어서 다시 불러오는 훅
export function useLive(loader, deps) {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState(null)
  const timer = useRef(null)
  const run = useCallback(() => {
    let settled = false
    const t = setTimeout(() => { if (!settled) setError('TIMEOUT') }, LOAD_TIMEOUT_MS)
    loader()
      .then((d) => { setData(d); setError(null) })
      .catch((e) => { console.error('[같이카] 불러오기 실패:', e); setError(e.message || 'ERROR') })
      .finally(() => { settled = true; clearTimeout(t) })
  }, deps) // eslint-disable-line
  useEffect(() => {
    run()
    const off = api.subscribe(() => {
      clearTimeout(timer.current)
      timer.current = setTimeout(run, 120)
    })
    const iv = setInterval(run, 30000) // 시간 경과 상태 갱신용
    return () => { off(); clearInterval(iv); clearTimeout(timer.current) }
  }, [run])
  // 다시 시도: 오류 표시를 지우고 '불러오는 중'으로 돌아간 뒤 재요청
  const reload = useCallback(() => { setError(null); run() }, [run])
  return { data, error, reload }
}

// 실시간 연결 상태 (live 모드에서만 의미 있음): 'connecting' | 'connected' | 'disconnected'
// 끊김은 1.5초 이상 이어질 때만 표시해서 순간적인 재연결로 화면이 깜빡이지 않게 한다.
function useConnection() {
  const [status, setStatus] = useState(api.status ? api.status() : 'connected')
  const [shownOff, setShownOff] = useState(false)
  useEffect(() => (api.onStatus ? api.onStatus(setStatus) : undefined), [])
  useEffect(() => {
    if (status !== 'disconnected') { setShownOff(false); return }
    const t = setTimeout(() => setShownOff(true), 1500)
    return () => clearTimeout(t)
  }, [status])
  return { status, disconnected: api.mode === 'live' && shownOff }
}

// 불러오기 실패: 기술적 오류 대신 사용자가 할 수 있는 행동을 안내
export function LoadError({ what, onRetry, compact }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="load-error" role="alert">
      <h3>{t('{what} 불러오지 못했어요', { what })}</h3>
      {!compact && <p>{t('인터넷 연결을 확인한 뒤 다시 시도해 주세요. 계속 안 되면 잠시 후 다시 열어 주세요.')}</p>}
      {compact && <p>{t('지금 보이는 정보는 최신이 아닐 수 있어요.')}</p>}
      <button className="btn solid" disabled={busy} onClick={() => { setBusy(true); onRetry(); setTimeout(() => setBusy(false), 1200) }}>
        {busy ? t('다시 불러오는 중…') : t('다시 시도')}
      </button>
    </div>
  )
}

export default function App() {
  const lang = useLang() // 언어가 바뀌면 전체를 다시 그린다
  const [route, setRoute] = useState(parseHash())
  // account: undefined = 확인 중, null = 로그인 전(둘러보기), 객체 = 로그인한 계정 {id, nickname, phone_masked}
  const [account, setAccount] = useState(undefined)
  const [toast, setToast] = useState(null)
  const [auth, setAuth] = useState(null) // { intent, then }: 가입·로그인 후 이어서 실행할 행동
  const toastTimer = useRef(null)

  const refreshMe = useCallback(() => api.me().then((a) => setAccount(a || null)).catch((e) => { console.error(e); setAccount((cur) => cur ?? null) }), [])
  useEffect(() => { refreshMe() }, [refreshMe])
  // 내 표정 점수는 정산·노쇼 기록으로 바뀌므로, 로그인한 동안에는 변경이 생길 때 다시 읽는다
  const loggedIn = !!account
  useEffect(() => {
    if (!loggedIn) return
    let tm = null
    const off = api.subscribe(() => { clearTimeout(tm); tm = setTimeout(refreshMe, 400) })
    return () => { off(); clearTimeout(tm) }
  }, [loggedIn, refreshMe])

  // 화면들이 쓰는 me: 로그인 전에는 id 가 없는 손님
  const me = account || GUEST

  useEffect(() => {
    const on = () => { setRoute(parseHash()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const notify = useCallback((msg, kind = 'info') => {
    clearTimeout(toastTimer.current)
    setToast({ msg, kind })
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  // 계정이 필요한 행동(합류·팟 올리기) 직전에만 가입을 묻고, 끝나면 그 행동을 이어서 실행한다
  const requireAccount = useCallback((intent, then) => {
    if (account) return then(account)
    setAuth({ intent, then })
  }, [account])

  const ctx = { me, notify, requireAccount }
  const conn = useConnection()
  const modeLabel = t(api.mode !== 'live' ? '로컬 데모'
    : conn.disconnected ? '연결 끊김' : conn.status === 'connected' ? '실시간' : '연결 중')
  const modeClass = api.mode !== 'live' ? '' : conn.disconnected ? 'disconnected' : conn.status

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand" onClick={() => go('/')} aria-label={t('홈')}>
          <span className="logo">같이<b>카</b></span>
        </button>
        <span className={`mode ${api.mode} ${modeClass}`} title={t(api.mode === 'live' ? '모든 기기와 실시간 공유 상태' : '이 브라우저에서만 저장되는 데모 모드')}>
          <i />{modeLabel}
        </span>
        <button className="lang" onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
          aria-label={lang === 'ko' ? 'Switch to English' : '한국어로 바꾸기'} lang={lang === 'ko' ? 'en' : 'ko'}>
          {lang === 'ko' ? 'EN' : '한'}
        </button>
        {account !== undefined && (
          <button className="who" onClick={() => (account ? go('/me') : requireAccount('login', () => {}))}>
            {account ? account.nickname : t('로그인')}
          </button>
        )}
      </header>

      <main>
        {conn.disconnected && (
          <div className="conn-banner" role="status" aria-live="polite">
            <div className="grow">
              <b>{t('실시간 연결이 끊겼어요')}</b>
              {t('빈자리 표시가 늦을 수 있어요. 자동으로 다시 연결하는 중이에요.')}
            </div>
            <button className="btn" onClick={() => location.reload()}>{t('새로고침')}</button>
          </div>
        )}
        {route.name === 'list' && <ListView {...ctx} />}
        {route.name === 'new' && <CreateView {...ctx} />}
        {route.name === 'pod' && <PodView key={route.id} id={route.id} {...ctx} />}
        {route.name === 'about' && <AboutView />}
        {route.name === 'me' && <MeView {...ctx} account={account} onSignedOut={() => setAccount(null)} />}
      </main>

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.msg}</div>}

      {auth && (
        <AuthSheet
          intent={auth.intent}
          onCancel={() => setAuth(null)}
          onDone={(acc, created) => {
            setAccount(acc)
            refreshMe() // 표정 점수까지 포함한 계정 정보로 갱신
            const then = auth.then
            setAuth(null)
            notify(created ? t('가입했어요. 반가워요, {name}님!', { name: acc.nickname }) : t('{name}님으로 로그인했어요.', { name: acc.nickname }), 'ok')
            then(acc)
          }}
        />
      )}
    </div>
  )
}

const GUEST = { id: null, nickname: '', guest: true }
