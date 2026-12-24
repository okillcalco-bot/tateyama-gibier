-- 記録の行を公開キーで消せなくする（20261225_5）・注文ページの履歴に社内メモを送らない（20261225_6）。データは架空
\set ON_ERROR_STOP on
create temp table r(n text, ok boolean); grant all on r to anon, authenticated;
create temp table before_t as select relname from pg_class where relnamespace='public'::regnamespace and relkind='r';   -- 土台の表（会計など）は対象外
-- 本番と同じ「RLS は全部許可・表の権限も全部」の状態を作る
do $$ declare t text; begin
  foreach t in array array['order_items','shipments','inventory','inventory_grade_log','processing_log','products','product_movements','price_master','customer_prices','individuals_history','area_master','sales_history','sale_events','sale_event_sheets','event_venues','retail_outlets','customer_saved_items','attendance','attendance_edits','staff_fixed_schedule','public_holidays','cleaning_logs','facility_check_logs','freezers','equipment','supplies','waste_weighings','waste_checklists','city_report_inputs','daily_report_notes','report_docs','recipes','recipe_foods','lca_inputs','field_photos','staff_board','data_flags','portal_recommendations','org_settings','geo_cache','pest_control_logs','recipe_items','buyback_runs','shifts','sale_event_items','document_items','document_orders','portal_document_issues'] loop
    execute format('create table if not exists public.%I (id uuid primary key default gen_random_uuid(), v int)', t);
  end loop;
end $$;
create table if not exists public.orders (id uuid primary key default gen_random_uuid(), customer_id uuid, order_code text, status text, order_date date, delivery_date date, delivery_time_zone text, total_amount int, memo text, created_at timestamptz default now());
alter table public.shipments add column if not exists order_id uuid, add column if not exists shipment_date date, add column if not exists delivery_date date, add column if not exists status text, add column if not exists notes text, add column if not exists carrier text, add column if not exists size_code text, add column if not exists is_cool boolean, add column if not exists freight int;
alter table public.order_items add column if not exists order_id uuid, add column if not exists product_name text, add column if not exists part_name text, add column if not exists species text, add column if not exists requested_kg numeric, add column if not exists allocated_kg numeric, add column if not exists weight_kg numeric, add column if not exists weight numeric, add column if not exists unit_price int, add column if not exists amount int, add column if not exists subtotal numeric, add column if not exists created_at timestamptz default now();
alter table public.portal_document_issues add column if not exists order_id uuid, add column if not exists doc_type text;
alter table public.document_items add column if not exists document_id uuid references public.documents(id) on delete cascade;
alter table public.document_orders add column if not exists document_id uuid references public.documents(id) on delete cascade;
alter table public.product_movements add column if not exists destination text;
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname='public' and (tablename in ('customers','documents','app_settings') or tablename not in (select relname from before_t)) loop
    execute format('alter table public.%I enable row level security', t.tablename);
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t.tablename) then execute format('create policy allow_all on public.%I for all using (true) with check (true)', t.tablename); end if;
    execute format('grant all on public.%I to anon, authenticated', t.tablename);
  end loop;
end $$;
-- 道の駅の売上メールの取込（本番と同じく定義者権限で product_movements を消して入れ直す）
create function public.mail_import_like() returns int language sql security definer as $$ with d as (delete from public.product_movements where destination='架空の駅' returning 1) select count(*)::int from d $$;
create function public.portal_session_customer(p_token text) returns uuid language sql stable as $$ select case when p_token='ok' then '00000000-0000-0000-0000-0000000000c1'::uuid end $$;
create function public.portal_session_touch(p_token text) returns void language sql as $$ select $$;
insert into public.inventory(v) values (1); insert into public.product_movements(v,destination) values (1,'架空の駅');
insert into public.documents(id,doc_type,doc_number,status) values ('00000000-0000-0000-0000-0000000000d1','請求書','T-1','発行済'),('00000000-0000-0000-0000-0000000000d2','請求書','T-2','下書き'),('00000000-0000-0000-0000-0000000000d3','請求書','T-3','取消'),('00000000-0000-0000-0000-0000000000d4','請求書','T-4','下書き');
insert into public.document_items(document_id) select id from public.documents; insert into public.document_orders(document_id) select id from public.documents;
insert into public.sale_event_items(v) values (1); insert into public.shifts(v) values (1); insert into public.pest_control_logs(v) values (1); insert into public.recipe_items(v) values (1); insert into public.buyback_runs(v) values (1);
insert into public.orders(id,customer_id,order_code,status,memo,total_amount) values ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000c1','T-O1','発送済','架空の社内メモA',1000),('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000c1','T-O2','発送済',null,2000);
insert into public.shipments(order_id,shipment_date,notes,carrier) values ('00000000-0000-0000-0000-0000000000e1','2026-12-01','ヤマト 1234-5678-9012 架空の社内メモB・電話 09012345678','ヤマト'),('00000000-0000-0000-0000-0000000000e1','2026-12-02','手書きメモより起票 0470-00-0000',null);
insert into public.order_items(order_id,product_name,weight_kg) values ('00000000-0000-0000-0000-0000000000e1','架空の肉',1.2);

