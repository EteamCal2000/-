// =============================================================
// 다국어 (한국어 / English) — 라이브러리 없이 사전 하나로 처리
//   t('한국어 문장 {n}', { n: 3 })  → 영어 모드면 EN 사전의 같은 키를 쓴다.
//   키는 한국어 원문 그대로라서, 영어 번역이 빠져도 한국어로 보인다(화면이 깨지지 않음).
//   '같이카'는 브랜드라 두 언어 모두 그대로 쓴다.
// =============================================================
import { useSyncExternalStore } from 'react'
import { EN } from './i18n.en.js'

const KEY = 'gachika-lang'
const listeners = new Set()

function initialLang() {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'ko' || saved === 'en') return saved
  } catch {}
  return (navigator.language || 'ko').toLowerCase().startsWith('ko') ? 'ko' : 'en'
}

let lang = initialLang()
if (typeof document !== 'undefined') document.documentElement.lang = lang

export const getLang = () => lang
export const isEn = () => lang === 'en'

export function setLang(next) {
  if (next !== 'ko' && next !== 'en') return
  lang = next
  try { localStorage.setItem(KEY, next) } catch {}
  document.documentElement.lang = next
  listeners.forEach((l) => l())
}

export function useLang() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, getLang)
}

const missing = new Set()
export function t(ko, vars) {
  let s = ko
  if (lang === 'en') {
    if (EN[ko] != null) s = EN[ko]
    else if (import.meta.env.DEV && !missing.has(ko)) { missing.add(ko); console.warn('[i18n] EN 번역 없음:', ko) }
  }
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m))
  return s
}
