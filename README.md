# 같이카 — 한동대 택시 합승 (베타 전 완성본, v4)

배포 주소: https://hgucarride.vercel.app

공학설계입문 · Concept B "웹 즉시매칭형". 한국어/English.

- 남은 자리 실시간 표시, **누르면 즉시 확정** (DB 행 잠금으로 정원 초과 0건)
- ±60분 안의 다른 팟과 **중복 확정 자동 차단**
- 캐리어 정원 자동 판정, 전화번호 없이 팟 전용 채팅
- 출발지·도착지: 검색 · ★ 즐겨찾기 · 기타(직접 입력)
- 택시 도착 후 모집자가 노쇼 선택 → 노쇼는 0원, 탄 사람끼리 1/n(10원 올림), 노쇼 기록
- 프로필 표정(🥚 😄 🙂 😐 😴): 점수 = 100 × (완료+3) ÷ (완료+3+3×최근 180일 노쇼). 75점 미만은 모집자 승인 후 합류. 다른 사람에게는 표정과 완료 횟수만 공개
- 톡방용 글·링크·QR 자동 생성 → 링크에서 바로 합류(처음이면 휴대전화로 한 번 가입)

## 실행
```
npm install
npm run dev
```
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`가 없으면 **로컬 데모 모드**(이 브라우저에서만 저장)로 동작합니다.

## 실시간 모드 (Supabase)
1. Supabase → Authentication → Sign In / Providers → **Allow anonymous sign-ins** 켜기 (계정은 익명 세션 + 전화번호로 만듦, 비용 0원)
   - 같은 와이파이에서 많은 사람이 가입하면 Authentication → Rate Limits 의 익명 로그인 한도(기본 시간당 30)를 올리기
2. Supabase 프로젝트 → SQL Editor → `supabase/schema.sql` 전체 실행 (버전이 바뀔 때마다 다시 실행. 여러 번 실행해도 안전)
3. Project Settings → API에서 Project URL, anon(publishable) key 복사
4. Vercel → Settings → Environment Variables에 위 두 값 등록 후 Redeploy

## 베타 한계
휴대전화 인증은 테스트 단계(문자 미발송, 아무 숫자나 통과 — 공개 전 교체 필수, CLAUDE.md 참고), 실제 송금 없음, 팟·멤버·채팅은 누구나 읽기 가능(전화번호는 비공개 스키마).
