# 로컬 PostgreSQL(포트 55434, 소켓 /var/tmp/pg4)에 supabase_stub.sql → schema.sql 을 적용한 뒤 실행
D=/var/tmp/pg4
A=aaaaaaaa-0000-0000-0000-000000000001; B=bbbbbbbb-0000-0000-0000-000000000002; C=cccccccc-0000-0000-0000-000000000003
psql -h $D -p 55434 -U postgres -qtA -c "insert into auth.users values ('$A'),('$B'),('$C') on conflict do nothing"
as() { local uid=$1; shift; psql -h $D -p 55434 -U postgres -qtA -c "set role authenticated" -c "select set_config('request.jwt.claims', '{\"sub\":\"$uid\",\"role\":\"authenticated\"}', false)" -c "$*" 2>&1 | sed '1{/^{"sub"/d}'; }
anon() { psql -h $D -p 55434 -U postgres -qtA -c "set role anon" -c "$*" 2>&1; }
anon() { psql -h $D -p 55434 -U postgres -qtA -c "set role anon" -c "$*" 2>&1; }
AID=$(as $A "select (my_account())->>'id'"); BID=$(as $B "select (my_account())->>'id'")
echo "A=$AID B=$BID"
echo "== 8. 탑승 → 정산 흐름"
POD=$(as $A "select (create_pod('한동대 택시정류장','포항역',now()+interval '5 minutes',4,2,0,''))->>'id'"); echo pod=$POD
as $B "select join_pod('$POD',1)"
as $B "select send_message('$POD','택정 앞에서 만나요')"
echo "-- B가 A 대신 요금 입력 시도"; as $B "select set_fare('$POD',13800)"
echo "-- A 탈퇴 시도(참여 중)"; as $A "select delete_account()"
as $A "select set_fare('$POD',13800)"
echo "-- 미정산 B: 새 팟 만들기 / 탈퇴"; as $B "select create_pod('포항역','한동대',now()+interval '1 day',4,2,0,'')"; as $B "select delete_account()"
echo "== 9. B 계정으로 읽을 수 있는 모든 응답에서 A 번호(1111-2222) 검색"
OUT=$( as $B "select json_agg(t) from pods t"; as $B "select json_agg(t) from members t"; as $B "select json_agg(t) from messages t";
  as $B "select json_agg(t) from trust_summary(array['$AID','$BID']) t"; as $B "select my_account()"; as $B "select my_records()";
  anon "select json_agg(t) from members t"; anon "select json_agg(t) from trust_summary(array['$AID','$BID']) t" )
echo "$OUT" | grep -c . | sed 's/^/응답 줄 수: /'
echo "$OUT" | grep -E "1111|2222|\+8210|01011" && echo "!! A 번호 노출" || echo "OK: A 번호 없음"
echo "$OUT" | grep -oE "010-\*\*\*\*-[0-9]{4}" | sort -u | sed 's/^/가려진 번호(본인 것만이어야 함): /'
echo "-- B 신뢰 요약 (정산 전)"; as $B "select row_to_json(t) from trust_summary(array['$AID','$BID']) t"
as $B "select mark_paid('$POD', true)"
echo "-- 송금 후 B 새 팟"; as $B "select (create_pod('포항역','한동대',now()+interval '1 day',4,2,0,''))->>'code'"
as $B "select row_to_json(t) from trust_summary(array['$AID','$BID']) t"
echo "== 10. A 탈퇴 → 번호 즉시 삭제, 같은 번호는 새 가입으로"
as $A "select delete_account()"
psql -h $D -p 55434 -U postgres -qtA -c "select id, phone, nickname, deleted_at is not null from private.accounts where id='$AID'"
as $C "select my_account()"
as $C "select sign_in_with_phone('010-1111-2222','1234')"
anon "select distinct host_name from pods where host_id='$AID'"
echo "== 11. 동시 합류 10명 (정원 4)"
POD2=$(as $B "select (create_pod('한동대 택시정류장','양덕(다이소)',now()+interval '5 hours',4,2,0,''))->>'id'")
for i in $(seq 10 19); do U=dddddddd-0000-0000-0000-0000000000$i; psql -h $D -p 55434 -U postgres -qtA -c "insert into auth.users values ('$U') on conflict do nothing"; as $U "select (sign_in_with_phone('0105555$(printf %04d $i)','1234','u$i',true))->>'code'" >/dev/null; done
for i in $(seq 10 19); do U=dddddddd-0000-0000-0000-0000000000$i; ( as $U "select (join_pod('$POD2',0))->>'code'" > /tmp/j$i ) & done; wait
cat /tmp/j1* | sort | uniq -c
psql -h $D -p 55434 -U postgres -qtA -c "select '정원 4 팟 확정 인원 =', count(*) from members where pod_id='$POD2'"
