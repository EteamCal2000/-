import { faceOf, faceLabel } from '../lib/core.js'

// 프로필 표정. 낮은 단계도 놀리는 느낌이 없도록 색·경고 없이 같은 모양으로 보여준다.
export default function Face({ face, size = 'm' }) {
  return (
    <span className={`face face-${size}`} role="img" aria-label={faceLabel(face)} title={faceLabel(face)}>
      {faceOf(face).emoji}
    </span>
  )
}
