-- Additive. Never derive measurements from price grades.
alter table public.individuals add column if not exists backfat_mm numeric
  check (backfat_mm between 0 and 200 and backfat_mm = round(backfat_mm,1));

-- Curated regional records. Only publish text cleared for display, no exact sites.
create table if not exists public.satoyama_records (
  id bigint generated always as identity primary key,
  city text not null, area text, observed_on date not null,
  habitat text not null, species_name text not null, source_name text not null,
  published boolean not null default false
);
create table if not exists public.satoyama_projects (
  id bigint generated always as identity primary key,
  title text not null, activity text not null, report_date date not null,
  participation_url text check (participation_url like 'https://%'),
  published boolean not null default false
);
create table if not exists public.satoyama_ledger (
  reference text primary key,
  project_id bigint not null references public.satoyama_projects(id),
  individual_id uuid references public.individuals(id),
  entry_date date not null, amount_yen integer not null check(amount_yen>0),
  kind text not null check(kind in ('積立','支援入金','支出')),
  confirmed boolean not null default false
);
alter table public.satoyama_records enable row level security;
alter table public.satoyama_projects enable row level security;
alter table public.satoyama_ledger enable row level security;
revoke all on public.satoyama_ledger,public.satoyama_projects,public.satoyama_records from public,anon,authenticated;

create or replace function public.satoyama_summary(p_label text default null)
returns jsonb language sql stable security definer set search_path='' as $fn$
with clock as (select (now() at time zone 'Asia/Tokyo')::date as today),
animal as (
 select i.id,i.capture_city,i.capture_area,i.backfat_mm,i.species
 from public.individuals i
 where i.deleted_at is null and i.label_id=p_label and p_label is not null
 and (public.story_get_individual(p_label,null)#>>'{individual,label}')=p_label
 and (select count(*) from public.individuals x where x.label_id=p_label and x.deleted_at is null)=1
), months as (
 select to_char(i.capture_date,'YYYY-MM') as month,count(*) as total,
 count(i.backfat_mm) as measured,
 case when count(i.backfat_mm)>=5 then percentile_cont(0.5) within group(order by i.backfat_mm) end as mm
 from public.individuals i,clock c
 where i.species='イノシシ' and i.deleted_at is null and i.capture_date between
 date_trunc('month',c.today)-interval '12 months' and c.today group by 1
), records as (
 select r.habitat,r.species_name,r.source_name,r.observed_on,
 case when r.area is null then '市内' else '同地区' end as scope
 from public.satoyama_records r join animal a on a.capture_city=r.city
 and (r.area is null or r.area=a.capture_area)
 where r.published and r.city<>'' and (r.area is null or r.area<>'')
 order by (r.area is not null) desc,r.observed_on desc limit 3
), projects as (
 select p.title,p.activity,p.report_date,p.participation_url,
 coalesce(sum(l.amount_yen) filter(where l.kind='積立'),0) as reserve,
 coalesce(sum(l.amount_yen) filter(where l.kind='支援入金'),0) as received,
 coalesce(sum(l.amount_yen) filter(where l.kind='支出'),0) as spent,
 coalesce(sum(l.amount_yen) filter(where l.kind='積立' and l.individual_id=(select id from animal)),0) as linked
 from public.satoyama_projects p left join public.satoyama_ledger l
 on l.project_id=p.id and l.confirmed and l.entry_date<=p.report_date
 where p.published and p.report_date<=(select today from clock)
 group by p.id order by p.report_date desc limit 10
)
select jsonb_build_object(
 'month',to_char((select today from clock),'YYYY-MM'),
 'mm',(select backfat_mm from animal where species='イノシシ'),
 'months',(select jsonb_agg(m order by m.month desc) from months m),
 'records',(select jsonb_agg(r) from records r),
 'projects',(select jsonb_agg(p) from projects p))
$fn$;
revoke all on function public.satoyama_summary(text) from public;
grant execute on function public.satoyama_summary(text) to anon,authenticated;
