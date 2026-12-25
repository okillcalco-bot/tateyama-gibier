-- 税理士さんが給与明細をダウンロードできるページ（payslips.html）のためのリンクと読み取り関数 2026-12-25
--
-- 給与計算（payroll.html・スタッフキー必須）から、税理士さん用のリンクを1本だけ発行する。
-- リンクを開いた人が読めるのは「支払日（翌月10日）を過ぎた月」の給与明細だけ。作りかけの月は出ない。書き込みは一切できない。
--   * リンクの合言葉は sha256 だけを持つ（平文は発行した瞬間に1回返すだけ。本人ページ staff_payslip_links と同じ）
--   * 作り直すと前のリンクは使えなくなる。止めることもできる
--   * 社内のメモ（payroll_lines.memo・payroll_trips.memo・attendance.note・体調）と内部のIDは返さない
-- 追加のみ。既存の表・関数・データは変えない。
-- ロールバック: migrations/rollback/20261226_accountant_payslips_rollback.sql

create table if not exists public.accountant_payslip_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  seen_count integer not null default 0
);
create unique index if not exists accountant_payslip_links_active_uq on public.accountant_payslip_links ((true)) where revoked_at is null;
alter table public.accountant_payslip_links enable row level security;   -- ポリシー無し＝関数以外では読めない
revoke all on public.accountant_payslip_links from anon, authenticated;

-- p_action: 'status'（発行済みか・最後に開いた日時）／'issue'（作る。前のものは止まる）／'revoke'（止める）
create or replace function public.admin_accountant_payslip_link(p_staff_key text, p_action text default 'status')
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare v_token text; v_cur record; v_n int;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if p_action = 'issue' then
    perform pg_advisory_xact_lock(hashtext('accountant_payslip_link'));
    update accountant_payslip_links set revoked_at = now() where revoked_at is null;
    get diagnostics v_n = row_count;
    v_token := encode(extensions.gen_random_bytes(24), 'hex');
    insert into accountant_payslip_links (token_hash) values (encode(extensions.digest(v_token, 'sha256'), 'hex'));
    insert into security_events (event, detail) values ('accountant_payslip_link_issued', case when v_n > 0 then '作り直し（前のリンクは停止）' else '新規' end);
    return jsonb_build_object('ok', true, 'token', v_token, 'replaced', v_n > 0);
  elsif p_action = 'revoke' then
    update accountant_payslip_links set revoked_at = now() where revoked_at is null;
    get diagnostics v_n = row_count;
    if v_n > 0 then insert into security_events (event, detail) values ('accountant_payslip_link_revoked', '停止'); end if;
    return jsonb_build_object('ok', true, 'revoked', v_n > 0);
  elsif p_action = 'status' then
    select * into v_cur from accountant_payslip_links where revoked_at is null;
    return jsonb_build_object('ok', true, 'active', v_cur.id is not null, 'created_at', v_cur.created_at,
      'last_seen_at', v_cur.last_seen_at, 'seen_count', coalesce(v_cur.seen_count, 0));
  end if;
  raise exception '操作が違います';
end;
$$;
revoke all on function public.admin_accountant_payslip_link(text, text) from public;
grant execute on function public.admin_accountant_payslip_link(text, text) to anon, authenticated;

-- 発行済み＝支払日（翌月10日・日本時間）を過ぎた月
create or replace function public.payroll_month_issued(p_month text, p_today date default (now() at time zone 'Asia/Tokyo')::date)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select p_month ~ '^\d{4}-(0[1-9]|1[0-2])$' and (to_date(p_month || '-01', 'YYYY-MM-DD') + interval '1 month 9 days')::date <= p_today
$$;
revoke all on function public.payroll_month_issued(text, date) from public;

-- リンクから読む。p_from を省くと最新の1か月。返すのは明細書に印字する項目だけ
create or replace function public.accountant_payslips(p_token text, p_from text default null, p_to text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare v_id uuid; v_all text[]; v_sel text[]; v_from text; v_to text;
begin
  select id into v_id from accountant_payslip_links
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and revoked_at is null;
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'リンクが無効です'); end if;
  update accountant_payslip_links set last_seen_at = now(), seen_count = seen_count + 1 where id = v_id;

  select coalesce(array_agg(m order by m), '{}') into v_all
    from (select month m from payroll_lines union select month from payroll_bonus_lines) x where payroll_month_issued(m);
  v_to := coalesce(nullif(p_to, ''), nullif(p_from, ''), v_all[array_upper(v_all, 1)]);
  v_from := coalesce(nullif(p_from, ''), v_to);
  select coalesce(array_agg(m order by m), '{}') into v_sel from unnest(v_all) m where m between v_from and v_to;
  if array_length(v_sel, 1) > 24 then return jsonb_build_object('ok', false, 'error', '一度に開けるのは24か月までです', 'months', to_jsonb(v_all)); end if;

  return jsonb_build_object('ok', true, 'months', to_jsonb(v_all), 'from', v_from, 'to', v_to,
    'data', coalesce((select jsonb_agg(jsonb_build_object(
      'month', s.m,
      'lines', coalesce((select jsonb_agg(to_jsonb(l) - 'id' - 'staff_id' - 'memo' - 'created_at' - 'updated_at' order by l.staff_name)
                           from payroll_lines l where l.month = s.m), '[]'::jsonb),
      'bonuses', coalesce((select jsonb_agg(to_jsonb(b) - 'id' - 'staff_id' - 'memo' - 'created_at' order by b.staff_name)
                           from payroll_bonus_lines b where b.month = s.m), '[]'::jsonb),
      'trips', coalesce((select jsonb_agg(jsonb_build_object('staff_name', t.staff_name, 'destination', t.destination,
                             'round_km', t.round_km, 'trip_count', t.trip_count, 'yen_per_km', t.yen_per_km) order by t.staff_name, t.destination)
                           from payroll_trips t where t.month = s.m), '[]'::jsonb),
      -- 打刻は、アプリで計算した月の明細だけに付ける（Excel から転記した月は「打刻記録なし」と印字する）
      'attendance', coalesce((select jsonb_agg(jsonb_build_object('staff_name', l.staff_name, 'work_date', a.work_date,
                             'clock_in', a.clock_in, 'clock_out', a.clock_out, 'break_minutes', a.break_minutes,
                             'extra_km', a.extra_km, 'extra_km_note', a.extra_km_note) order by l.staff_name, a.work_date)
                           from payroll_lines l
                           join attendance a on a.work_date >= to_date(s.m || '-01', 'YYYY-MM-DD') and a.work_date < (to_date(s.m || '-01', 'YYYY-MM-DD') + interval '1 month')::date
                            and (a.staff_name = l.staff_name or (l.staff_id is not null and a.staff_id = l.staff_id))
                          where l.month = s.m and l.source is null), '[]'::jsonb)
    ) order by s.m) from unnest(v_sel) s(m)), '[]'::jsonb));
end;
$$;
revoke all on function public.accountant_payslips(text, text, text) from public;
grant execute on function public.accountant_payslips(text, text, text) to anon, authenticated;
