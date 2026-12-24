-- 20261225_2_private_columns_revoke.sql を戻す
-- ⚠ 戻すと、公開キーで賃金・電話を再び読めるようになる。画面が動かないときの一時避難だけに使う。
grant select, insert, update, delete on public.staff to anon;
grant execute on function public.apply_fixed_schedule(date, date) to anon;
grant execute on function public.apply_fixed_schedule_prev_month() to anon;
grant execute on function public.security_retention_purge() to anon;
grant execute on function public._rl_hit(text, integer, integer) to anon;
