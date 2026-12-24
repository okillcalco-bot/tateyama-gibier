-- HACCP の提出書類・出店の衛生記録（migrations/20261224_haccp_forms.sql）。sale_events は土台に無いので、ここで最小の形を作る
\set ON_ERROR_STOP on
create table if not exists public.sale_events (id uuid primary key default gen_random_uuid(), event_date date);
\i migrations/20261224_haccp_forms.sql
\i migrations/20261224_haccp_forms.sql
create temp table r(n text, ok boolean); grant all on r to anon;
insert into public.sale_events(id, event_date) values ('00000000-0000-0000-0000-000000000001','2026-08-29');
set role anon;
insert into public.haccp_corrective_actions(occurred_on, process, deviation) values ('2026-08-10','金属探知','試験');
insert into r select '公開キーで書けて読める・初めは下書き', count(*)=1 from public.haccp_corrective_actions where status='下書き';
insert into public.event_hygiene_logs(event_date, event_name, sale_event_id, checks) values ('2026-08-29','試験夜店市','00000000-0000-0000-0000-000000000001','{"receive":"○"}');
do $$ begin insert into public.event_hygiene_logs(event_date, event_name, sale_event_id) values ('2026-08-29','二重','00000000-0000-0000-0000-000000000001'); insert into r values ('同じ出店を二重に登録できない', false);
exception when unique_violation then insert into r values ('同じ出店を二重に登録できない', true); end $$;
update public.event_hygiene_logs set deleted_at=now() where event_name='試験夜店市';
insert into public.event_hygiene_logs(event_date, event_name, sale_event_id) values ('2026-08-29','入れ直し','00000000-0000-0000-0000-000000000001');
insert into r select '外した日は、もう一度登録できる', count(*)=2 from public.event_hygiene_logs;
do $$ begin delete from public.event_hygiene_logs; insert into r values ('行は消せない（出店）', false); exception when insufficient_privilege then insert into r values ('行は消せない（出店）', true); end $$;
do $$ begin delete from public.haccp_corrective_actions; insert into r values ('行は消せない（改善措置）', false); exception when insufficient_privilege then insert into r values ('行は消せない（改善措置）', true); end $$;
do $$ begin insert into public.haccp_corrective_actions(occurred_on, process, deviation, status) values ('2026-08-10','x','y','済'); insert into r values ('状態は下書きか確定だけ', false); exception when check_violation then insert into r values ('状態は下書きか確定だけ', true); end $$;
reset role;
select case when ok then '  ok ' else '  NG ' end || n from r;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from r;
