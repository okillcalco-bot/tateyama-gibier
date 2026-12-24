-- 業務日誌「特筆事項」の一言を日ごとに残す（追加のみ）
--
-- 2026-12-16 沖「業務日誌の特記事項にはジビエセンターに関わることを書きたい。僕が毎日報告すればいい（出退勤で書けるようにするとか）」
--   これまで: 市役所へ出す月次業務報告書の「1業務日誌」の特筆事項は、生成時に空欄で出ていた。
--   これから: 退勤時（punch.html）または業務アプリ（書類・帳票 → 市役所提出）で一言書くと、この表に1行ずつ残り、
--             報告書の生成時に、アプリの記録から自動で書ける事柄（市役所MTG・放射能検査・産廃搬出・施設チェック要改善）と並べて転記する。
--
--   ・1日に何行でも書ける（書いた人・書いた時刻つき）。直すときは消して書き直す（消した行は deleted_at を入れて残す）。
--   ・ほかの表と同じく、現場の端末から anon キーで読み書きする（city_report_inputs と同じ扱い）。

create table if not exists public.daily_report_notes (
  id          uuid primary key default gen_random_uuid(),
  note_date   date not null,
  note        text not null check (length(btrim(note)) > 0),
  author      text,
  source      text not null default '業務アプリ',   -- 退勤 / 業務アプリ
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists daily_report_notes_date_idx on public.daily_report_notes (note_date) where deleted_at is null;

alter table public.daily_report_notes enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'daily_report_notes' and policyname = 'allow_all') then
    create policy allow_all on public.daily_report_notes for all using (true) with check (true);
  end if;
end $$;
grant select, insert, update on public.daily_report_notes to anon, authenticated;
