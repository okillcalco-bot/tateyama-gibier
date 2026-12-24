-- 20261214_portal_invoice_requires_shipment.sql を元に戻す（2026-12-14 時点の本番の定義そのまま）

create or replace function public.portal_issue_document(p_token text, p_order_id uuid, p_doc_type text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_cid uuid := portal_session_customer(p_token);
  o record; c record; v_settings jsonb; v_items jsonb;
  v_prior int; v_copy int; v_num text; v_reissue boolean;
  v_freight int; v_carrier text;
begin
  if v_cid is null then raise exception 'ログインし直してください'; end if;
  if p_doc_type not in ('請求書','領収書') then raise exception 'invalid doc_type'; end if;
  perform portal_session_touch(p_token);

  select * into o from orders where id = p_order_id and customer_id = v_cid;
  if not found then raise exception '注文が見つかりません'; end if;
  if coalesce(o.status,'') not in ('発送済','納品完了') then
    raise exception 'この注文はまだ発送前のため発行できません';
  end if;

  select * into c from customers where id = v_cid;
  select value into v_settings from app_settings where key = 'invoice';

  select coalesce(jsonb_agg(jsonb_build_object(
      'name', coalesce(nullif(i.product_name,''), nullif(trim(coalesce(i.species,'')||' '||coalesce(i.part_name,'')),'')),
      'qty', coalesce(i.weight_kg, i.allocated_kg, i.weight),
      'unit_price', i.unit_price,
      'subtotal', coalesce(i.subtotal, i.amount)
    )), '[]'::jsonb) into v_items
  from order_items i where i.order_id = o.id;

  select sum(s.freight), min(s.carrier) into v_freight, v_carrier
    from shipments s where s.order_id = o.id and s.freight is not null;

  select count(*) into v_prior from portal_document_issues d
    where d.order_id = o.id and d.doc_type = p_doc_type;
  v_copy := v_prior + 1;
  v_reissue := (p_doc_type = '領収書' and v_prior >= 1);
  v_num := (case p_doc_type when '請求書' then 'INV' else 'RCP' end)
           || '-' || coalesce(o.order_code, left(o.id::text, 8))
           || case when v_copy > 1 then '-' || v_copy::text else '' end;

  insert into portal_document_issues(customer_id, order_id, doc_type, doc_number, copy_no)
    values (v_cid, o.id, p_doc_type, v_num, v_copy);

  return jsonb_build_object(
    'doc_type', p_doc_type, 'doc_number', v_num, 'reissue', v_reissue, 'copy_no', v_copy,
    'issue_date', to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
    'order_code', o.order_code, 'delivery_date', o.delivery_date,
    'customer', jsonb_build_object(
       'name', coalesce(nullif(c.company1,''), c.name),
       'honorific', coalesce(nullif(c.honorific,''), '様'),
       'address', nullif(trim(coalesce(c.address,'')||' '||coalesce(c.building,'')), '')),
    'items', v_items,
    'total', coalesce(o.total_amount, 0),
    'freight', v_freight,
    'freight_carrier', v_carrier,
    'issuer', coalesce(v_settings, '{}'::jsonb)
  );
end; $function$;

create or replace function public.portal_my_orders(p_token text, p_limit integer default 50)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare v_id uuid := portal_session_customer(p_token);
begin
  if v_id is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(o2 order by o2->>'created_at' desc) from (
      select jsonb_build_object(
        'id', o.id, 'order_code', o.order_code, 'status', o.status,
        'order_date', o.order_date, 'delivery_date', o.delivery_date,
        'delivery_time_zone', o.delivery_time_zone,
        'total_amount', o.total_amount, 'memo', o.memo, 'created_at', o.created_at,
        'can_doc', (o.status in ('発送済','納品完了')),
        'receipt_issued', (select count(*) from portal_document_issues d
                             where d.order_id = o.id and d.doc_type='領収書'),
        'freight', (select sum(s.freight) from shipments s where s.order_id = o.id and s.freight is not null),
        'items', coalesce((select jsonb_agg(jsonb_build_object(
            'name', coalesce(oi.product_name, oi.part_name),
            'species', oi.species,
            'requested_kg', oi.requested_kg,
            'kg', coalesce(oi.allocated_kg, oi.weight_kg, oi.weight),
            'unit_price', oi.unit_price, 'amount', coalesce(oi.amount, oi.subtotal::int))
            order by oi.created_at)
          from order_items oi where oi.order_id = o.id), '[]'::jsonb),
        'shipments', coalesce((select jsonb_agg(jsonb_build_object(
            'shipment_date', s.shipment_date, 'delivery_date', s.delivery_date,
            'status', s.status, 'notes', s.notes,
            'carrier', s.carrier, 'size_code', s.size_code, 'is_cool', s.is_cool, 'freight', s.freight)
            order by s.shipment_date)
          from shipments s where s.order_id = o.id), '[]'::jsonb)
      ) as o2
      from orders o
      where o.customer_id = v_id and coalesce(o.status,'') <> 'キャンセル'
      order by o.created_at desc
      limit least(coalesce(p_limit,50), 100)
    ) t), '[]'::jsonb);
end; $function$;
