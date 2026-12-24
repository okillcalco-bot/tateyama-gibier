-- 20261225_5_records_no_delete.sql を戻す（公開キーで行を消せる状態に戻るので、困ったときの一時避難だけに使う）
-- 特定の表だけ戻すなら: grant delete on public.<表> to anon;
grant delete on
  public.orders, public.order_items, public.shipments, public.inventory, public.inventory_grade_log, public.processing_log,
  public.products, public.product_movements, public.price_master, public.customer_prices, public.payments,
  public.individuals_history, public.area_master, public.sales_history,
  public.sale_events, public.sale_event_sheets, public.event_venues, public.retail_outlets, public.customer_saved_items,
  public.attendance, public.attendance_edits, public.staff_fixed_schedule, public.public_holidays,
  public.cleaning_logs, public.facility_check_logs, public.freezers, public.equipment, public.supplies,
  public.waste_weighings, public.waste_checklists, public.city_report_inputs, public.daily_report_notes, public.report_docs,
  public.recipes, public.recipe_foods, public.lca_inputs, public.field_photos, public.staff_board, public.data_flags,
  public.portal_recommendations, public.app_settings, public.org_settings, public.geo_cache
to anon;
grant delete on public.orders, public.order_items, public.shipments, public.inventory, public.products, public.product_movements, public.price_master, public.customer_prices to authenticated;
drop policy if exists documents_delete_draft_only on public.documents;
drop policy if exists document_items_delete_draft_only on public.document_items;
drop policy if exists document_orders_delete_draft_only on public.document_orders;
