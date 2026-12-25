-- 税理士さん用の給与明細リンク（accountant_payslips）のテスト（手元の使い捨てDB・架空データのみ）
--   bash tests/db/run.sh tests/db/accountant-payslips.test.sql
create temp table _t (n serial, name text, ok boolean, got text);
create or replace function pg_temp.chk(p_name text, p_ok boolean, p_got text default null) returns void language sql as $$ insert into _t (name, ok, got) values (p_name, coalesce(p_ok, false), p_got) $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return null; exception when others then return sqlerrm; end $$;
-- 本番と同じ列名の表（使う列だけ）
create table public.payroll_lines (id uuid primary key default gen_random_uuid(), month text, staff_id uuid, staff_name text, hourly_wage numeric, work_days int, work_hours numeric, health_insurance int, memo text, source text, created_at timestamptz default now(), updated_at timestamptz default now());
create table public.payroll_bonus_lines (id uuid primary key default gen_random_uuid(), month text, title text, staff_id uuid, staff_name text, amount int, memo text, created_at timestamptz default now());
create table public.payroll_trips (id uuid primary key default gen_random_uuid(), month text, staff_id uuid, staff_name text, destination text, round_km numeric, trip_count int, yen_per_km int, memo text);
create table public.attendance (id uuid primary key default gen_random_uuid(), staff_id uuid, staff_name text, work_date date, clock_in text, clock_out text, break_minutes int, note text, health_in text, extra_km numeric, extra_km_note text);
\i migrations/20261226_accountant_payslips.sql
\i migrations/20261226_accountant_payslips.sql
do $t$
declare k text := 'TEST-staff-key'; r jsonb; tk text; tk2 text; s1 uuid := gen_random_uuid();
  jt date := (now() at time zone 'Asia/Tokyo')::date;
  m_new text := to_char(jt, 'YYYY-MM');                                  -- 今月分（支払日は来月10日）＝まだ出ない
  m_old text := to_char(jt - interval '3 months', 'YYYY-MM'); m_older text := to_char(jt - interval '4 months', 'YYYY-MM');
