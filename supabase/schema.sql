-- =============================================================
-- 같이카 — Supabase 스키마 (v4: 멤버십 · 표정 점수 · 승인 요청)
-- Supabase 대시보드 > SQL Editor 에 전체를 붙여넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다(데모 팟만 매번 새로 만들어짐).
--
-- 실행 전 대시보드 설정:
--   Authentication > Sign In / Providers > "Allow anonymous sign-ins" 켜기
--   (계정은 익명 로그인 세션 위에 전화번호로 만듭니다. 비용 0원)
--
-- v2 → v3 처음 실행 시 기존 팟·멤버·채팅 기록을 한 번 초기화합니다.
-- =============================================================

create extension if not exists pgcrypto;

-- =============================================================
-- 1. 비공개 영역 (private 스키마)
--    Supabase API는 public 스키마만 외부에 노출합니다. 전화번호는 여기 두어
--    어떤 API 요청으로도 직접 조회할 수 없게 하고, RLS도 켜서 이중으로 막습니다.
-- =============================================================
create schema if not exists private;
revoke all on schema private from public;
do $$ begin
  execute 'revoke all on schema private from anon, authenticated';
exception when undefined_object then null; end $$;

create table if not exists private.settings (
  key   text primary key,
  value text not null
);
-- mock_otp = true : 테스트 단계. 인증번호는 숫자 4~6자리면 통과 (실제 문자 발송 없음)
-- mock_otp = false: 실제 문자 인증. Supabase Auth가 인증한 번호(auth.jwt()의 phone)만 인정
insert into private.settings(key, value) values ('mock_otp', 'true') on conflict (key) do nothing;

create table if not exists private.accounts (
  id            uuid primary key default gen_random_uuid(),
  phone         text unique,                 -- '+821012345678' 형식. 1번호 = 1계정 (DB가 중복을 막음)
  nickname      text not null check (char_length(nickname) between 1 and 12),
  is_demo       boolean not null default false,
  consented_at  timestamptz,                 -- 개인정보 수집·이용 동의 시각
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  deleted_at    timestamptz,                 -- 탈퇴 시각 (탈퇴하면 phone은 즉시 null)
  constraint phone_format check (phone is null or phone ~ '^\+8210[0-9]{8}$'),
  constraint phone_required check (phone is not null or is_demo or deleted_at is not null)
);

-- 로그인 세션(익명 로그인 ID) → 계정. 같은 번호로 다른 기기에서 들어오면 같은 계정에 연결
create table if not exists private.account_sessions (
  auth_uid    uuid primary key references auth.users(id) on delete cascade,
  account_id  uuid not null references private.accounts(id) on delete cascade,
  linked_at   timestamptz not null default now()
);

alter table private.settings         enable row level security;
alter table private.accounts         enable row level security;
alter table private.account_sessions enable row level security;
-- 정책을 하나도 만들지 않음 = 직접 조회 불가. 아래 security definer 함수만 접근
revoke all on all tables in schema private from public;
do $$ begin
  execute 'revoke all on all tables in schema private from anon, authenticated';
exception when undefined_object then null; end $$;

-- 전화번호 정규화: 010-1234-5678 / 01012345678 / +82 10 1234 5678 → +821012345678
create or replace function private.normalize_phone(p text)
returns text language sql immutable as $$
  select case
    when d ~ '^010[0-9]{8}$'   then '+82' || substr(d, 2)
    when d ~ '^8210[0-9]{8}$'  then '+' || d
    else null end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) s
$$;

create or replace function private.mask_phone(p text)
returns text language sql immutable as $$
  select case when p is null then null else '010-****-' || right(p, 4) end
$$;

-- 지금 로그인한 사람의 계정 ID (없으면 null). 모든 쓰기 함수는 이것으로만 사람을 판단
create or replace function private.current_account()
returns uuid language sql stable security definer set search_path = '' as $$
  select s.account_id
  from private.account_sessions s
  join private.accounts a on a.id = s.account_id
  where s.auth_uid = auth.uid() and a.deleted_at is null
$$;

