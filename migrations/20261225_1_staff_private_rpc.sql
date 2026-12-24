-- スタッフ台帳の賃金・電話・入社日などを、スタッフキーの端末だけで読み書きする関数（2026-12-25）
--
-- 背景: staff は RLS が using(true) で、公開サイトに埋め込まれた鍵だけで全員の時給・月給・標準報酬月額・電話・入社日を
--   読め、書き換え・削除もできた（2026-12-24 実測。#393 で指摘され、適用されないまま残っていた）。
--   捕獲者台帳（20261108_hunters_private_rpc.sql）と同じ形にする。
--
-- このファイルは**追加のみ**（既存の動作は変えない）。続きの手順は docs/private-columns-runbook.md。
--   1. このファイル → 2. 画面を本番に反映 → 3. 20261225_2_private_columns_revoke.sql
-- スタッフキーで守る関数は VOLATILE にする（20261010_staff_key_functions_volatile.sql の約束）。

create or replace function public.staff_members_private()
returns table (id uuid, phone text, hire_date date, employment_type text, hourly_wage numeric, monthly_salary numeric,
               social_insurance text, employment_insurance text, memo text, commute_round_km numeric, commute_yen_per_km integer,
               std_monthly_remuneration integer, care_insurance text, pension_insurance text)
language plpgsql volatile security definer set search_path = public as $$
begin
  if not staff_key_header_ok() then
    raise exception 'STAFF_KEY_REQUIRED: 賃金・電話・入社日はスタッフキーを入れた端末でだけ表示できます' using errcode = '42501';
  end if;
  return query
    select s.id, s.phone, s.hire_date, s.employment_type, s.hourly_wage, s.monthly_salary, s.social_insurance,
           s.employment_insurance, s.memo, s.commute_round_km, s.commute_yen_per_km, s.std_monthly_remuneration,
           s.care_insurance, s.pension_insurance
    from public.staff s where s.deleted_at is null;
end $$;
revoke all on function public.staff_members_private() from public;
grant execute on function public.staff_members_private() to anon, authenticated;

-- 登録（p_id が null）・更新。渡したキーの項目だけ書き換える（キーが無い項目はそのまま）。空文字は null。返すのは id
create or replace function public.staff_member_save(p_id uuid, p jsonb)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid := p_id; v_n int;
begin
  if not staff_key_header_ok() then
    raise exception 'STAFF_KEY_REQUIRED: スタッフの登録・変更はスタッフキーを入れた端末でだけできます' using errcode = '42501';
  end if;
  if (p_id is null or p ? 'name') and nullif(trim(p->>'name'), '') is null then
    raise exception 'STAFF_NAME_REQUIRED: 氏名は必須です';
  end if;
  if v_id is null then
    insert into public.staff (name) values (trim(p->>'name')) returning staff.id into v_id;
  end if;
  update public.staff set
    name                     = case when p ? 'name'                     then trim(p->>'name')                                        else name end,
    role                     = case when p ? 'role'                     then nullif(trim(p->>'role'), '')                            else role end,
    phone                    = case when p ? 'phone'                    then nullif(trim(p->>'phone'), '')                           else phone end,
    hire_date                = case when p ? 'hire_date'                then nullif(trim(p->>'hire_date'), '')::date                 else hire_date end,
    employment_type          = case when p ? 'employment_type'          then nullif(trim(p->>'employment_type'), '')                 else employment_type end,
    hourly_wage              = case when p ? 'hourly_wage'              then nullif(trim(p->>'hourly_wage'), '')::numeric            else hourly_wage end,
    monthly_salary           = case when p ? 'monthly_salary'           then nullif(trim(p->>'monthly_salary'), '')::numeric         else monthly_salary end,
    social_insurance         = case when p ? 'social_insurance'         then nullif(trim(p->>'social_insurance'), '')                else social_insurance end,
    employment_insurance     = case when p ? 'employment_insurance'     then nullif(trim(p->>'employment_insurance'), '')            else employment_insurance end,
    memo                     = case when p ? 'memo'                     then nullif(trim(p->>'memo'), '')                            else memo end,
    commute_round_km         = case when p ? 'commute_round_km'         then nullif(trim(p->>'commute_round_km'), '')::numeric       else commute_round_km end,
    commute_yen_per_km       = case when p ? 'commute_yen_per_km'       then nullif(trim(p->>'commute_yen_per_km'), '')::numeric::int else commute_yen_per_km end,
    std_monthly_remuneration = case when p ? 'std_monthly_remuneration' then nullif(trim(p->>'std_monthly_remuneration'), '')::numeric::int else std_monthly_remuneration end,
    care_insurance           = case when p ? 'care_insurance'           then nullif(trim(p->>'care_insurance'), '')                  else care_insurance end,
    pension_insurance        = case when p ? 'pension_insurance'        then nullif(trim(p->>'pension_insurance'), '')               else pension_insurance end
  where staff.id = v_id and deleted_at is null;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'STAFF_NOT_FOUND: スタッフが見つかりません'; end if;
  return v_id;
end $$;
revoke all on function public.staff_member_save(uuid, jsonb) from public;
grant execute on function public.staff_member_save(uuid, jsonb) to anon, authenticated;
