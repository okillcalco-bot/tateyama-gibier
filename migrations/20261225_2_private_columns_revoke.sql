-- スタッフ台帳の賃金・電話・入社日などの列を、ブラウザ用の鍵（anon）から外す（2026-12-25）
--
-- ⚠️ 適用タイミングに注意 ⚠️  手順は docs/private-columns-runbook.md
--   20261225_1_staff_private_rpc.sql を適用し、index.html / punch.html の新しい版が本番に出て、
--   スタッフ管理・打刻の画面を確かめてから流す。先に流すと、スタッフ管理の一覧と打刻の休憩の初期値が動かなくなる。
--   捕獲者台帳の同じ手順は 20261108_hunters_private_columns_revoke.sql（未適用だった。あわせて流す）。
--
-- 残すもの: 氏名・色・役割・在籍・休憩の初期値・止めさし対象（名前ボタンや打刻で、キーの無い端末が使う）
--   書き込みは休憩の初期値だけ（打刻の画面が使う）。登録・変更は staff_member_save（スタッフキー）。
-- 今後 staff に足す列は、明示的に付けない限り anon から見えない。
-- ALCO OS（ログイン済み authenticated）の権限は変えない。給与計算（admin_payroll_list 等）は定義者権限なので影響なし。
-- ロールバック: migrations/rollback/20261225_2_private_columns_revoke_rollback.sql

revoke all on public.staff from anon;
grant select (id, name, color, role, is_active, default_break_min, stopkill_eligible, created_at, deleted_at) on public.staff to anon;
grant update (default_break_min) on public.staff to anon;
-- 捕獲者の行の削除（RLS にも削除の許可は無いが、権限そのものも外しておく）
revoke delete, truncate, references, trigger on public.hunters from anon;

comment on table public.staff is
  'スタッフ台帳。賃金・電話・入社日・保険・通勤・メモは anon から見えない（2026-12-25）。スタッフキーの端末は staff_members_private / staff_member_save を使う';

-- 定期実行・ほかの関数の中だけで使う関数を、公開キーから直接呼べないようにする（画面からの呼び出しは0件）
--   apply_fixed_schedule*: 所定勤務の自動入力 ／ security_retention_purge: 古い記録の整理（どちらも pg_cron が postgres 権限で呼ぶ）
--   _rl_hit: 回数制限の記録。外から呼べると、他の人の操作を「回数オーバー」にできる
--   ※ mail_import_outlet_day（道の駅の売上メールの取込）と get_capture_form_by_token（ALCO OS の捕獲票）は、
--     公開キーで外から呼ばれているので外さない（#393 の当初案では外すことになっていた）
revoke execute on function public.apply_fixed_schedule(date, date) from public, anon;
revoke execute on function public.apply_fixed_schedule_prev_month() from public, anon;
revoke execute on function public.security_retention_purge() from public, anon;
revoke execute on function public._rl_hit(text, integer, integer) from public, anon;
