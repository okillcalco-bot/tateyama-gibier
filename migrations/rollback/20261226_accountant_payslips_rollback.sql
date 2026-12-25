-- 20261226_accountant_payslips.sql を戻す（リンクはすべて使えなくなる。給与データには触れない）
drop function if exists public.accountant_payslips(text, text, text);
drop function if exists public.admin_accountant_payslip_link(text, text);
drop function if exists public.payroll_month_issued(text, date);
drop table if exists public.accountant_payslip_links;