-- =============================================================
-- 2. 공개 테이블 (팟 · 멤버 · 채팅). user_id/host_id = 계정 ID(무작위 UUID 문자열)
--    전화번호는 이 테이블들에 절대 들어가지 않습니다.
-- =============================================================
create table if not exists pods (
  id          uuid primary key default gen_random_uuid(),
  host_id     text not null,
  host_name   text not null,
  origin      text not null,
  dest        text not null,
  depart_at   timestamptz not null,           -- 택시 타는 곳에 모이는 예상 시각
  capacity    int  not null check (capacity between 2 and 4),
  max_luggage int  not null default 2 check (max_luggage between 0 and 4),
  note        text not null default '',
  fare        int,                             -- 탑승 후 Host가 입력한 총 요금
  status      text not null default 'open' check (status in ('open','cancelled')),
  created_at  timestamptz not null default now()
);
alter table pods add column if not exists fare_set_at timestamptz;   -- v3: 정산 요청 시각 (정산 기한 계산용)

create table if not exists members (
  pod_id    uuid not null references pods(id) on delete cascade,
  user_id   text not null,
  nickname  text not null,
  luggage   int  not null default 0 check (luggage between 0 and 2),
  paid      boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (pod_id, user_id)
);
alter table members add column if not exists boarded boolean not null default true;

