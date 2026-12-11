-- 注文サイト（order.html）の注文履歴から「この注文のお肉はどの1頭か」を見られるようにする（2026-12-11 沖
-- 「飲食店の人もお客さんに見せるようにQRコードを印刷できるようにしたい。注文サイトから自分の頼んだ個体情報を見られるように」）
--
-- ・ログインしたお客様（portal_session_customer）の、自分の注文だけを返す。他の顧客の注文IDを渡しても空。
-- ・返すのは個体の公開情報だけ（s.html の「この1頭の物語」と同じ範囲）: 個体番号・獣種・性別・体重・捕獲日・捕獲地（市・地区）・
--   捕獲方法・精肉日・放射性物質検査の結果と検査日、その注文で届いたパック（部位・重さ・ラベル番号）。
--   捕獲者名・社内メモ・単価は返さない。
-- ・スライスやミンチなど、複数の個体を合わせた商品（在庫が個体に結びつかない明細）は unlinked に品名と重さだけを入れる。
-- ・追加のみ（既存の関数・表は変えない）。
create or replace function public.portal_order_individuals(p_token text, p_order_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare v_cust uuid := portal_session_customer(p_token);
        v_code text;
begin
  if v_cust is null or p_order_id is null then return null; end if;
  select o.order_code into v_code from orders o
   where o.id = p_order_id and o.customer_id = v_cust and coalesce(o.status,'') <> 'キャンセル';
  if v_code is null then return null; end if;

  return jsonb_build_object(
    'order_code', v_code,
    'individuals', coalesce((
      select jsonb_agg(x order by x->>'capture_date', x->>'label') from (
        select jsonb_build_object(
          'label', ind.label_id, 'species', ind.species, 'sex', ind.sex,
          'weight_total', ind.weight_total,
          'capture_date', to_char(ind.capture_date, 'YYYY-MM-DD'),
          'place', nullif(btrim(concat_ws(' ', ind.capture_city, ind.capture_area)), ''),
          'city', ind.capture_city,
          'method', ind.capture_method,
          'processing_date', to_char(ind.processing_done_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
          'radiation_result', ind.radiation_result,
          'radiation_test_date', to_char(ind.radiation_test_date, 'YYYY-MM-DD'),
          'packs', (select jsonb_agg(jsonb_build_object(
                       'part', coalesce(oi2.product_name, oi2.part_name, inv2.part_name),
                       'kg', coalesce(oi2.allocated_kg, oi2.weight_kg, oi2.weight, inv2.weight),
                       'scan_code', inv2.scan_code) order by inv2.scan_code)
                     from order_items oi2 join inventory inv2 on inv2.id = oi2.inventory_id
                    where oi2.order_id = p_order_id and inv2.individual_id = ind.label_id)
        ) as x
        from individuals ind
        where ind.deleted_at is null
          and ind.label_id in (select inv.individual_id from order_items oi
                                 join inventory inv on inv.id = oi.inventory_id
                                where oi.order_id = p_order_id and inv.individual_id is not null)
      ) t), '[]'::jsonb),
    'unlinked', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', coalesce(oi.product_name, oi.part_name),
               'kg', coalesce(oi.allocated_kg, oi.weight_kg, oi.weight)) order by oi.created_at)
        from order_items oi
        left join inventory inv on inv.id = oi.inventory_id
       where oi.order_id = p_order_id
         and (inv.id is null or inv.individual_id is null
              or not exists (select 1 from individuals i2 where i2.label_id = inv.individual_id and i2.deleted_at is null))
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.portal_order_individuals(text, uuid) to anon, authenticated;
