-- HACCP の提出書類（改善措置記録表）と、出店したときの衛生の記録（2026-12-24 沖）
--
-- きっかけ: 保健所から HACCP の記録表の提出を求められた。温度・金属探知は毎日の記録（cleaning_logs・facility_check_logs）が
-- 元になるが、様式8「改善措置記録表」と、出店したときの「食品衛生自主管理ファイル」の記録表は、入れる場所が無かった。
-- 追加のみ。既存の表には触らない。消すときは deleted_at を入れる（行は消さない）。

begin;

create table if not exists public.haccp_corrective_actions (
  id           uuid primary key default gen_random_uuid(),
  occurred_on  date not null,                       -- 逸脱年月日（期間のときは始まりの日）
  occurred_to  date,                                -- 期間のときの終わりの日
  process      text not null,                       -- 工程（冷蔵・冷凍による製品の保管／金属探知／その他）
  staff_name   text,                                -- 担当者氏名
  manager_name text,                                -- 衛生管理者氏名
  deviation    text not null,                       -- 逸脱内容（どのような不良があったか）
  action       text,                                -- 措置内容（どのような改善策を講じたか）
  evaluation   text,                                -- 改善の評価（今後どうするか）
  status       text not null default '下書き' check (status in ('下書き','確定')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index if not exists haccp_corrective_actions_date_idx on public.haccp_corrective_actions (occurred_on) where deleted_at is null;

create table if not exists public.event_hygiene_logs (
  id            uuid primary key default gen_random_uuid(),
  event_date    date not null,
  event_name    text not null,
  place         text,
  open_time     text,                               -- 出店の時間（例 16:00〜20:00）
  menu          text,                               -- 提供した物
  staff_names   text,                               -- 出店した人
  sale_event_id uuid references public.sale_events(id),
  checks        jsonb not null default '{}'::jsonb, -- 点検項目 {receive:'○'|'×'|'－', …}。未記入はキーを持たない
  fridge_temp   text,                               -- 冷蔵庫内の温度（測った値。測っていなければ空）
  freezer_temp  text,
  recorder      text,                               -- 記録者名
  note          text,                               -- 特記事項（×のときは理由と対応）
  recorded_at   timestamptz,                        -- 点検を初めて記入した日時。出店の日と違えば「後日記入」と印刷する
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index if not exists event_hygiene_logs_date_idx on public.event_hygiene_logs (event_date) where deleted_at is null;
create unique index if not exists event_hygiene_logs_sale_event_idx on public.event_hygiene_logs (sale_event_id) where deleted_at is null and sale_event_id is not null;

alter table public.haccp_corrective_actions enable row level security;
alter table public.event_hygiene_logs enable row level security;
do $$
declare t text;
begin
  foreach t in array array['haccp_corrective_actions','event_hygiene_logs'] loop
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname='app_read') then
      execute format('create policy app_read on public.%I for select using (true)', t);
      execute format('create policy app_insert on public.%I for insert with check (true)', t);
      execute format('create policy app_update on public.%I for update using (true) with check (true)', t);
    end if;
  end loop;
end $$;
revoke all on public.haccp_corrective_actions, public.event_hygiene_logs from anon, authenticated;
grant select, insert, update on public.haccp_corrective_actions, public.event_hygiene_logs to anon, authenticated;

commit;
