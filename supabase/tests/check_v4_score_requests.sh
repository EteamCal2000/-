# 로컬 PostgreSQL(포트 55434, 소켓 /var/tmp/pg4)에 supabase_stub.sql → schema.sql 을 적용한 뒤 실행
D=/var/tmp/pg4
SQL() { psql -h $D -p 55434 -U postgres -qtA -c "$*" 2>&1; }
as() { local uid=$1; shift; psql -h $D -p 55434 -U postgres -qtA -c "set role authenticated" -c "select set_config('request.jwt.claims', '{\"sub\":\"$uid\",\"role\":\"authenticated\"}', false)" -c "$*" 2>&1 | sed '1{/^{"sub"/d}'; }
anon() { psql -h $D -p 55434 -U postgres -qtA -c "set role anon" -c "$*" 2>&1; }
H=11111111-0000-0000-0000-000000000001; A=22222222-0000-0000-0000-000000000002; N=33333333-0000-0000-0000-000000000003; X=44444444-0000-0000-0000-000000000004
SQL "insert into auth.users values ('$H'),('$A'),('$N'),('$X') on conflict do nothing" >/dev/null
for pair in "$H 01070000001 모집자" "$A 01070000002 성실" "$N 01070000003 늦잠" "$X 01070000004 구경꾼"; do set -- $pair; as $1 "select (sign_in_with_phone('$2','1234','$3',true))->>'code'" >/dev/null; done
HID=$(as $H "select my_account_id()"); AID=$(as $A "select my_account_id()"); NID=$(as $N "select my_account_id()")

echo "== 1. 점수 공식 (가짜 기록으로 계산만 확인)"
SQL "create temp table t(c int, n int); insert into t values (0,0),(10,0),(10,1),(0,1),(2,1),(6,1),(4,3);
     select c||'완료/'||n||'노쇼 → '||round(100.0*(c+3)/(c+3+3*n))||'점' from t" 
echo "== 2. 탑승 → 노쇼 처리"
P1=$(as $H "select (create_pod('한동대','포항역',now()+interval '2 hours',4,2,0,''))->>'id'")
as $A "select (join_pod('$P1',0))->>'code'"; as $N "select (join_pod('$P1',0))->>'code'"
echo "-- 출발 2시간 전 탑승 확인 시도"; as $H "select (set_fare('$P1',12000,array['$NID']))->>'code'"
SQL "update pods set depart_at = now() + interval '5 minutes' where id='$P1'" >/dev/null
echo "-- 출발 5분 전 탑승 확인 (늦잠=노쇼)"; as $H "select (set_fare('$P1',12000,array['$NID']))->>'code'"
SQL "select nickname, boarded, paid from members where pod_id='$P1' order by nickname"
echo "-- 정산 금액: 12000원 / 실제 탑승 2명"; as $A "select (unpaid_check) from (select 1 as unpaid_check) x" >/dev/null
as $A "select json_agg(json_build_object('share', share, 'boarded', boarded)) from json_to_recordset(my_records()) as r(share int, boarded boolean)"
echo "== 3. 공개 요약은 표정 + 완료 횟수만 (구경꾼 X가 조회)"
as $X "select json_agg(t) from trust_summary(array['$HID','$AID','$NID']) t"
anon "select json_agg(t) from trust_summary(array['$NID']) t"
echo "== 4. 본인 점수 (늦잠 N)"; as $N "select (my_account())->'score'"
echo "== 5. 점수 75 미만 → 탑승 요청"
P2=$(as $H "select (create_pod('한동대','양덕',now()+interval '3 hours',4,2,0,''))->>'id'")
as $N "select (join_pod('$P2',1))->>'code'"
as $N "select (join_pod('$P2',1))->>'code'"
P3=$(as $X "select (create_pod('한동대','오흡',now()+interval '3 hours 10 minutes',4,2,0,''))->>'id'")
echo "-- 비슷한 시간 다른 팟에 또 요청"; as $N "select (join_pod('$P3',0))->>'code'"
echo "-- 요청 목록이 보이는 사람: 모집자 H / 요청자 N / 무관한 X / 비로그인"
as $H "select count(*) from join_requests where pod_id='$P2'"; as $N "select count(*) from join_requests"; as $X "select count(*) from join_requests"; anon "select count(*) from join_requests"
echo "-- 남이 수락 시도 (X)"; as $X "select (respond_request('$P2','$NID',true))->>'code'"
echo "-- 모집자 수락"; as $H "select (respond_request('$P2','$NID',true))->>'code'"
SQL "select count(*) from members where pod_id='$P2' and user_id='$NID'"
echo "== 6. 거절 후 같은 팟 재요청"
P4=$(as $H "select (create_pod('포항역','한동대',now()+interval '8 hours',4,2,0,''))->>'id'")
as $N "select (join_pod('$P4',0))->>'code'"; as $H "select (respond_request('$P4','$NID',false))->>'code'"; as $N "select (join_pod('$P4',0))->>'code'"
echo "== 7. 요청 취소"
P5=$(as $H "select (create_pod('포항역','유야',now()+interval '20 hours',4,2,0,''))->>'id'")
as $N "select (join_pod('$P5',0))->>'code'"; as $N "select (cancel_request('$P5'))->>'code'"
echo "== 8. 성실(A)은 새내기라 바로 확정"; as $A "select (join_pod('$P5',0))->>'code'"
echo "== 9. 장소 직접 입력 검증"
as $X "select (create_pod('  ','포항역',now()+interval '30 hours',4,2,0,''))->>'code'"
as $X "select (create_pod('기숙사 정문','기숙사 정문',now()+interval '30 hours',4,2,0,''))->>'code'"
as $X "select (create_pod('로뎀관 앞','포항역',now()+interval '30 hours',4,2,0,''))->>'code'"
echo "== 10. 비로그인 요청 함수 호출"; anon "select respond_request(gen_random_uuid(),'x',true)"
