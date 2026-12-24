-- 捕獲者台帳・スタッフ台帳の個人情報の列を anon から外す（20261108_*・20261225_1〜4）
-- 本番と同じ「表単位の権限 + using(true)」の状態を作り、外す前に読めること → 外した後に読めないこと → 画面が使う読み書きは動くことを測る。人物はすべて架空
\set ON_ERROR_STOP on
create temp table r(n text, ok boolean); grant all on r to anon;
-- 本番の staff_key_header_ok（x-staff-key ヘッダの照合）の代わり
create or replace function public.staff_key_header_ok() returns boolean language sql volatile as $$ select coalesce(current_setting('test.key', true), '') = 'ok' $$;
create table public.hunters (id uuid primary key default gen_random_uuid(), name text not null, furigana text, city text, postal_code text, address text, phone text, trap_area text,
  bank_name text, bank_branch text, account_type text, account_number text, account_holder text, account_furigana text, payee_no int, memo text, registry_number int, registered_on date,
  document_type text, has_gun boolean, name_public boolean, created_at timestamptz default now(), updated_at timestamptz default now(), deleted_at timestamptz);
create table public.staff (id uuid primary key default gen_random_uuid(), name text not null, color text not null default '#3B82F6', created_at timestamptz default now(), is_active boolean default true,
  role text, phone text, hire_date date, employment_type text, hourly_wage numeric, monthly_salary numeric, social_insurance text, employment_insurance text, memo text, deleted_at timestamptz,
  default_break_min int, commute_round_km numeric, commute_yen_per_km int default 20, stopkill_eligible boolean default false, std_monthly_remuneration int, care_insurance text, pension_insurance text);
alter table public.hunters enable row level security; alter table public.staff enable row level security;
create policy h_s on public.hunters for select using (true); create policy h_i on public.hunters for insert with check (true); create policy h_u on public.hunters for update using (true);
create policy "Allow all access to staff" on public.staff for all using (true) with check (true);
create table if not exists public.meal_voices (id uuid primary key default gen_random_uuid(), scan_code text, individual_label text, nickname text, rating int, dish text, comment text, menu_id uuid,
  created_at timestamptz default now(), published_at timestamptz, published_by text, deleted_at timestamptz, moderated_at timestamptz, moderated_by text);
create table if not exists public.voice_menus (id uuid primary key default gen_random_uuid(), title text);
create table if not exists public.inventory (id uuid primary key default gen_random_uuid(), scan_code text, process_type text, part_name text, deleted_at timestamptz);
alter table public.meal_voices enable row level security;
create function public.apply_fixed_schedule(date, date) returns int language sql as 'select 1';
create function public.apply_fixed_schedule_prev_month() returns int language sql as 'select 1';
create function public.security_retention_purge() returns int language sql as 'select 1';
create function public._rl_hit(text, integer, integer) returns jsonb language sql as $$ select '{"allowed":true}'::jsonb $$;
create function public.rl_user() returns jsonb language sql security definer as $$ select public._rl_hit('x',1,1) $$;
alter table public.customers add column if not exists portal_password text;
grant all on public.hunters, public.staff, public.meal_voices to anon, authenticated;
insert into public.hunters(id,name,phone,account_number,address) values ('00000000-0000-0000-0000-0000000000a1','架空太郎','000-0000-0001','0000001','架空市1-1');
insert into public.staff(id,name,phone,hourly_wage,default_break_min) values ('00000000-0000-0000-0000-0000000000b1','架空花子','000-0000-0002',1234,60);
insert into public.meal_voices(id,comment) values ('00000000-0000-0000-0000-0000000000c1','承認前の感想');
insert into public.meal_voices(id,comment,published_at,moderated_by) values ('00000000-0000-0000-0000-0000000000c2','公開した感想',now(),'架空の承認者');

set role anon;
insert into r select '（適用前）公開キーで口座・時給が読めてしまう', (select account_number from public.hunters)='0000001' and (select hourly_wage from public.staff)=1234;
reset role;

-- 適用（2回流しても壊れない）
\i migrations/20261108_hunters_private_rpc.sql
\i migrations/20261225_1_staff_private_rpc.sql
\i migrations/20261225_1_staff_private_rpc.sql
set role anon;
insert into r select '追加だけの段階では、今の画面の読み方がまだ動く', (select count(*) from (select * from public.staff) x)=1;
reset role;
\i migrations/20261108_hunters_private_columns_revoke.sql
\i migrations/20261108_hunters_private_columns_revoke.sql
\i migrations/20261225_2_private_columns_revoke.sql
\i migrations/20261225_2_private_columns_revoke.sql
\i migrations/20261225_3_voices_staff_key.sql
\i migrations/20261225_3_voices_staff_key.sql

create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when insufficient_privilege then return true; end $$;
grant execute on all functions in schema pg_temp to anon;
set role anon;
insert into r select '読めない: 捕獲者の ' || c, pg_temp.denied(format('select %I from public.hunters', c)) from unnest(array['postal_code','address','phone','bank_name','bank_branch','account_type','account_number','account_holder','account_furigana','payee_no']) c;
insert into r select '読めない: スタッフの ' || c, pg_temp.denied(format('select %I from public.staff', c)) from unnest(array['phone','hire_date','employment_type','hourly_wage','monthly_salary','social_insurance','employment_insurance','memo','commute_round_km','commute_yen_per_km','std_monthly_remuneration','care_insurance','pension_insurance']) c;
insert into r select '条件に使って探ることもできない（時給・口座）', pg_temp.denied('select id from public.staff where hourly_wage > 1000') and pg_temp.denied($$select id from public.hunters where account_number like '0%'$$);
insert into r select '書けない: 時給・口座・氏名（スタッフ）・行の追加と削除', pg_temp.denied('update public.staff set hourly_wage=1') and pg_temp.denied($$update public.hunters set account_number='9'$$) and pg_temp.denied($$update public.staff set name='x'$$)
  and pg_temp.denied($$insert into public.staff(name) values ('x')$$) and pg_temp.denied('delete from public.staff') and pg_temp.denied('delete from public.hunters');
