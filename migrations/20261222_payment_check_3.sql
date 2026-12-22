-- 入金チェック（paycheck.html）3/3: 取消と、会計（finance.html）の直し（2026-12-22 沖）
-- ── 会計（finance.html）の「消込を取り消す」。行は消さず、金額を0にして理由を残す（2026-10-21 の版は未適用だった）──
create or replace function public.staff_recon_undo(p_staff_key text, p_txn uuid, p_by text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_docs uuid[]; v_rows jsonb; v_mis uuid[]; d uuid;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  select array_agg(document_id), jsonb_agg(jsonb_build_object('payment', id, 'document_id', document_id, 'amount', amount, 'fee', fee_amount, 'by', matched_by)) into v_docs, v_rows from payments where bank_transaction_id = p_txn;
  select array_agg(id) into v_mis from misoca_invoices where bank_transaction_id = p_txn;
  if v_docs is null and v_mis is null then return jsonb_build_object('ok', false, 'reason', 'この入金は請求書に当てられていません'); end if;
  update payments set note = concat_ws(' ／ ', note, to_char(now() at time zone 'Asia/Tokyo','YYYY-MM-DD') || ' 取消（元 ' || amount || '円' || case when fee_amount > 0 then '・手数料差 ' || fee_amount || '円' else '' end || coalesce('・' || p_by,'') || '）'),
    amount = 0, fee_amount = 0, bank_transaction_id = null where bank_transaction_id = p_txn;
  foreach d in array coalesce(v_docs,'{}') loop perform _recon_refresh_status(d); end loop;
  if v_mis is not null then
    update misoca_invoices set check_state = null, paid_date = null, paid_amount = null, bank_transaction_id = null, check_note = null, checked_by = p_by, checked_at = now() where bank_transaction_id = p_txn;
    update finance_classifications set category_code = null, memo = null, classified_by = p_by, classified_at = now() where kind = 'bank' and txn_id = p_txn;
  end if;
  insert into recon_events (kind, bank_transaction_id, document_ids, detail, created_by) values ('undo', p_txn, coalesce(v_docs,'{}'), jsonb_build_object('removed', v_rows, 'misoca', to_jsonb(v_mis)), p_by);
  return jsonb_build_object('ok', true, 'documents', to_jsonb(coalesce(v_docs,'{}')));
end $$;
create or replace function public.staff_paycheck_undo(p_staff_key text, p_kind text, p_id uuid, p_by text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if coalesce(btrim(p_by),'') = '' then raise exception '確認した人を選んでください'; end if;
  if p_kind = 'bank' then return staff_recon_undo(p_staff_key, p_id, p_by);
  elsif p_kind = 'other' then return staff_paycheck_mark(p_staff_key, 'txn', p_id, 'clear', null, p_by);
  elsif p_kind = 'passbook' then
    update misoca_invoices set check_state = null, paid_date = null, paid_amount = null, check_note = null, checked_by = p_by, checked_at = now() where id = p_id and check_state = 'passbook';
    if not found then return jsonb_build_object('ok', false, 'reason', '取り消す確認が見つかりません'); end if;
    insert into recon_events (kind, detail, created_by) values ('undo', jsonb_build_object('by', 'passbook', 'misoca', p_id), p_by);
    return jsonb_build_object('ok', true);
  end if;
  raise exception '対象が分かりません';
end $$;
revoke all on function public.staff_recon_undo(text,uuid,text), public.staff_paycheck_undo(text,text,uuid,text) from public;
grant execute on function public.staff_recon_undo(text,uuid,text), public.staff_paycheck_undo(text,text,uuid,text) to anon, authenticated;

-- ── 会計の「入金消込」: 科目を付けた入金（利息・通販・Misoca に当てたもの）が、開くたびに未消込へ戻っていたのを直す ──
create or replace function public.staff_recon_snapshot(p_staff_key text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare v jsonb;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  with paid as (select document_id, sum(amount + coalesce(fee_amount,0)) paid from payments group by document_id),
  inv as (
    select d.id, d.doc_number, d.customer_id, d.partner_name, d.issue_date, d.due_date, d.total_amount, coalesce(p.paid,0) paid, coalesce(d.department, c.department, 'gibier') department
      from documents d left join paid p on p.document_id = d.id left join customers c on c.id = d.customer_id
     where d.doc_type = '請求書' and d.status = '発行済' and coalesce(d.total_amount,0) - coalesce(p.paid,0) > 0),
  txn as (
    select b.id, b.txn_date, b.description, b.amount_in from bank_transactions b
     where b.amount_in > 0 and not exists (select 1 from payments u where u.bank_transaction_id = b.id)
       and not exists (select 1 from finance_classifications f where f.kind = 'bank' and f.txn_id = b.id and f.category_code is not null))
  select jsonb_build_object(
    'invoices', coalesce((select jsonb_agg(to_jsonb(inv) order by inv.issue_date, inv.doc_number) from inv), '[]'),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kana', c.kana, 'aliases', coalesce(c.search_aliases, '{}'))) from customers c where c.id in (select customer_id from inv)), '[]'),
    'aliases', coalesce((select jsonb_agg(jsonb_build_object('customer_id', a.customer_id, 'name', a.normalized_name)) from customer_aliases a), '[]'),
    'txns', coalesce((select jsonb_agg(to_jsonb(txn) order by txn.txn_date, txn.id) from txn), '[]'),
    'fee_tolerance', coalesce((select (value #>> '{}')::int from app_settings where key = 'recon_fee_tolerance'), 1000)
  ) into v;
  return v;
end $$;

-- ── 会計の月次: 取り消した入金（金額0で残した行）を一覧に出さない。ほかは変えない ──
create or replace function public.staff_recon_month(p_staff_key text, p_month text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_from date; v_to date;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if p_month !~ '^\d{4}-\d{2}$' then raise exception '月は YYYY-MM'; end if;
  v_from := (p_month || '-01')::date; v_to := (v_from + interval '1 month - 1 day')::date;
  return jsonb_build_object(
    'month', p_month,
    'paid', coalesce((select jsonb_agg(jsonb_build_object(
              'doc_number', d.doc_number, 'customer_code', c.code, 'customer_name', coalesce(c.name, d.partner_name),
              'department', coalesce(d.department, c.department, 'gibier'), 'invoice_total', d.total_amount,
              'paid_date', p.paid_date, 'amount', p.amount, 'fee', p.fee_amount, 'method', p.match_method,
              'bank_date', b.txn_date, 'bank_amount', b.amount_in) order by p.paid_date, d.doc_number)
            from payments p join documents d on d.id = p.document_id left join customers c on c.id = d.customer_id
            left join bank_transactions b on b.id = p.bank_transaction_id
           where p.paid_date between v_from and v_to and p.amount + coalesce(p.fee_amount,0) > 0), '[]'),
    'unpaid', staff_unpaid_list(p_staff_key, v_to),
    'summary', coalesce((select jsonb_agg(s order by s->>'department') from (
              select jsonb_build_object('department', dep,
                       'sales', coalesce(sum(sales),0), 'received', coalesce(sum(received),0), 'fee', coalesce(sum(fee),0)) s, dep
                from (select coalesce(d.department, c.department, 'gibier') dep, d.total_amount sales, 0 received, 0 fee
                        from documents d left join customers c on c.id = d.customer_id
                       where d.doc_type = '請求書' and d.status = '発行済' and d.issue_date between v_from and v_to
                      union all
                      select coalesce(d.department, c.department, 'gibier'), 0, p.amount, p.fee_amount
                        from payments p join documents d on d.id = p.document_id left join customers c on c.id = d.customer_id
                       where p.paid_date between v_from and v_to) u group by dep) z), '[]'));
end $$;
