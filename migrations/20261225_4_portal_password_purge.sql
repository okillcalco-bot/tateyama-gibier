-- 顧客台帳に平文のまま残っている注文ページの旧パスワードを空にする（2026-12-25）
--
-- 実測（2026-12-24）: customers.portal_password に 718件。読む関数・画面は 0（ログインは customer_secrets の bcrypt で照合）。
--   customers の読み取りはスタッフキー必須なので、公開キーだけでは読めない。ただしキーのある端末・CSV・バックアップには平文が出る。
-- 列は残す（古い画面が参照しても落ちないように）。customer_secrets には触らないので、お客様は今のパスワードのままログインできる。
-- ⚠ 値は戻せない（平文を別の表へ退避しない）。戻す必要があれば Supabase の時点復元を使う。
update public.customers set portal_password = null where portal_password is not null;
comment on column public.customers.portal_password is
  '使わない（2026-12-25 に空にした）。注文ページのパスワードは customer_secrets に bcrypt で持つ。列は互換のため残す';