create table if not exists messages (
  id         bigint generated always as identity primary key,
  pod_id     uuid not null references pods(id) on delete cascade,
  user_id    text not null,
  nickname   text not null,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists members_user_idx on members(user_id);
create index if not exists pods_depart_idx on pods(depart_at);
create index if not exists messages_pod_idx on messages(pod_id);

-- v4: 탑승 요청 (점수가 기준 미만인 사람은 바로 확정되지 않고 모집자 확인을 받는다)
create table if not exists join_requests (
  pod_id     uuid not null references pods(id) on delete cascade,
  user_id    text not null,
  nickname   text not null,
  luggage    int  not null default 0 check (luggage between 0 and 2),
  status     text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','expired')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (pod_id, user_id)
);
create index if not exists join_requests_user_idx on join_requests(user_id);

alter table pods     enable row level security;
alter table members  enable row level security;
alter table messages enable row level security;
alter table join_requests enable row level security;

-- 지금 로그인한 사람의 계정 ID (RLS 정책용. 본인 ID만 돌려주므로 공개해도 안전, 비로그인은 null)
create or replace function public.my_account_id()
returns text language sql stable security definer set search_path = '' as $$
  select private.current_account()::text
$$;
drop policy if exists "read own or hosted requests" on join_requests;
create policy "read own or hosted requests" on join_requests for select using (
  user_id = public.my_account_id()
  or exists (select 1 from public.pods p where p.id = join_requests.pod_id and p.host_id = public.my_account_id())
);
drop policy if exists "read pods" on pods;
drop policy if exists "read members" on members;
drop policy if exists "read messages" on messages;
create policy "read pods"     on pods     for select using (true);
create policy "read members"  on members  for select using (true);
create policy "read messages" on messages for select using (true);

-- ---------- v2 → v3 한 번만: 기기 ID로 쌓인 기존 기록 초기화 ----------
do $$ begin
  if coalesce((select value from private.settings where key = 'schema_version'), '') <> '3' then
    truncate pods, members, messages;
    insert into private.settings(key, value) values ('schema_version', '3')
      on conflict (key) do update set value = excluded.value;
  end if;
end $$;

-- =============================================================
-- 3. 예전 함수 제거: 브라우저가 보낸 사용자 ID를 믿던 버전은 남겨두면 위장에 쓰일 수 있음
-- =============================================================
drop function if exists create_pod(text, text, text, text, timestamptz, int, int, int, text);
drop function if exists join_pod(uuid, text, text, int);
drop function if exists leave_pod(uuid, text);
drop function if exists set_fare(uuid, text, int);
drop function if exists set_fare(uuid, text, int, text[]);
drop function if exists mark_paid(uuid, text, boolean);
drop function if exists send_message(uuid, text, text);
drop function if exists _conflicting_pod(text, timestamptz, uuid);
drop function if exists _unpaid(text);

-- =============================================================
-- 4. 규칙 함수 (내부용)
-- =============================================================
-- 같은 사람이 ±60분 안의 다른 팟에 이미 확정돼 있는지
create or replace function private.conflicting_pod(p_user text, p_at timestamptz, p_except uuid)
returns uuid language sql stable set search_path = public as $$
  select p.id from members m join pods p on p.id = m.pod_id
  where m.user_id = p_user
    and p.id <> coalesce(p_except, '00000000-0000-0000-0000-000000000000'::uuid)
    and p.status = 'open' and p.fare is null
    and abs(extract(epoch from (p.depart_at - p_at))) < 3600
  limit 1
$$;

-- 탑승했는데 송금 표시를 안 한 정산 (있으면 새 팟 참여·탈퇴 불가)
create or replace function private.unpaid(p_user text)
returns json language sql stable set search_path = public as $$
  select json_build_object('pod', p.id, 'amount',
           (ceil(p.fare::numeric / greatest((select count(*) from members b where b.pod_id = p.id and b.boarded), 1) / 10) * 10)::int,
           'host', p.host_name)
  from members m join pods p on p.id = m.pod_id
  where m.user_id = p_user and p.fare is not null and p.host_id <> p_user
    and m.boarded and not m.paid
  order by p.depart_at limit 1
$$;

-- v4 표정 점수: 100 × (완료 + 3) ÷ (완료 + 3 + 3 × 최근 180일 노쇼)
--   완료 = 정산까지 끝난 팟에 실제로 탄 횟수(모집자 포함). 직전취소는 넣지 않음(CLAUDE.md 참고)
--   표정: 노쇼 0회이고 완료 3회 미만 → egg(새내기) / 90↑ sparkle / 75↑ good / 55↑ okay / 그 밖 sleepy
--   75점 미만이면 합류가 '탑승 요청'이 되어 모집자 확인이 필요
create or replace function private.score_of(p_user text)
returns table(completed int, noshow_recent int, noshow_total int, score int, face text, needs_approval boolean)
language sql stable set search_path = public as $$
  with c as (
    select
      count(*) filter (where m.boarded and p.fare is not null and p.status = 'open')::int as completed,
      count(*) filter (where not m.boarded and p.fare is not null and p.depart_at > now() - interval '180 days')::int as noshow_recent,
      count(*) filter (where not m.boarded and p.fare is not null)::int as noshow_total
    from members m join pods p on p.id = m.pod_id
    where m.user_id = p_user
  ), s as (
    select *, round(100.0 * (completed + 3) / (completed + 3 + 3 * noshow_recent))::int as score from c
  )
  select completed, noshow_recent, noshow_total, score,
    case when noshow_recent = 0 and completed < 3 then 'egg'
         when score >= 90 then 'sparkle' when score >= 75 then 'good' when score >= 55 then 'okay'
         else 'sleepy' end,
    score < 75
  from s
$$;

create or replace function private.me_or_null()
returns private.accounts language sql stable security definer set search_path = '' as $$
  select a.* from private.accounts a where a.id = private.current_account()
$$;

-- =============================================================
-- 5. 계정 함수 (공개 API)
-- =============================================================
-- 전화번호로 로그인/가입. 인증번호 확인 방식은 private.settings 의 mock_otp 한 줄로 바뀜.
-- 반환: ok + account | NEED_PROFILE(새 번호: 닉네임·동의 필요) | 오류 코드
create or replace function public.sign_in_with_phone(
  p_phone text, p_code text, p_nickname text default null, p_consent boolean default false)
returns json language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_mock  boolean;
  v_phone text;
  v_acc   private.accounts;
  v_new   boolean := false;
  v_nick  text := nullif(btrim(coalesce(p_nickname, '')), '');
begin
  if v_uid is null then return json_build_object('ok', false, 'code', 'NO_SESSION'); end if;

  select value = 'true' into v_mock from private.settings where key = 'mock_otp';
  if coalesce(v_mock, false) then
    -- [테스트 단계] 실제 문자 없음: 숫자 4~6자리면 통과
    v_phone := private.normalize_phone(p_phone);
    if v_phone is null then return json_build_object('ok', false, 'code', 'BAD_PHONE'); end if;
    if coalesce(p_code, '') !~ '^[0-9]{4,6}$' then return json_build_object('ok', false, 'code', 'BAD_CODE'); end if;
  else
    -- [실제 인증] Supabase Auth가 문자로 인증한 번호만 인정 (사용자가 입력한 값은 무시)
    v_phone := private.normalize_phone(auth.jwt() ->> 'phone');
    if v_phone is null then return json_build_object('ok', false, 'code', 'NOT_VERIFIED'); end if;
  end if;

  perform pg_advisory_xact_lock(hashtext(v_phone));   -- 같은 번호 동시 가입 직렬화
  select * into v_acc from private.accounts where phone = v_phone;

  if not found then
    if v_nick is null then return json_build_object('ok', false, 'code', 'NEED_PROFILE'); end if;
    if char_length(v_nick) > 12 then return json_build_object('ok', false, 'code', 'BAD_NICKNAME'); end if;
    if not coalesce(p_consent, false) then return json_build_object('ok', false, 'code', 'CONSENT_REQUIRED'); end if;
    insert into private.accounts(phone, nickname, consented_at)
    values (v_phone, v_nick, now())
    on conflict (phone) do nothing
    returning * into v_acc;
    if v_acc.id is null then select * into v_acc from private.accounts where phone = v_phone; end if;
    v_new := true;
  end if;

  insert into private.account_sessions(auth_uid, account_id) values (v_uid, v_acc.id)
  on conflict (auth_uid) do update set account_id = excluded.account_id, linked_at = now();
  update private.accounts set last_seen_at = now() where id = v_acc.id;

  return json_build_object('ok', true, 'code', case when v_new then 'CREATED' else 'SIGNED_IN' end,
    'account', json_build_object('id', v_acc.id, 'nickname', v_acc.nickname, 'phone_masked', private.mask_phone(v_acc.phone)));
end $$;

-- 내 계정 (본인만, 번호는 가려서)
create or replace function public.my_account()
returns json language plpgsql security definer set search_path = '' as $$
declare v_acc private.accounts;
begin
  v_acc := private.me_or_null();
  if v_acc.id is null then return null; end if;
  update private.accounts set last_seen_at = now() where id = v_acc.id;
  return json_build_object('id', v_acc.id, 'nickname', v_acc.nickname,
    'phone_masked', private.mask_phone(v_acc.phone), 'created_at', v_acc.created_at,
    'score', (select row_to_json(x) from private.score_of(v_acc.id::text) x),
    'approval_threshold', 75);
end $$;

-- 이 기기에서 로그아웃 (계정은 유지)
create or replace function public.sign_out_device()
returns json language sql security definer set search_path = '' as $$
  delete from private.account_sessions where auth_uid = auth.uid();
  select json_build_object('ok', true, 'code', 'SIGNED_OUT');
$$;

-- 회원 탈퇴: 미정산·참여 중이면 불가. 번호와 세션은 즉시 삭제, 팟 기록은 익명으로 남김
create or replace function public.delete_account()
returns json language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.current_account(); v_debt json; v_pod uuid; v_label text := '탈퇴한 멤버';
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  perform pg_advisory_xact_lock(hashtext(v_me::text));
  v_debt := private.unpaid(v_me::text);
  if v_debt is not null then return json_build_object('ok', false, 'code', 'DEBT', 'debt', v_debt); end if;
  select p.id into v_pod from public.members m join public.pods p on p.id = m.pod_id
   where m.user_id = v_me::text and p.status = 'open' and p.fare is null
     and p.depart_at > now() - interval '1 day'
   limit 1;
  if v_pod is not null then return json_build_object('ok', false, 'code', 'ACTIVE_POD', 'pod', v_pod); end if;

  update private.accounts set phone = null, nickname = v_label, deleted_at = now() where id = v_me;
  delete from private.account_sessions where account_id = v_me;
  update public.members  set nickname  = v_label where user_id = v_me::text;
  update public.messages set nickname  = v_label where user_id = v_me::text;
  update public.pods     set host_name = v_label where host_id = v_me::text;
  update public.join_requests set status = 'cancelled', nickname = v_label, decided_at = now()
   where user_id = v_me::text and status = 'pending';
  return json_build_object('ok', true, 'code', 'DELETED');
end $$;

-- 공개 프로필 요약 (누구나 조회): 표정과 완료 횟수만. 점수 숫자·노쇼·날짜·경로·번호는 돌려주지 않음
drop function if exists public.trust_summary(text[]);
create or replace function public.trust_summary(p_ids text[])
returns table(user_id text, completed int, face text)
language sql stable security definer set search_path = public as $$
  select u.id, sc.completed, sc.face
  from unnest(p_ids[1:30]) as u(id)
  cross join lateral private.score_of(u.id) sc
$$;

-- 내 탑승 기록 원본 (본인만)
create or replace function public.my_records()
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(r order by r.depart_at desc), '[]'::json) from (
    select p.id as pod, p.depart_at, p.origin, p.dest, p.fare,
           (p.host_id = m.user_id) as is_host, m.boarded, m.paid,
           case when p.fare is null then null
                else (ceil(p.fare::numeric / greatest((select count(*) from members b where b.pod_id = p.id and b.boarded), 1) / 10) * 10)::int end as share
    from members m join pods p on p.id = m.pod_id
    where m.user_id = private.current_account()::text and p.status = 'open' and p.fare is not null
    limit 100
  ) r