\i migrations/20261225_5_records_no_delete.sql
\i migrations/20261225_5_records_no_delete.sql
\i migrations/20261214_portal_invoice_requires_shipment.sql
\i migrations/20261225_6_portal_my_orders_no_internal_notes.sql

create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when insufficient_privilege then return true; end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
insert into r select '公開キーに削除の権限が残るのは、画面が消す9表と顧客だけ', array_agg(relname::text order by relname) = array['buyback_runs','customers','document_items','document_orders','documents','pest_control_logs','portal_document_issues','recipe_items','sale_event_items','shifts'] from pg_class where relnamespace='public'::regnamespace and relkind='r' and (relname in ('customers','documents','app_settings','payments') or relname not in (select relname from before_t)) and has_table_privilege('anon', oid, 'DELETE');
insert into r select '全消し（truncate）は公開キーではどの記録の表にもできない', count(*)=0 from pg_class where relnamespace='public'::regnamespace and relkind='r' and (relname in ('customers','documents','app_settings','payments') or relname not in (select relname from before_t)) and relname <> 'portal_document_issues' and has_table_privilege('anon', oid, 'TRUNCATE');
set role anon;
insert into r select '消せない: 在庫・出荷・注文・個体の台帳・勤怠・清掃', bool_and(pg_temp.denied('delete from public.'||t)) from unnest(array['inventory','shipments','orders','individuals_history','attendance','cleaning_logs','payments','app_settings']) t;
insert into public.inventory(v) values (2); update public.inventory set v=3 where v=2;
insert into r select '読む・足す・直すは今までどおり', count(*)=2 from public.inventory;
insert into r select '売上メールの取込は今までどおり動く', public.mail_import_like()=1;
with d as (delete from public.documents where id='00000000-0000-0000-0000-0000000000d1' returning 1) insert into r select '発行済の請求書は消えない', count(*)=0 from d;
with d as (delete from public.documents where id='00000000-0000-0000-0000-0000000000d3' returning 1) insert into r select '取消の請求書は消えない（番号の欠番を作らない）', count(*)=0 from d;
with d as (delete from public.document_items where document_id='00000000-0000-0000-0000-0000000000d1' returning 1) insert into r select '発行済の明細は消えない', count(*)=0 from d;
with d as (delete from public.document_items where document_id='00000000-0000-0000-0000-0000000000d2' returning 1) insert into r select '発行の途中（下書き）の明細は入れ直せる', count(*)=1 from d;
with d as (delete from public.document_orders where document_id='00000000-0000-0000-0000-0000000000d2' returning 1) insert into r select '発行の途中（下書き）の注文の紐付けも入れ直せる', count(*)=1 from d;
insert into public.document_items(document_id) values ('00000000-0000-0000-0000-0000000000d2'); update public.documents set status='発行済' where id='00000000-0000-0000-0000-0000000000d2';
insert into r select '入れ直して発行済にできる', count(*)=1 from public.document_items i join public.documents d on d.id=i.document_id where d.doc_number='T-2' and d.status='発行済';
with d as (delete from public.documents where id='00000000-0000-0000-0000-0000000000d4' returning 1) insert into r select '下書きは今までどおり削除できる', count(*)=1 from d;
insert into r select '　→ 明細も一緒に消える', count(*)=0 from public.document_items where document_id='00000000-0000-0000-0000-0000000000d4';
do $$ declare t text; n int; ok boolean := true; begin foreach t in array array['sale_event_items','shifts','pest_control_logs','recipe_items','buyback_runs'] loop execute format('delete from public.%I', t); get diagnostics n = row_count; ok := ok and n=1; end loop; insert into r values ('画面の削除（出店の明細・シフト・防虫・レシピの材料・買取の計算）は今までどおり', ok); end $$;
insert into r select '注文ページの履歴: 社内メモが通信に載らない', j::text !~ '社内メモ|手書きメモ|09012345678|0470' and j::text !~ '"(notes|memo)"' from (select public.portal_my_orders('ok') j) x;
insert into r select '　伝票番号は12桁だけ取り出す', exists (select 1 from jsonb_array_elements(j) o, jsonb_array_elements(o->'shipments') s where s->>'tracking_no'='1234-5678-9012') and exists (select 1 from jsonb_array_elements(j) o, jsonb_array_elements(o->'shipments') s where s->>'tracking_no' is null) from (select public.portal_my_orders('ok') j) x;
insert into r select '　出荷の記録が無い注文は請求書を出せない印（20261214 の続き）が残る', (select bool_and((o->>'can_invoice')::boolean = (o->>'order_code'='T-O1')) from jsonb_array_elements(public.portal_my_orders('ok')) o);
insert into r select '　ログインしていなければ何も返さない', public.portal_my_orders('ng')='[]'::jsonb;
reset role; set role authenticated;
insert into r select 'ALCO OS のログインからも、売上の線の表は消せない', bool_and(pg_temp.denied('delete from public.'||t)) from unnest(array['orders','order_items','shipments','inventory','products','product_movements']) t;
reset role;
\i migrations/rollback/20261225_5_records_no_delete_rollback.sql
set role anon; with d as (delete from public.inventory returning 1) insert into r select '戻す手順で元に戻る', count(*)=2 from d; reset role;
select case when ok then '  ok ' else '  NG ' end || n from r;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from r;
