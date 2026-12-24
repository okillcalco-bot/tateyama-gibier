-- 入金チェック（paycheck.html）2/3: 一覧・保留（2026-12-22 沖）
-- ── 画面に出す一式 ──
create or replace function public.staff_paycheck_snapshot(p_staff_key text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  return jsonb_build_object(
    'bank_from', (select min(txn_date) from bank_transactions), 'bank_to', (select max(txn_date) from bank_transactions),
    -- まだ請求書に当てていない入金（科目を付けたものは除く）。memo が「確認待ち: 」で始まるものは保留
    'txns', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'date', b.txn_date, 'name', b.description, 'amount', b.amount_in, 'account', a.label, 'memo', c.memo, 'by', c.classified_by) order by b.txn_date, b.row_no)
      from bank_transactions b left join bank_accounts a on a.id = b.account_id left join finance_classifications c on c.kind = 'bank' and c.txn_id = b.id
      where b.amount_in > 0 and c.category_code is null and not exists (select 1 from payments p where p.bank_transaction_id = b.id)
        and not exists (select 1 from misoca_invoices m where m.bank_transaction_id = b.id)), '[]'),
    'docs', coalesce((select jsonb_agg(x order by x->>'issue_date') from (
      select jsonb_build_object('src', 'doc', 'id', d.id, 'number', d.doc_number, 'customer_id', d.customer_id, 'name', coalesce(d.partner_name, c.name), 'kana', c.kana, 'extra', nullif(concat_ws(' ', c.company1, c.contact_name), ''),
        'issue_date', d.issue_date, 'due_date', d.due_date, 'subject', d.subject, 'remain', coalesce(d.total_amount,0) - coalesce(p.paid,0)) x
      from documents d left join customers c on c.id = d.customer_id left join (select document_id, sum(amount + coalesce(fee_amount,0)) paid from payments group by 1) p on p.document_id = d.id
      where d.doc_type = '請求書' and d.status = '発行済' and coalesce(d.total_amount,0) - coalesce(p.paid,0) > 0) s), '[]'),
    'misoca', coalesce((select jsonb_agg(jsonb_build_object('src', 'misoca', 'id', m.id, 'number', m.doc_number, 'customer_id', m.customer_id, 'name', m.partner_name, 'kana', c.kana, 'extra', nullif(concat_ws(' ', c.company1, c.contact_name), ''),
        'issue_date', m.issue_date, 'due_date', m.due_date, 'subject', m.subject, 'remain', m.total_amount, 'paid_flag', m.paid_flag, 'billed', m.billed, 'memo', m.memo, 'state', m.check_state, 'note', m.check_note, 'by', m.checked_by) order by m.issue_date, m.doc_number)
      from misoca_invoices m left join customers c on c.id = m.customer_id where m.paid_date is null and m.same_as is null), '[]'),
    -- 前に確かめた「振込名義と取引先」の組み合わせ
    'aliases', coalesce((select jsonb_agg(jsonb_build_object('customer_id', customer_id, 'name', normalized_name)) from customer_aliases), '[]'),
    'done', coalesce((select jsonb_agg(y order by y->>'at' desc) from (
      select jsonb_build_object('kind', 'bank', 'txn', b.id, 'date', b.txn_date, 'name', b.description, 'amount', b.amount_in, 'at', max(z.at), 'by', max(z.by), 'numbers', jsonb_agg(z.num order by z.num), 'to', max(z.nm)) y
        from bank_transactions b join (
          select p.bank_transaction_id t, d.doc_number num, coalesce(d.partner_name, c.name) nm, coalesce(p.matched_at, p.created_at) at, p.matched_by by from payments p join documents d on d.id = p.document_id left join customers c on c.id = d.customer_id where p.bank_transaction_id is not null
          union all select m.bank_transaction_id, m.doc_number, m.partner_name, m.checked_at, m.checked_by from misoca_invoices m where m.bank_transaction_id is not null) z on z.t = b.id
        group by b.id
      union all select jsonb_build_object('kind', 'passbook', 'id', m.id, 'date', m.paid_date, 'name', '（紙の通帳）', 'amount', m.paid_amount, 'at', m.checked_at, 'by', m.checked_by, 'numbers', jsonb_build_array(m.doc_number), 'to', m.partner_name) from misoca_invoices m where m.check_state = 'passbook'
      union all select jsonb_build_object('kind', 'other', 'txn', b.id, 'date', b.txn_date, 'name', b.description, 'amount', b.amount_in, 'at', c.classified_at, 'by', c.classified_by, 'numbers', '[]'::jsonb, 'to', coalesce(c.memo, t.name))
        from finance_classifications c join bank_transactions b on b.id = c.txn_id left join account_titles t on t.code = c.category_code
        where c.kind = 'bank' and c.category_code is not null and b.amount_in > 0 and not exists (select 1 from misoca_invoices m where m.bank_transaction_id = b.id)) q), '[]'));
end $$;

-- ── 請求書ではない入金・保留・保留の解除 ──
-- p_what: 'other'（科目を付ける）/ 'ask'（責任者に聞く）/ 'clear'（保留をやめる）/ 'not_found'（紙の通帳に無い。Misoca だけ）
create or replace function public.staff_paycheck_mark(p_staff_key text, p_src text, p_id uuid, p_what text, p_note text, p_by text, p_category text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if coalesce(btrim(p_by),'') = '' then raise exception '確認した人を選んでください'; end if;
  if p_src = 'txn' then
    if not exists (select 1 from bank_transactions where id = p_id and amount_in > 0) then raise exception '入金の明細が見つかりません'; end if;
    if exists (select 1 from payments where bank_transaction_id = p_id) or exists (select 1 from misoca_invoices where bank_transaction_id = p_id) then return jsonb_build_object('ok', false, 'reason', 'この入金は、もう確認済みです'); end if;
    if p_what = 'other' and not exists (select 1 from account_titles where code = p_category and kind in ('income','other') and is_active) then raise exception '入金の種類を選んでください'; end if;
    if p_what not in ('other','ask','clear') then raise exception '操作が分かりません'; end if;
    insert into finance_classifications (kind, txn_id, category_code, memo, classified_by)
    values ('bank', p_id, case when p_what = 'other' then p_category end, case p_what when 'ask' then '確認待ち: ' || coalesce(nullif(btrim(p_note),''),'（内容なし）') when 'other' then nullif(btrim(p_note),'') end, p_by)
    on conflict (kind, txn_id) do update set category_code = excluded.category_code, memo = excluded.memo, classified_by = excluded.classified_by, classified_at = now();
    insert into finance_events (kind, ref_id, detail, created_by) values ('classify', p_id, jsonb_build_object('kind', 'bank', 'category', p_category, 'by', 'paycheck', 'what', p_what), p_by);
  elsif p_src = 'misoca' then
    if p_what not in ('ask','not_found','clear') then raise exception '操作が分かりません'; end if;
    update misoca_invoices set check_state = case when p_what <> 'clear' then p_what end, check_note = case when p_what <> 'clear' then nullif(btrim(p_note),'') end, checked_by = p_by, checked_at = now() where id = p_id and paid_date is null;
    if not found then return jsonb_build_object('ok', false, 'reason', 'この請求書は、もう確認済みです'); end if;
  else raise exception '対象が分かりません'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.staff_paycheck_snapshot(text), public.staff_paycheck_mark(text,text,uuid,text,text,text,text) from public;
grant execute on function public.staff_paycheck_snapshot(text), public.staff_paycheck_mark(text,text,uuid,text,text,text,text) to anon, authenticated;