$$;

-- =============================================================
-- 6. 팟 함수 (공개 API) — 사용자 ID 인자 없음. 서버가 로그인 세션으로 직접 판단
-- =============================================================
create or replace function public.create_pod(
  p_origin text, p_dest text, p_at timestamptz,
  p_capacity int, p_max_luggage int, p_luggage int, p_note text)
returns json language plpgsql security definer set search_path = public as $$
declare v_me private.accounts; v_id uuid; v_conflict uuid; v_debt json;
begin
  v_me := private.me_or_null();
  if v_me.id is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  perform pg_advisory_xact_lock(hashtext(v_me.id::text));
  v_debt := private.unpaid(v_me.id::text);
  if v_debt is not null then return json_build_object('ok', false, 'code', 'DEBT', 'debt', v_debt); end if;
  v_conflict := private.conflicting_pod(v_me.id::text, p_at, null);
  if v_conflict is not null then return json_build_object('ok', false, 'code', 'DUPLICATE', 'conflict', v_conflict); end if;
  if p_luggage > p_max_luggage then return json_build_object('ok', false, 'code', 'LUGGAGE'); end if;
  -- 장소는 목록 밖 직접 입력('기타')도 허용: 1~30자, 출발≠도착
  p_origin := btrim(coalesce(p_origin, '')); p_dest := btrim(coalesce(p_dest, ''));
  if char_length(p_origin) not between 1 and 30 or char_length(p_dest) not between 1 and 30 then
    return json_build_object('ok', false, 'code', 'BAD_PLACE');
  end if;
  if p_origin = p_dest then return json_build_object('ok', false, 'code', 'SAME_PLACE'); end if;
  insert into pods(host_id, host_name, origin, dest, depart_at, capacity, max_luggage, note)
  values (v_me.id::text, v_me.nickname, p_origin, p_dest, p_at, p_capacity, p_max_luggage, coalesce(p_note, ''))
  returning id into v_id;
  insert into members(pod_id, user_id, nickname, luggage) values (v_id, v_me.id::text, v_me.nickname, p_luggage);
  return json_build_object('ok', true, 'code', 'CREATED', 'id', v_id);
