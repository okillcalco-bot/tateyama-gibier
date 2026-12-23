-- One voice report, one immutable summary per revision. No ledger, names,
-- dates of birth, raw text, media or site coordinates in the staff view.
-- Keep field_voice out of exposed API schemas and Realtime.
create schema if not exists field_voice;
revoke all on schema field_voice from public, anon, authenticated, service_role;
grant usage on schema field_voice to anon, authenticated, service_role;
create table if not exists field_voice.events (
 event_id text not null check(event_id ~ '^evt_[0-9a-f]{32}$'),
 revision integer not null check(revision between 1 and 99999999),
 observed date not null,
 purpose text not null check(purpose in ('hunting','control','dispatch','sport','survey')),
 individual_id text check(individual_id is null or individual_id ~ '^TGC-[0-9]{2}-[A-Zァ-ヶ]{1,4}[0-9]{3,5}$'),
 observation_count integer not null check(observation_count between 0 and 256),
 state text not null check(state in ('recorded','held','corrected')),
 received_at timestamptz not null default clock_timestamp(),
 primary key(event_id,revision)
);
alter table field_voice.events enable row level security;
revoke all on field_voice.events from public, anon, authenticated, service_role;
grant select, insert on field_voice.events to service_role;
do $p$ begin
 if not exists (select 1 from pg_policies where schemaname='field_voice' and policyname='field_voice_service_read') then
  create policy field_voice_service_read on field_voice.events for select to service_role using(true); end if;
 if not exists (select 1 from pg_policies where schemaname='field_voice' and policyname='field_voice_service_write') then
  create policy field_voice_service_write on field_voice.events for insert to service_role with check(true); end if;
end $p$;

-- Only trusted ingestion jobs can call this. No individual or inventory writes.
create or replace function public.ingest_field_voice(p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $fn$
declare
 fields constant text[] := array['event_id','revision','date','purpose','individual_id','observation_count','state'];
 k text := p_payload->>'event_id';
 r integer;
 prior field_voice.events%rowtype;
 status text := 'applied';
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or
    not (p_payload ?& fields) or p_payload - fields <> '{}'::jsonb or
    jsonb_typeof(p_payload->'event_id') <> 'string' or k !~ '^evt_[0-9a-f]{32}$' or
    jsonb_typeof(p_payload->'revision') <> 'number' or p_payload->>'revision' !~ '^[1-9][0-9]{0,7}$' or
    jsonb_typeof(p_payload->'date') <> 'string' or p_payload->>'date' !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' or
    jsonb_typeof(p_payload->'purpose') <> 'string' or
    jsonb_typeof(p_payload->'individual_id') not in ('string','null') or
    jsonb_typeof(p_payload->'observation_count') <> 'number' or
    p_payload->>'observation_count' !~ '^(0|[1-9][0-9]{0,2})$' or
    jsonb_typeof(p_payload->'state') <> 'string'
 then raise exception 'invalid field summary' using errcode='22023'; end if;
 r := (p_payload->>'revision')::integer;
 perform pg_advisory_xact_lock(hashtextextended('field_voice:'||k,0));
 select * into prior from field_voice.events where event_id=k order by revision desc limit 1;
 if prior.revision=r and
    row(prior.observed,prior.purpose,prior.individual_id,prior.observation_count,prior.state)
    is not distinct from row((p_payload->>'date')::date,p_payload->>'purpose',p_payload->>'individual_id',
                             (p_payload->>'observation_count')::int,p_payload->>'state')
 then status:='duplicate';
 elsif r = coalesce(prior.revision,0)+1 then
    insert into field_voice.events(event_id,revision,observed,purpose,individual_id,observation_count,state)
    values(k,r,(p_payload->>'date')::date,p_payload->>'purpose',p_payload->>'individual_id',
           (p_payload->>'observation_count')::int,p_payload->>'state');
 else raise exception 'field revision conflict' using errcode='22023'; end if;
 return jsonb_build_object('event_id',k,'revision',r,'status',status);
end;
$fn$;
revoke all on function public.ingest_field_voice(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.ingest_field_voice(jsonb) to service_role;

-- The existing staff-key gate is checked on the server. The definer stays
-- outside public, with no dynamic query and no access to the private ledger.
-- volatile（2026-12-23）: staff_key_ok が照合のたびに auth_attempts へ書くため。stable にすると API が読取り専用で
-- 呼び、正しいキーでも毎回「cannot execute INSERT in a read-only transaction」で失敗する。
create or replace function field_voice.staff_summaries(p_staff_key text, p_limit integer)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $fn$
declare result jsonb;
begin
 if nullif(btrim(p_staff_key),'') is null or not coalesce(public.staff_key_ok(p_staff_key),false)
 then raise exception 'staff authorization required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(x)-'received_at' order by x.received_at desc,x.event_id),'[]'::jsonb)
 into result from (
   select * from (
     select distinct on (event_id) event_id,revision,observed as date,purpose,individual_id,
       observation_count,state,received_at from field_voice.events order by event_id,revision desc
   ) latest order by received_at desc,event_id limit least(50,greatest(1,coalesce(p_limit,50)))
 ) x;
 return result;
end;
$fn$;
revoke all on function field_voice.staff_summaries(text,integer) from public,anon,authenticated,service_role;
grant execute on function field_voice.staff_summaries(text,integer) to anon, authenticated;
create or replace function public.staff_field_voice_list(p_staff_key text, p_limit integer default 50)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select field_voice.staff_summaries(p_staff_key,p_limit) $$;
revoke all on function public.staff_field_voice_list(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.staff_field_voice_list(text,integer) to anon, authenticated;
