# 로컬 PostgreSQL(포트 55433, 소켓 /var/tmp/pg3)에 supabase_stub.sql → schema.sql 을 적용한 뒤 실행
D=/var/tmp/pg3
A=aaaaaaaa-0000-0000-0000-000000000001; B=bbbbbbbb-0000-0000-0000-000000000002; C=cccccccc-0000-0000-0000-000000000003
psql -h $D -p 55433 -U postgres -qtA -c "insert into auth.users values ('$A'),('$B'),('$C') on conflict do nothing"
as() { local uid=$1; shift; psql -h $D -p 55433 -U postgres -qtA -c "set role authenticated" -c "select set_config('request.jwt.claims', '{\"sub\":\"$uid\",\"role\":\"authenticated\"}', false)" -c "$*" 2>&1 | sed '1{/^{"sub"/d}'; }
anon() { psql -h $D -p 55433 -U postgres -qtA -c "set role anon" -c "$*" 2>&1; }
echo "== 1. 가입 흐름 (A 기기, 번호 010-1111-2222)"
as $A "select sign_in_with_phone('010-1111-2222','1234')"
as $A "select sign_in_with_phone('010-1111-2222','1234','칼빈',false)"
as $A "select sign_in_with_phone('010-1111-2222','12','칼빈',true)"
as $A "select sign_in_with_phone('010-1111-2222','1234','칼빈',true)"
echo "== 2. B 가입 (010-3333-4444)"
as $B "select sign_in_with_phone('01033334444','777777','민수',true)"
echo "== 3. 다른 기기 C에서 A 번호로 다시 '가입' → 새 계정이 아니라 A 계정으로 로그인"
as $C "select sign_in_with_phone('+82 10 1111 2222','0000','다른닉네임',true)"
psql -h $D -p 55433 -U postgres -qtA -c "select 'A번호 계정 수 =', count(*) from private.accounts where phone='+821011112222'"
echo "== 4. DB 직접 중복 삽입 (관리자 권한으로도 막혀야 함)"
psql -h $D -p 55433 -U postgres -qtA -c "insert into private.accounts(phone,nickname) values ('+821011112222','중복')" 2>&1 | head -1
echo "== 5. 다른 사용자(B)가 비공개 영역 직접 조회"
as $B "select * from private.accounts"
as $B "select * from private.account_sessions"
as $B "select private.normalize_phone('010-1111-2222')"
anon "select * from private.accounts"
echo "== 6. 예전 위장 가능 함수가 남아있는지"
as $B "select join_pod(gen_random_uuid(), 'someone', 'x', 0)"
as $B "select mark_paid(gen_random_uuid(), 'someone', true)"
echo "== 7. 로그인 안 한 상태(anon)로 쓰기"
anon "select join_pod(gen_random_uuid(), 0)"
anon "select create_pod('a','b',now(),4,2,0,'')"