end $$;

-- 합류: 행 잠금으로 동시 합류 시에도 정원 초과(중복 확정) 0건
create or replace function public.join_pod(p_pod uuid, p_luggage int)
returns json language plpgsql security definer set search_path = public as $$
declare v_me private.accounts; v_pod pods; v_count int; v_lug int; v_conflict uuid; v_debt json;
begin
  v_me := private.me_or_null();
  if v_me.id is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  perform pg_advisory_xact_lock(hashtext(v_me.id::text));
  v_debt := private.unpaid(v_me.id::text);
  if v_debt is not null then return json_build_object('ok', false, 'code', 'DEBT', 'debt', v_debt); end if;
  select * into v_pod from pods where id = p_pod for update;
  if not found or v_pod.status <> 'open' then return json_build_object('ok', false, 'code', 'CLOSED'); end if;
  if v_pod.fare is not null then return json_build_object('ok', false, 'code', 'DEPARTED'); end if;
  if exists (select 1 from members where pod_id = p_pod and user_id = v_me.id::text) then
    return json_build_object('ok', true, 'code', 'ALREADY');
  end if;
  v_conflict := private.conflicting_pod(v_me.id::text, v_pod.depart_at, p_pod);
  if v_conflict is not null then return json_build_object('ok', false, 'code', 'DUPLICATE', 'conflict', v_conflict); end if;
  select count(*), coalesce(sum(luggage), 0) into v_count, v_lug from members where pod_id = p_pod;
  if v_count >= v_pod.capacity then return json_build_object('ok', false, 'code', 'FULL'); end if;
  if v_lug + p_luggage > v_pod.max_luggage then return json_build_object('ok', false, 'code', 'LUGGAGE'); end if;

  -- 점수가 기준 미만이면 바로 확정하지 않고 모집자에게 탑승 요청
  if (select needs_approval from private.score_of(v_me.id::text)) then
    if exists (select 1 from join_requests where pod_id = p_pod and user_id = v_me.id::text and status = 'pending') then
      return json_build_object('ok', true, 'code', 'ALREADY_REQUESTED');
    end if;
    -- 비슷한 시간(±60분)에 대기 중인 다른 요청이 있으면 막는다 (여러 곳에 걸어두기 방지)
    if exists (select 1 from join_requests r join pods p on p.id = r.pod_id
               where r.user_id = v_me.id::text and r.status = 'pending' and r.pod_id <> p_pod
                 and abs(extract(epoch from (p.depart_at - v_pod.depart_at))) < 3600) then
      return json_build_object('ok', false, 'code', 'DUPLICATE_REQUEST');
    end if;
    insert into join_requests(pod_id, user_id, nickname, luggage, status, created_at, decided_at)
    values (p_pod, v_me.id::text, v_me.nickname, p_luggage, 'pending', now(), null)
    on conflict (pod_id, user_id) do update
      set status = 'pending', luggage = excluded.luggage, nickname = excluded.nickname, created_at = now(), decided_at = null
      where join_requests.status <> 'declined';
    if not found then return json_build_object('ok', false, 'code', 'DECLINED'); end if;
    return json_build_object('ok', true, 'code', 'REQUESTED');
  end if;

  insert into members(pod_id, user_id, nickname, luggage) values (p_pod, v_me.id::text, v_me.nickname, p_luggage);
  return json_build_object('ok', true, 'code', 'JOINED', 'count', v_count + 1);
