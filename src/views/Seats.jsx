import { t } from '../i18n.js'

export default function Seats({ n, cap, big }) {
  return (
    <span className={`seats ${big ? 'big' : ''}`} aria-label={t('{cap}자리 중 {n}자리 확정', { cap, n })}>
      {Array.from({ length: cap }).map((_, i) => <i key={i} className={i < n ? 'on' : ''} />)}
      <b>{n}/{cap}</b>
    </span>
  )
}
