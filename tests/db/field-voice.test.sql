-- 現場の音声報告（field_voice）のDB関数のテスト（手元の使い捨てDB・架空データのみ）。bash tests/db/run.sh tests/db/field-voice.test.sql
-- スタッフキーの照合は本番と同じ定義（stub-schema.sql）。以前は「常に正しい」と返す代わりの関数で試していたため、
-- 照合が auth_attempts に書き込むこと（＝読取り専用では呼べないこと）を見逃していた（2026-12-23）
create temp table _t (n serial, name text, ok boolean, got text);
create or replace function pg_temp.chk(p_name text, p_ok boolean, p_got text default null) returns void language sql as $$ insert into _t (name, ok, got) values (p_name, coalesce(p_ok, false), p_got) $$;
create or replace function pg_temp.err(p_role text, p_sql text) returns text language plpgsql as $$ begin execute 'set local role '||p_role; execute p_sql; reset role; return null; exception when others then reset role; return sqlerrm; end $$;
create or replace function pg_temp.ing(p jsonb) returns text language sql as $$ select format('select public.ingest_field_voice(%L)', p) $$;
do $t$
declare p jsonb := '{"event_id":"evt_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","revision":1,"date":"2025-01-02","purpose":"survey","individual_id":null,"observation_count":2,"state":"recorded"}';
  r jsonb; k text := 'TEST-staff-key'; b text := 'evt_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
begin
  set local role service_role; r := public.ingest_field_voice(p); reset role;
  perform pg_temp.chk('受信: 新しい報告が入る', r->>'status'='applied', r::text);
  set local role service_role; r := public.ingest_field_voice(p); reset role;
  perform pg_temp.chk('受信: 同じものをもう一度送っても増えない', r->>'status'='duplicate' and (select count(*) from field_voice.events)=1, r::text);
  perform pg_temp.chk('受信: 同じ版で中身が違えば断る', pg_temp.err('service_role',pg_temp.ing(p||'{"observation_count":3}')) ~ 'conflict');
  perform pg_temp.chk('受信: 版が飛んだら断る', pg_temp.err('service_role',pg_temp.ing(p||'{"revision":3}')) ~ 'conflict');
  perform pg_temp.chk('受信: 決めた7項目以外（場所など）が付いていたら断る', pg_temp.err('service_role',pg_temp.ing(p||'{"place":"架空"}')) ~ 'invalid');
  perform pg_temp.chk('受信: 無い日付は断る', pg_temp.err('service_role',pg_temp.ing(p||jsonb_build_object('event_id',b,'date','2025-02-30'))) is not null);
  set local role service_role; perform public.ingest_field_voice(p||'{"revision":2,"state":"corrected"}');
  perform public.ingest_field_voice(p||jsonb_build_object('event_id',b,'state','held','individual_id','TGC-08-キ078')); reset role;
  perform pg_temp.chk('受信: 古い版をあとから送っても戻らない', pg_temp.err('service_role',pg_temp.ing(p)) ~ 'conflict');
  perform pg_temp.chk('公開キーでは表を読めない', pg_temp.err('anon','select 1 from field_voice.events') ~ 'permission denied');
  perform pg_temp.chk('公開キーでは報告を送り込めない', pg_temp.err('anon',pg_temp.ing(p)) ~ 'permission denied');
  perform pg_temp.chk('ログイン済みの権限でも、表を読めない・送り込めない', pg_temp.err('authenticated','select 1 from field_voice.events') ~ 'permission denied' and pg_temp.err('authenticated',pg_temp.ing(p)) ~ 'permission denied');
  perform pg_temp.chk('キーが違う・空なら一覧を読めない', pg_temp.err('anon','select public.staff_field_voice_list(''x'')') ~ 'authorization' and pg_temp.err('anon','select public.staff_field_voice_list(null)') ~ 'authorization');
  set local role anon; r := public.staff_field_voice_list(k,100); reset role;
  perform pg_temp.chk('一覧: 報告ごとに最新の版だけ・7項目だけ', jsonb_array_length(r)=2 and r @> jsonb_build_array(p||'{"revision":2,"state":"corrected"}') and not exists (select 1 from jsonb_array_elements(r) x where (select count(*) from jsonb_object_keys(x))<>7), r::text);
  perform pg_temp.chk('一覧を開いても、受け取った記録は変わらない', (select count(*) from field_voice.events)=3);
  -- API（PostgREST）は stable / immutable の関数を読取り専用で呼ぶ。照合が書き込むので volatile でないと必ず失敗する
  perform pg_temp.chk('一覧の関数は volatile（読取り専用で呼ばれると照合が失敗する）', (select bool_and(provolatile='v') and count(*)=2 from pg_proc where proname in ('staff_field_voice_list','staff_summaries')));
  perform pg_temp.chk('スタッフキーを照合する関数は、ほかも全部 volatile', not exists (select 1 from pg_proc where prosrc like '%staff_key_ok(%' and provolatile<>'v'), (select string_agg(proname,',') from pg_proc where prosrc like '%staff_key_ok(%' and provolatile<>'v'));
end $t$;
select case when ok then 'PASS' else 'FAIL' end || ' : ' || name || case when ok then '' else coalesce('  [' || got || ']','') end from _t order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from _t;
