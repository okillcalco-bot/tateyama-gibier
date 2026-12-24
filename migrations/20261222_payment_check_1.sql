-- 入金チェック（paycheck.html）1/3: Misoca の請求書を入れる表と、入金の確定・紙の通帳での確認（2026-12-22 沖）
--   きっかけ: 入金は通帳データに入っているのに、請求書側の「入金済」が9枚しか付いていなかった。パートさんが画面で照合できるようにする。
--   Misoca の請求書は個人のお客さんの名前を含むので、公開キーで読める documents には入れない。
--   この表は RLS を有効にして許可を1つも付けない（下のスタッフキー付きの関数だけが読み書きする）。未入金・督促・会計の月次には混ぜない。
--   追加のみ。既存の表の列・行は変えない。
create table if not exists public.misoca_invoices (
  id uuid primary key default gen_random_uuid(),
  doc_number text not null unique,
  issue_date date not null,
  due_date date,
  subject text,
  partner_name text not null,
  customer_id uuid references public.customers(id),
  total_amount integer not null check (total_amount >= 0),
  billed boolean not null default true,        -- Misoca の「請求済」
  paid_flag boolean not null default false,    -- Misoca の「入金済」（入金日は CSV に無い）
  memo text,
  same_as text,                                -- 今のシステムにも同じ請求書があるときの番号（二重に数えない）
  check_state text check (check_state in ('bank','passbook','not_found','ask')),
  paid_date date,
  paid_amount integer,
  bank_transaction_id uuid references public.bank_transactions(id),
  check_note text,
  checked_by text,
  checked_at timestamptz,
  imported_at timestamptz not null default now()
);
create index if not exists misoca_invoices_txn_idx on public.misoca_invoices(bank_transaction_id);
create index if not exists misoca_invoices_date_idx on public.misoca_invoices(issue_date);
alter table public.misoca_invoices enable row level security;
revoke all on public.misoca_invoices from public, anon, authenticated;