begin
  insert into payroll_lines (month, staff_id, staff_name, hourly_wage, work_days, work_hours, memo, source) values
    (m_older, s1, '架空花子', 1000, 2, 10, '社内メモ', 'Excelから転記'), (m_old, s1, '架空花子', 1000, 3, 20, '社内メモ2', null), (m_old, null, '架空太郎', 1100, 1, 5, null, null), (m_new, s1, '架空花子', 1000, 1, 1, '作りかけ', null);
  insert into payroll_bonus_lines (month, title, staff_name, amount, memo) values (m_older, '賞与', '架空花子', 5000, '内緒');
  insert into payroll_trips (month, staff_name, destination, round_km, trip_count, yen_per_km, memo) values (m_old, '架空花子', '架空処理場', 100, 1, 20, '移動のメモ');
  insert into attendance (staff_id, staff_name, work_date, clock_in, clock_out, break_minutes, note, health_in, extra_km) values
    (s1, '架空花子', (m_old||'-05')::date, '08:00', '17:00', 60, '勤怠メモ', '腹痛', 3), (s1, '旧姓花子', (m_old||'-06')::date, '08:00', '12:00', 0, null, null, null),
    (s1, '架空花子', (m_older||'-05')::date, '08:00', '17:00', 60, null, null, null), (null, '無関係', (m_old||'-05')::date, '08:00', '17:00', 60, null, null, null);

  perform pg_temp.chk('支払日の前日は出ない・当日から出る', not payroll_month_issued('2026-11','2026-12-09') and payroll_month_issued('2026-11','2026-12-10'));
  perform pg_temp.chk('12月分は翌年1月10日から・月の形が違うものは出ない', not payroll_month_issued('2026-12','2027-01-09') and payroll_month_issued('2026-12','2027-01-10') and not payroll_month_issued('2026-13','2030-01-01') and not payroll_month_issued('x','2030-01-01'));
  perform pg_temp.chk('キーが違えばリンクを作れない', pg_temp.err('select admin_accountant_payslip_link(''x'',''issue'')') ~ 'スタッフキー');
  perform pg_temp.chk('知らない操作は断る', pg_temp.err(format('select admin_accountant_payslip_link(%L,%L)', k, 'zzz')) ~ '操作');
  perform pg_temp.chk('はじめは発行なし', not (admin_accountant_payslip_link(k)->>'active')::boolean);
  r := admin_accountant_payslip_link(k, 'issue'); tk := r->>'token';
  perform pg_temp.chk('作ると合言葉が1回だけ返る（48文字）・表には平文が無い', length(tk) = 48 and not exists (select 1 from accountant_payslip_links where token_hash = tk) and not (r->>'replaced')::boolean, r::text);
  perform pg_temp.chk('違う合言葉・空・null は何も返さない', (accountant_payslips('zzz')->>'ok') = 'false' and (accountant_payslips('')->>'ok') = 'false' and (accountant_payslips(null)->>'ok') = 'false' and accountant_payslips('zzz')->'months' is null);
  r := accountant_payslips(tk);
  perform pg_temp.chk('既定は最新の発行済み1か月・今月分は選べない', r->'months' = jsonb_build_array(m_older, m_old) and jsonb_array_length(r->'data') = 1 and r->'data'->0->>'month' = m_old, r->>'months');
  perform pg_temp.chk('明細は2人分・移動費も付く', jsonb_array_length(r->'data'->0->'lines') = 2 and jsonb_array_length(r->'data'->0->'trips') = 1);
  perform pg_temp.chk('打刻は明細のある人の分だけ（名前が変わっていても staff_id で拾い、明細の氏名で返す）', (select count(*) from jsonb_array_elements(r->'data'->0->'attendance')) = 2 and not exists (select 1 from jsonb_array_elements(r->'data'->0->'attendance') a where a->>'staff_name' <> '架空花子'), (r->'data'->0->'attendance')::text);
  perform pg_temp.chk('社内メモ・体調・内部IDは返さない', r::text !~ '社内メモ|勤怠メモ|腹痛|移動のメモ|作りかけ' and r::text !~ 'staff_id|"memo"|"note"|health_in"' , left(r::text, 200));
  r := accountant_payslips(tk, m_older, m_old);
  perform pg_temp.chk('期間で読める・賞与も付く（メモは出ない）', jsonb_array_length(r->'data') = 2 and jsonb_array_length(r->'data'->0->'bonuses') = 1 and r::text !~ '内緒');
  perform pg_temp.chk('Excel から転記した月に打刻は付けない', jsonb_array_length(r->'data'->0->'attendance') = 0);
  r := accountant_payslips(tk, m_new, m_new);
  perform pg_temp.chk('まだ支払日が来ていない月を名指ししても出ない', jsonb_array_length(r->'data') = 0 and r::text !~ '作りかけ');
  perform pg_temp.chk('開いた回数と日時が残る', (admin_accountant_payslip_link(k)->>'seen_count')::int = 3 and admin_accountant_payslip_link(k)->>'last_seen_at' is not null);
  r := admin_accountant_payslip_link(k, 'issue'); tk2 := r->>'token';
  perform pg_temp.chk('作り直すと前のリンクは使えない・新しい方は使える', (r->>'replaced')::boolean and (accountant_payslips(tk)->>'ok') = 'false' and (accountant_payslips(tk2)->>'ok') = 'true');
  perform admin_accountant_payslip_link(k, 'revoke');
  perform pg_temp.chk('止めると開けない', (accountant_payslips(tk2)->>'ok') = 'false' and not (admin_accountant_payslip_link(k)->>'active')::boolean);
  perform pg_temp.chk('発行・停止の記録が残る', (select count(*) from security_events where event like 'accountant_payslip_link%') = 3);
  perform pg_temp.chk('公開キーで表を読めない', pg_temp.err('set local role anon; select count(*) from accountant_payslip_links') ~ 'permission denied'); reset role;
  perform pg_temp.chk('公開キーで読み取り関数は呼べる（中で合言葉を確かめる）', pg_temp.err('set local role anon; select accountant_payslips(''zzz''); reset role') is null); reset role;
  perform pg_temp.chk('公開キーで月の判定関数は呼べない', pg_temp.err('set local role anon; select payroll_month_issued(''2026-01'')') ~ 'permission denied'); reset role;
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' → ' || coalesce(got, '') end from _t order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from _t;
