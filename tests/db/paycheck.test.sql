-- 入金チェック（paycheck.html）のDB関数のテスト（手元の使い捨てDB・架空データのみ）。bash tests/db/run.sh tests/db/paycheck.test.sql
create temp table _t (n serial, name text, ok boolean, got text);
create or replace function pg_temp.chk(p_name text, p_ok boolean, p_got text default null) returns void language sql as $$ insert into _t (name, ok, got) values (p_name, coalesce(p_ok, false), p_got) $$;
create or replace function pg_temp.err(p_sql text) returns text language plpgsql as $$ begin execute p_sql; return null; exception when others then return sqlerrm; end $$;
do $t$
declare r jsonb; s jsonb; k text := 'TEST-staff-key'; c1 uuid := gen_random_uuid(); d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid(); acc uuid;
  m1 uuid; m2 uuid; m3 uuid; m4 uuid; t1 uuid; t2 uuid; t3 uuid; t4 uuid; t5 uuid;
begin
  insert into customers (id, code, name, kana, company1) values (c1, 'CT1', '架空食堂', 'ｶｸｳ', '架空フーズ');
  insert into documents (id, doc_type, doc_number, customer_id, partner_name, issue_date, total_amount, status, billing_status) values
    (d1,'請求書','INV-T-1',c1,'架空食堂','2026-10-06',12000,'発行済','未入金'), (d2,'請求書','INV-T-2',c1,'架空食堂','2026-11-06',5000,'発行済','未入金');
  acc := (staff_account_set(k, '{"bank_name":"テスト銀行","account_no":"1","label":"テスト口座","department":"gibier"}')->>'id')::uuid;
  perform staff_bank_import(k,acc,'t.csv','[{"row_no":1,"txn_date":"2026-10-30","description":"タロウ","amount_in":12000,"balance":1},{"row_no":2,"txn_date":"2026-10-31","description":"ハナコ","amount_in":7000,"balance":2},{"row_no":3,"txn_date":"2026-11-30","description":"タロウ","amount_in":8000,"balance":3},{"row_no":4,"txn_date":"2026-12-01","description":"リソク","amount_in":10,"balance":4},{"row_no":5,"txn_date":"2026-12-02","description":"ナゾ","amount_in":999,"balance":5}]',true);
  select id into t1 from bank_transactions where amount_in=12000; select id into t2 from bank_transactions where amount_in=7000; select id into t3 from bank_transactions where amount_in=8000; select id into t4 from bank_transactions where amount_in=10; select id into t5 from bank_transactions where amount_in=999;
  insert into misoca_invoices (doc_number,issue_date,partner_name,customer_id,total_amount,paid_flag) values ('20261001-001','2026-10-01','個人さん',null,7000,false) returning id into m1;
  insert into misoca_invoices (doc_number,issue_date,partner_name,customer_id,total_amount) values ('20261105-001','2026-11-05','架空食堂',c1,3000) returning id into m2;
  insert into misoca_invoices (doc_number,issue_date,partner_name,total_amount) values ('20260301-001','2026-03-01','昔の客',20000) returning id into m3;
  insert into misoca_invoices (doc_number,issue_date,partner_name,total_amount,same_as) values ('20261006-009','2026-10-06','架空食堂',12000,'INV-T-1') returning id into m4;

  perform pg_temp.chk('公開キーでは表を読めない', pg_temp.err('set local role anon; select count(*) from misoca_invoices') ~ 'permission denied'); reset role;
  perform pg_temp.chk('公開キーでは表に書けない', pg_temp.err('set local role anon; delete from misoca_invoices') ~ 'permission denied'); reset role;
  perform pg_temp.chk('キーが違えば一覧を読めない', pg_temp.err('select staff_paycheck_snapshot(''x'')') ~ 'スタッフキー');
  s := staff_paycheck_snapshot(k);
  perform pg_temp.chk('一覧: 入金5・請求書2・Misoca3（二重の1枚は出さない）', jsonb_array_length(s->'txns')=5 and jsonb_array_length(s->'docs')=2 and jsonb_array_length(s->'misoca')=3, jsonb_array_length(s->'txns')||'/'||jsonb_array_length(s->'docs')||'/'||jsonb_array_length(s->'misoca'));
  perform pg_temp.chk('一覧: 会社名も出る（名義と見比べる）', s->'docs'->0->>'extra' = '架空フーズ', s->'docs'->0->>'extra');

  perform pg_temp.chk('金額が合わないと確定しない', pg_temp.err(format('select staff_paycheck_confirm(%L,%L,%L,%L)',k,t1,jsonb_build_array(jsonb_build_object('src','doc','id',d2,'amount',5000)),'花子')) ~ '合いません');
  perform pg_temp.chk('…payments も残らない（途中で止まっても元のまま）', (select count(*) from payments)=0);
  perform pg_temp.chk('確認した人が無いと確定しない', pg_temp.err(format('select staff_paycheck_confirm(%L,%L,%L,%L)',k,t1,jsonb_build_array(jsonb_build_object('src','doc','id',d1,'amount',12000)),'')) ~ '確認した人');
  perform pg_temp.chk('二重の Misoca には当てられない', pg_temp.err(format('select staff_paycheck_confirm(%L,%L,%L,%L)',k,t1,jsonb_build_array(jsonb_build_object('src','misoca','id',m4,'amount',12000)),'花子')) ~ '確認済み');
  r := staff_paycheck_confirm(k,t1,jsonb_build_array(jsonb_build_object('src','doc','id',d1,'amount',12000)),'花子');
  perform pg_temp.chk('今の請求書 → 入金済・日付は通帳の日・確認者が残る', (r->>'ok')::boolean and (select billing_status from documents where id=d1)='入金済' and exists(select 1 from payments where document_id=d1 and paid_date='2026-10-30' and matched_by='花子'), r::text);
  perform pg_temp.chk('名義と取引先の組み合わせを覚える', exists(select 1 from customer_aliases where customer_id=c1 and normalized_name='タロウ'));
  r := staff_paycheck_confirm(k,t1,jsonb_build_array(jsonb_build_object('src','doc','id',d2,'amount',12000)),'花子');
  perform pg_temp.chk('同じ入金を2回は使えない', (r->>'ok')::boolean = false, r::text);
  r := staff_paycheck_confirm(k,t2,jsonb_build_array(jsonb_build_object('src','misoca','id',m1,'amount',7000)),'花子');
  perform pg_temp.chk('Misoca → 確認済み', (r->>'ok')::boolean and exists(select 1 from misoca_invoices where id=m1 and check_state='bank' and paid_date='2026-10-31' and bank_transaction_id=t2));
  perform pg_temp.chk('Misoca に当てた入金は、会計の未消込にも残らない', not exists(select 1 from jsonb_array_elements(staff_recon_snapshot(k)->'txns') x where x->>'id'=t2::text));
  r := staff_paycheck_confirm(k,t3,jsonb_build_array(jsonb_build_object('src','doc','id',d2,'amount',5000),jsonb_build_object('src','misoca','id',m2,'amount',3000)),'花子');
  perform pg_temp.chk('今の請求書と Misoca の合算（5,000＋3,000）', (r->>'ok')::boolean and (select billing_status from documents where id=d2)='入金済' and (select paid_amount from misoca_invoices where id=m2)=3000, r::text);

  perform pg_temp.chk('入金の種類が無い科目は断る', pg_temp.err(format('select staff_paycheck_mark(%L,''txn'',%L,''other'',null,''花子'',''expense.misc'')',k,t4)) ~ '種類');
  r := staff_paycheck_mark(k,'txn',t4,'other','預金の利息','花子','income.interest');
  perform pg_temp.chk('請求書ではない入金 → 一覧から消え、会計の未消込からも消える', (r->>'ok')::boolean and not exists(select 1 from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t4::text) and not exists(select 1 from jsonb_array_elements(staff_recon_snapshot(k)->'txns') x where x->>'id'=t4::text));
  r := staff_paycheck_mark(k,'txn',t5,'ask','誰の入金か分からない','花子');
  perform pg_temp.chk('保留は一覧に残り、理由が付く', (select x->>'memo' from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t5::text) = '確認待ち: 誰の入金か分からない');
  r := staff_paycheck_mark(k,'txn',t5,'clear',null,'花子');
  perform pg_temp.chk('保留を外せる', (select x->>'memo' from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t5::text) is null);

  perform pg_temp.chk('紙の通帳: 請求日のずっと前の日付は断る', pg_temp.err(format('select staff_paycheck_passbook(%L,%L,''2025-03-01'',20000,''花子'')',k,m3)) ~ '入金日');
  perform pg_temp.chk('紙の通帳: 金額が大きく違えば断る', pg_temp.err(format('select staff_paycheck_passbook(%L,%L,''2026-03-31'',15000,''花子'')',k,m3)) ~ '合いません');
  r := staff_paycheck_passbook(k,m3,'2026-03-31',19780,'花子');
  perform pg_temp.chk('紙の通帳: 手数料220円の差は通し、差を残す', (r->>'ok')::boolean and (select check_note from misoca_invoices where id=m3) = '手数料差 220円', (select check_note from misoca_invoices where id=m3));
  s := staff_paycheck_snapshot(k);
  perform pg_temp.chk('終わったもの: 銀行3・通帳1・その他1', (select count(*) from jsonb_array_elements(s->'done'))=5 and (select count(*) from jsonb_array_elements(s->'done') x where x->>'kind'='bank')=3, (s->'done')::text);

  -- 取消
  r := staff_paycheck_undo(k,'bank',t3,'花子');
  perform pg_temp.chk('合算の取消: 両方が未入金に戻り、行は消さず理由が残る', (r->>'ok')::boolean and (select billing_status from documents where id=d2)='未入金' and (select paid_date from misoca_invoices where id=m2) is null and exists(select 1 from payments where document_id=d2 and amount=0 and note ~ '取消（元 5000円'), (select note from payments where document_id=d2));
  perform pg_temp.chk('取り消した入金は一覧に戻る', exists(select 1 from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t3::text));
  r := staff_paycheck_confirm(k,t3,jsonb_build_array(jsonb_build_object('src','doc','id',d2,'amount',5000),jsonb_build_object('src','misoca','id',m2,'amount',3000)),'花子');
  perform pg_temp.chk('取り消したあと、もう一度確定できる', (r->>'ok')::boolean);
  r := staff_paycheck_undo(k,'bank',t2,'花子');
  perform pg_temp.chk('Misoca の取消: 科目も外れて一覧に戻る', (r->>'ok')::boolean and exists(select 1 from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t2::text and x->>'memo' is null));
  r := staff_paycheck_undo(k,'passbook',m3,'花子'); perform pg_temp.chk('紙の通帳の取消', (r->>'ok')::boolean and (select paid_date from misoca_invoices where id=m3) is null);
  r := staff_paycheck_undo(k,'other',t4,'花子'); perform pg_temp.chk('請求書ではない入金の取消', (r->>'ok')::boolean and exists(select 1 from jsonb_array_elements(staff_paycheck_snapshot(k)->'txns') x where x->>'id'=t4::text));
  r := staff_recon_undo(k,t1,'花子'); perform pg_temp.chk('会計画面の取消ボタン（staff_recon_undo）が動く', (r->>'ok')::boolean and (select billing_status from documents where id=d1)='未入金');
end $t$;
select case when ok then 'ok ' else 'NG ' end || name || case when ok then '' else '  → ' || coalesce(got,'(null)') end from _t order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from _t;