end $$;

-- 내 탑승 요청 취소
create or replace function public.cancel_request(p_pod uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account();
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  update join_requests set status = 'cancelled', decided_at = now()
   where pod_id = p_pod and user_id = v_me::text and status = 'pending';
  if not found then return json_build_object('ok', false, 'code', 'NO_REQUEST'); end if;
  return json_build_object('ok', true, 'code', 'CANCELLED');
end $$;

-- 모집자가 탑승 요청 수락/거절. 수락할 때 정원·캐리어·미정산·시간 중복을 다시 확인
create or replace function public.respond_request(p_pod uuid, p_user text, p_accept boolean)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account(); v_pod pods; v_req join_requests; v_count int; v_lug int;
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  select * into v_pod from pods where id = p_pod for update;
  if not found or v_pod.host_id <> v_me::text then return json_build_object('ok', false, 'code', 'NOT_HOST'); end if;
  perform pg_advisory_xact_lock(hashtext(p_user));
  select * into v_req from join_requests where pod_id = p_pod and user_id = p_user and status = 'pending' for update;
  if not found then return json_build_object('ok', false, 'code', 'NO_REQUEST'); end if;
  if not p_accept then
    update join_requests set status = 'declined', decided_at = now() where pod_id = p_pod and user_id = p_user;
    return json_build_object('ok', true, 'code', 'DECLINED');
  end if;
  if v_pod.status <> 'open' or v_pod.fare is not null then return json_build_object('ok', false, 'code', 'CLOSED'); end if;
  if private.unpaid(p_user) is not null then return json_build_object('ok', false, 'code', 'REQUESTER_DEBT'); end if;
  if private.conflicting_pod(p_user, v_pod.depart_at, p_pod) is not null then
    update join_requests set status = 'expired', decided_at = now() where pod_id = p_pod and user_id = p_user;
    return json_build_object('ok', false, 'code', 'REQUESTER_BUSY');
  end if;
  select count(*), coalesce(sum(luggage), 0) into v_count, v_lug from members where pod_id = p_pod;
  if v_count >= v_pod.capacity then return json_build_object('ok', false, 'code', 'FULL'); end if;
  if v_lug + v_req.luggage > v_pod.max_luggage then return json_build_object('ok', false, 'code', 'LUGGAGE'); end if;
  insert into members(pod_id, user_id, nickname, luggage) values (p_pod, p_user, v_req.nickname, v_req.luggage)
  on conflict do nothing;
  update join_requests set status = 'accepted', decided_at = now() where pod_id = p_pod and user_id = p_user;
  return json_build_object('ok', true, 'code', 'ACCEPTED');
end $$;

-- 나가기 (Host가 나가면 팟 취소)
create or replace function public.leave_pod(p_pod uuid)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account(); v_pod pods;
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  select * into v_pod from pods where id = p_pod for update;
  if not found then return json_build_object('ok', false, 'code', 'CLOSED'); end if;
  if v_pod.fare is not null then return json_build_object('ok', false, 'code', 'DEPARTED'); end if;
  if v_pod.host_id = v_me::text then
    update pods set status = 'cancelled' where id = p_pod;
    update join_requests set status = 'expired', decided_at = now() where pod_id = p_pod and status = 'pending';
  else
    delete from members where pod_id = p_pod and user_id = v_me::text;
    if not found then return json_build_object('ok', false, 'code', 'NOT_MEMBER'); end if;
  end if;
  return json_build_object('ok', true, 'code', 'LEFT');
end $$;

-- 정산: Host가 총 요금 + 실제 탑승하지 않은 사람(노쇼) 입력
create or replace function public.set_fare(p_pod uuid, p_fare int, p_noshow text[] default '{}')
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account();
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  if p_fare is null or p_fare < 1000 or p_fare > 200000 then return json_build_object('ok', false, 'code', 'BAD_FARE'); end if;
  -- 탑승 확인(노쇼 선택)은 택시가 올 때쯤부터: 출발 예정 10분 전 이후에만
  if exists (select 1 from pods where id = p_pod and depart_at > now() + interval '10 minutes') then
    return json_build_object('ok', false, 'code', 'TOO_EARLY');
  end if;
  update pods set fare = p_fare, fare_set_at = now()
   where id = p_pod and host_id = v_me::text and status = 'open' and fare is null;
  if not found then return json_build_object('ok', false, 'code', 'NOT_HOST'); end if;
  update join_requests set status = 'expired', decided_at = now() where pod_id = p_pod and status = 'pending';
  update members set paid = true where pod_id = p_pod and user_id = v_me::text;      -- Host는 이미 결제함
  update members set boarded = false, paid = true                                    -- 노쇼는 정산에서 제외
   where pod_id = p_pod and user_id = any(coalesce(p_noshow, '{}')) and user_id <> v_me::text;
  return json_build_object('ok', true, 'code', 'FARE_SET');
end $$;

-- 송금 표시 (본인 것만)
create or replace function public.mark_paid(p_pod uuid, p_paid boolean)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account();
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  update members m set paid = p_paid
   from pods p
   where m.pod_id = p_pod and m.user_id = v_me::text and p.id = m.pod_id and p.fare is not null and m.boarded;
  if not found then return json_build_object('ok', false, 'code', 'NOT_MEMBER'); end if;
  return json_build_object('ok', true, 'code', 'PAID');
end $$;

-- 채팅 (멤버만)
create or replace function public.send_message(p_pod uuid, p_body text)
returns json language plpgsql security definer set search_path = public as $$
declare v_me uuid := private.current_account(); v_name text;
begin
  if v_me is null then return json_build_object('ok', false, 'code', 'AUTH_REQUIRED'); end if;
  select nickname into v_name from members where pod_id = p_pod and user_id = v_me::text;
  if v_name is null then return json_build_object('ok', false, 'code', 'NOT_MEMBER'); end if;
  insert into messages(pod_id, user_id, nickname, body) values (p_pod, v_me::text, v_name, left(btrim(p_body), 500));
  return json_build_object('ok', true, 'code', 'SENT');
end $$;

-- =============================================================
-- 7. 권한: 읽기는 누구나, 쓰기 함수는 로그인한 사람만. 내부 함수는 외부 호출 불가
-- =============================================================
revoke execute on all functions in schema private from public;
revoke execute on function
  public.sign_in_with_phone(text, text, text, boolean), public.my_account(), public.sign_out_device(),
  public.delete_account(), public.my_records(), public.create_pod(text, text, timestamptz, int, int, int, text),
  public.join_pod(uuid, int), public.leave_pod(uuid), public.set_fare(uuid, int, text[]),
  public.mark_paid(uuid, boolean), public.send_message(uuid, text), public.trust_summary(text[]),
  public.cancel_request(uuid), public.respond_request(uuid, text, boolean), public.my_account_id()
  from public;
do $$ begin
  execute 'revoke execute on all functions in schema private from anon, authenticated';
  execute 'grant usage on schema public to anon, authenticated';
  execute 'grant select on pods, members, messages, join_requests to anon, authenticated';
  execute 'revoke insert, update, delete, truncate on pods, members, messages, join_requests from anon, authenticated';
  execute 'grant execute on function public.trust_summary(text[]), public.my_account_id() to anon, authenticated';
  execute 'revoke execute on function public.cancel_request(uuid), public.respond_request(uuid, text, boolean) from anon';
  execute 'grant execute on function public.cancel_request(uuid), public.respond_request(uuid, text, boolean) to authenticated';
  execute 'revoke execute on function
    public.sign_in_with_phone(text, text, text, boolean), public.my_account(), public.sign_out_device(),
    public.delete_account(), public.my_records(), public.create_pod(text, text, timestamptz, int, int, int, text),
    public.join_pod(uuid, int), public.leave_pod(uuid), public.set_fare(uuid, int, text[]),
    public.mark_paid(uuid, boolean), public.send_message(uuid, text) from anon';
  execute 'grant execute on function
    public.sign_in_with_phone(text, text, text, boolean), public.my_account(), public.sign_out_device(),
    public.delete_account(), public.my_records(), public.create_pod(text, text, timestamptz, int, int, int, text),
    public.join_pod(uuid, int), public.leave_pod(uuid), public.set_fare(uuid, int, text[]),
    public.mark_paid(uuid, boolean), public.send_message(uuid, text) to authenticated';
exception when undefined_object then null; end $$;

-- ---------- 실시간 반영 (private 스키마는 절대 추가하지 않음) ----------
do $$ begin
  begin alter publication supabase_realtime add table pods;     exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table members;  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table messages; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table join_requests; exception when duplicate_object then null; end;
end $$;

-- =============================================================
-- 8. 데모 팟 (전화번호 없는 데모 계정. 기록은 만들지 않음 → 모두 🥚 새내기)
-- =============================================================
delete from pods where host_id in (select id::text from private.accounts where is_demo);
delete from members where user_id in (select id::text from private.accounts where is_demo);
delete from private.accounts where is_demo;

with s(n, name, origin, dest, mins, cap, lug, note, extra) as (values
  (1, '새내기',   '한동대 택시정류장', '포항역',              90, 4, 2, 'KTX 타요', 1),
  (2, '복학생',   '한동대 택시정류장', '포항시외버스터미널', 150, 4, 2, '',         2),
  (3, '도서관러', '포항역',            '한동대',             200, 4, 3, '도착 기차 늦으면 채팅 주세요', 0),
  (4, '야식러',   '그할마(GS)',        '유야',                40, 4, 1, '중간하차 가능', 3),
  (5, '느헴주민', '한동대 택시정류장', '양덕(다이소)',       300, 3, 1, '', 0)
), people as materialized (
  select n, k, nick, gen_random_uuid() as id from (
    select s.n, 0 as k, s.name as nick from s
    union all
    select s.n, g, '동승자' || g from s, generate_series(1, s.extra) g
  ) x
), accs as (
  insert into private.accounts(id, nickname, is_demo)
  select id, nick, true from people
  returning id
), ins as (
  insert into pods(host_id, host_name, origin, dest, depart_at, capacity, max_luggage, note)
  select h.id::text, s.name, s.origin, s.dest, now() + make_interval(mins => s.mins), s.cap, s.lug, s.note
  from s join people h on h.n = s.n and h.k = 0
  returning id, host_id
)
insert into members(pod_id, user_id, nickname, luggage)
select ins.id, m.id::text, m.nick, 0
from ins
join people h on h.id::text = ins.host_id
join people m on m.n = h.n
where exists (select 1 from accs);
