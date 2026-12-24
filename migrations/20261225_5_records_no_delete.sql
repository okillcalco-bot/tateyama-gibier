-- 記録の行を、公開キーで消せなくする（2026-11-20 の第1段を 2026-12-25 に今の表に合わせて作り直し・#435）
--
-- 実測（2026-12-24）: 公開サイトに埋め込まれた鍵だけで、在庫・出荷・請求書・勤怠・衛生の記録など 43表の行を消せた。
--   画面（全 HTML・JS）が DELETE を出すのは customers・documents・document_items・document_orders・sale_event_items・shifts・
--   pest_control_logs・recipe_items・buyback_runs の9表だけ。本番の通信でも直近24時間の DELETE は 0件。
--   DB 関数で消すのは mail_import_outlet_day（product_movements・道の駅の売上メールの取込）だけで、定義者権限なので影響なし。
-- → 今の画面の動きは変わらない。読む・足す・直すはこれまでどおり。表・データは変更しない。
-- 2回流しても同じ結果になる。戻し方: migrations/rollback/20261225_5_records_no_delete_rollback.sql

-- 1. 画面が消すことのない記録の表: 公開キーの削除権限を外す
revoke delete, truncate on
  public.orders, public.order_items, public.shipments, public.inventory, public.inventory_grade_log, public.processing_log,
  public.products, public.product_movements, public.price_master, public.customer_prices, public.payments,
  public.individuals_history, public.area_master, public.sales_history,
  public.sale_events, public.sale_event_sheets, public.event_venues, public.retail_outlets, public.customer_saved_items,
  public.attendance, public.attendance_edits, public.staff_fixed_schedule, public.public_holidays,
  public.cleaning_logs, public.facility_check_logs, public.freezers, public.equipment, public.supplies,
  public.waste_weighings, public.waste_checklists, public.city_report_inputs, public.daily_report_notes, public.report_docs,
  public.recipes, public.recipe_foods, public.lca_inputs, public.field_photos, public.staff_board, public.data_flags,
  public.portal_recommendations, public.app_settings, public.org_settings, public.geo_cache
from anon;
-- 売上の線の表は、ALCO OS のログイン（authenticated）からも外す（ALCO OS が行を消すのは shifts だけ）
revoke delete, truncate on
  public.orders, public.order_items, public.shipments, public.inventory, public.products, public.product_movements, public.price_master, public.customer_prices
from authenticated;

-- 2. 請求書などの書類: 消せるのは「下書き」だけ（発行済・取消の番号が消えると、欠番の説明ができない）
--    今ある許可はそのままに、削除だけを絞る条件（restrictive）を足す。発行の途中（下書き）の明細の入れ直しは今までどおり
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='documents' and policyname='documents_delete_draft_only') then
    create policy documents_delete_draft_only on public.documents as restrictive for delete to anon, authenticated using (status = '下書き');
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='document_items' and policyname='document_items_delete_draft_only') then
    create policy document_items_delete_draft_only on public.document_items as restrictive for delete to anon, authenticated
      using (exists (select 1 from public.documents d where d.id = document_id and d.status = '下書き'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='document_orders' and policyname='document_orders_delete_draft_only') then
    create policy document_orders_delete_draft_only on public.document_orders as restrictive for delete to anon, authenticated
      using (exists (select 1 from public.documents d where d.id = document_id and d.status = '下書き'));
  end if;
end $$;
revoke truncate on public.documents, public.document_items, public.document_orders, public.customers, public.sale_event_items, public.shifts,
  public.pest_control_logs, public.recipe_items, public.buyback_runs from anon;