-- 画面が使う読み書き（列を絞ったもの）は動く
insert into r select '動く: 名前ボタン・スタッフ管理の一覧（公開してよい列）', count(*)=1 from (select id,name,color,role,is_active,default_break_min,stopkill_eligible,created_at,deleted_at from public.staff where deleted_at is null and is_active order by name) x;
with u as (update public.staff set default_break_min=45 where id='00000000-0000-0000-0000-0000000000b1' returning id) insert into r select '動く: 打刻の休憩の初期値（返すのは id）', count(*)=1 from u;
insert into r select '列を絞らずに返すと失敗する（だから打刻は select=id を付ける）', pg_temp.denied('update public.staff set default_break_min=45 returning *');
with i as (insert into public.hunters(name,memo) values ('架空の仮登録','仮登録') returning id,name) insert into r select '動く: 捕獲票の仮登録', count(*)=1 from i;
with u as (update public.hunters set name_public=false where name='架空太郎' returning id) insert into r select '動く: 物語に名前を出す設定', count(*)=1 from u;
insert into r select '動く: 解析ページ（氏名・市・地区）', count(*)=2 from (select name,city,trap_area from public.hunters where deleted_at is null) x;
-- 関数: キーなしは断る
insert into r select 'キーなし: 関数でも読めない・書けない', pg_temp.denied('select * from public.staff_members_private()') and pg_temp.denied('select * from public.staff_hunters_private(null)') and pg_temp.denied($$select public.staff_member_save(null,'{"name":"x"}')$$);
insert into r select 'キーなし: 承認前の感想は読めない・公開の切替もできない', pg_temp.denied($$select public.staff_voices_list('pending',10)$$) and pg_temp.denied($$select public.staff_voices_list('all',10)$$) and pg_temp.denied($$select public.staff_voices_list()$$) and pg_temp.denied($$select public.staff_voice_moderate('00000000-0000-0000-0000-0000000000c1','publish',null)$$);
insert into r select 'キーなし: 公開した感想は読める（承認者の名前は返さない）', jsonb_array_length(j)=1 and j->0->>'comment'='公開した感想' and j->0->>'moderated_by' is null from (select public.staff_voices_list('published',10) j) x;
insert into r select '定期実行・内部用の関数は公開キーで呼べない', pg_temp.denied('select public.apply_fixed_schedule_prev_month()') and pg_temp.denied($$select public.apply_fixed_schedule(current_date,current_date)$$) and pg_temp.denied('select public.security_retention_purge()') and pg_temp.denied($$select public._rl_hit('a',1,1)$$);
insert into r select '回数制限を中で使う関数は今までどおり動く', (public.rl_user()->>'allowed')::boolean;
-- 関数: キーあり
set test.key='ok';
insert into r select 'キーあり: 賃金を読める', hourly_wage=1234 and phone='000-0000-0002' from public.staff_members_private();
insert into r select 'キーあり: 更新は渡した項目だけ（時給だけ変えて電話は残る）', public.staff_member_save('00000000-0000-0000-0000-0000000000b1','{"hourly_wage":1300,"commute_yen_per_km":"25"}') is not null;
insert into r select '　→ 結果', hourly_wage=1300 and phone='000-0000-0002' and commute_yen_per_km=25 from public.staff_members_private();
insert into r select 'キーあり: 新規登録と空欄（null）', public.staff_member_save(null,'{"name":"架空次郎","role":"解体","hourly_wage":null,"hire_date":"2026-12-01","memo":""}') is not null;
insert into r select '　→ 結果', count(*)=1 from public.staff s join public.staff_members_private() p on p.id=s.id where s.name='架空次郎' and p.hire_date='2026-12-01' and p.hourly_wage is null and p.memo is null;
do $$ begin perform public.staff_member_save(null,'{"name":" "}'); insert into r values ('氏名なしは登録できない', false); exception when raise_exception then insert into r values ('氏名なしは登録できない', true); end $$;
do $$ begin perform public.staff_member_save('00000000-0000-0000-0000-0000000000ff','{"role":"x"}'); insert into r values ('いない人の更新は知らせる', false); exception when raise_exception then insert into r values ('いない人の更新は知らせる', true); end $$;
insert into r select 'キーあり: 承認前の感想を読んで公開できる', jsonb_array_length(public.staff_voices_list('pending',10))=1 and (public.staff_voice_moderate('00000000-0000-0000-0000-0000000000c1','publish','架空')->>'ok')::boolean;
insert into r select 'キーあり: 公開後は2件・承認者も出る', jsonb_array_length(j)=2 and j::text like '%架空の承認者%' from (select public.staff_voices_list('published',10) j) x;
reset role; reset test.key;
insert into public.customers(code, name, portal_password) values ('TEST-1', '架空商店','plain');
\i migrations/20261225_4_portal_password_purge.sql
insert into r select '平文のパスワードが残っていない', count(*)=0 from public.customers where portal_password is not null;
-- 戻せる
\i migrations/rollback/20261225_2_private_columns_revoke_rollback.sql
set role anon;
insert into r select '戻す手順で、今までの読み方に戻る', (select count(*) from (select * from public.staff) x)=2;
reset role;
select case when ok then '  ok ' else '  NG ' end || n from r;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from r;