-- ── 通帳の入金1件を、請求書（今のシステム・Misoca を混ぜてよい）に当てて確定する ──
-- p_items: [{src:'doc'|'misoca', id, amount, fee}]。金額の合計が入金額と一致しないと確定しない
create or replace function public.staff_paycheck_confirm(p_staff_key text, p_txn uuid, p_items jsonb, p_by text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare t record; a record; m record; v_remain int; v_sum int := 0; v_docs uuid[] := '{}'; v_mis uuid[] := '{}'; v_cust uuid[]; v_nums text[] := '{}'; v_dep text;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if coalesce(btrim(p_by),'') = '' then raise exception '確認した人を選んでください'; end if;
  select b.*, x.department acc_dep into t from bank_transactions b left join bank_accounts x on x.id = b.account_id where b.id = p_txn for update of b;
  if not found or t.amount_in <= 0 then raise exception '入金の明細が見つかりません'; end if;
  if exists (select 1 from payments where bank_transaction_id = p_txn) or exists (select 1 from misoca_invoices where bank_transaction_id = p_txn) then
    return jsonb_build_object('ok', false, 'reason', 'この入金は、もう確認済みです');
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception '請求書を選んでください'; end if;
  for a in select x->>'src' src, (x->>'id')::uuid id, (x->>'amount')::int amt, coalesce((x->>'fee')::int,0) fee from jsonb_array_elements(p_items) x order by x->>'id' loop
    if a.amt <= 0 or a.fee < 0 or a.fee > 1000 then raise exception '金額が正しくありません（手数料の差は1,000円まで）'; end if;
    if a.src = 'doc' then
      select d.doc_number, d.customer_id, coalesce(d.total_amount,0) - coalesce((select sum(amount + coalesce(fee_amount,0)) from payments where document_id = d.id),0) remain
        into m from documents d where d.id = a.id and d.doc_type = '請求書' and d.status = '発行済' for update of d;
      if not found then raise exception '発行済の請求書ではありません'; end if;
      if a.amt + a.fee <> m.remain then raise exception '% の残り % 円と合いません', m.doc_number, m.remain; end if;
      insert into payments (document_id, paid_date, amount, method, note, bank_transaction_id, fee_amount, match_method, match_rule, confidence, matched_at, matched_by)
      values (a.id, t.txn_date, a.amt, '振込', '銀行明細 ' || t.txn_date, p_txn, a.fee, 'manual', 'paycheck', 1, now(), p_by);
      perform _recon_refresh_status(a.id);
      v_docs := v_docs || a.id;
    elsif a.src = 'misoca' then
      select * into m from misoca_invoices where id = a.id for update;
      if not found then raise exception 'Misoca の請求書が見つかりません'; end if;
      if m.bank_transaction_id is not null or m.paid_date is not null or m.same_as is not null then raise exception '% は、もう確認済みです', m.doc_number; end if;
      if a.amt + a.fee <> m.total_amount then raise exception '% の金額 % 円と合いません', m.doc_number, m.total_amount; end if;
      update misoca_invoices set check_state = 'bank', paid_date = t.txn_date, paid_amount = a.amt, bank_transaction_id = p_txn,
        check_note = case when a.fee > 0 then '手数料差 ' || a.fee || '円' end, checked_by = p_by, checked_at = now() where id = a.id;
      v_mis := v_mis || a.id;
    else raise exception '請求書の種類が分かりません'; end if;
    if m.customer_id is not null and not (m.customer_id = any(coalesce(v_cust,'{}'))) then v_cust := coalesce(v_cust,'{}') || m.customer_id; end if;
    v_nums := v_nums || m.doc_number; v_sum := v_sum + a.amt;
  end loop;
  if v_sum <> t.amount_in then raise exception '入金 % 円と、選んだ請求書の合計 % 円が合いません', t.amount_in, v_sum; end if;
  -- Misoca だけに当てた入金は payments に残らないので、会計の「未消込」に残らないよう科目を付ける
  if array_length(v_docs,1) is null then
    v_dep := case when coalesce(t.acc_dep,'gibier') = 'gibier' then 'income.sales_gibier' else 'income.sales_other' end;
    insert into finance_classifications (kind, txn_id, category_code, memo, classified_by) values ('bank', p_txn, v_dep, 'Misoca ' || array_to_string(v_nums,'・'), p_by)
    on conflict (kind, txn_id) do update set category_code = excluded.category_code, memo = excluded.memo, classified_by = excluded.classified_by, classified_at = now();
  end if;
  -- 振込名義 → 取引先 を覚える（次から「前にも同じ組み合わせ」と出せる）
  if array_length(v_cust,1) = 1 and length(btrim(coalesce(t.description,''))) >= 2 then
    insert into customer_aliases (customer_id, normalized_name, source, created_by) values (v_cust[1], btrim(t.description), 'confirm', p_by) on conflict (customer_id, normalized_name) do nothing;
  end if;
  insert into recon_events (kind, bank_transaction_id, document_ids, detail, created_by)
  values ('confirm', p_txn, v_docs, jsonb_build_object('by', 'paycheck', 'items', p_items, 'misoca', to_jsonb(v_mis), 'numbers', to_jsonb(v_nums)), p_by);
  return jsonb_build_object('ok', true, 'numbers', to_jsonb(v_nums));
end $$;

-- ── 紙の通帳で確認した（通帳データが無い時期の入金）──
create or replace function public.staff_paycheck_passbook(p_staff_key text, p_id uuid, p_date date, p_amount integer, p_by text, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare m record;
begin
  if not staff_key_ok(p_staff_key) then raise exception 'スタッフキーが違います'; end if;
  if coalesce(btrim(p_by),'') = '' then raise exception '確認した人を選んでください'; end if;
  select * into m from misoca_invoices where id = p_id for update;
  if not found then raise exception '請求書が見つかりません'; end if;
  if m.paid_date is not null then return jsonb_build_object('ok', false, 'reason', 'この請求書は、もう確認済みです'); end if;
  if p_date is null or p_date < m.issue_date - 31 or p_date > (now() at time zone 'Asia/Tokyo')::date then raise exception '入金日を確かめてください（請求日 %）', m.issue_date; end if;
  if coalesce(p_amount,0) <= 0 or p_amount > m.total_amount or m.total_amount - p_amount > 1000 then raise exception '金額が請求額 % 円と合いません。差が大きいときは「見つからない」を押して、見たことを書いてください', m.total_amount; end if;
  update misoca_invoices set check_state = 'passbook', paid_date = p_date, paid_amount = p_amount,
    check_note = nullif(concat_ws(' ', case when p_amount < m.total_amount then '手数料差 ' || (m.total_amount - p_amount) || '円' end, nullif(btrim(p_note),'')), ''), checked_by = p_by, checked_at = now() where id = p_id;
  insert into recon_events (kind, detail, created_by) values ('confirm', jsonb_build_object('by', 'passbook', 'misoca', p_id, 'number', m.doc_number, 'date', p_date, 'amount', p_amount), p_by);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.staff_paycheck_confirm(text,uuid,jsonb,text), public.staff_paycheck_passbook(text,uuid,date,integer,text,text) from public;
grant execute on function public.staff_paycheck_confirm(text,uuid,jsonb,text), public.staff_paycheck_passbook(text,uuid,date,integer,text,text) to anon, authenticated;
