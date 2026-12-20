-- Standalone test database with a stub for staff_key_ok('fixture-valid') only.
begin;
do $test$
declare
  payload jsonb := '{"event_id":"evt_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","revision":1,"date":"2025-01-02","purpose":"survey","individual_id":null,"observation_count":2,"state":"recorded"}';
  response jsonb;
begin
  set local role service_role;
  if public.ingest_field_voice(payload)->>'status' <> 'applied' then raise exception 'insert'; end if;
  if public.ingest_field_voice(payload)->>'status' <> 'duplicate' then raise exception 'retry'; end if;
  begin perform public.ingest_field_voice(payload || '{"observation_count":3}'); raise exception 'collision'; exception when invalid_parameter_value then null; end;
  begin perform public.ingest_field_voice(payload || '{"revision":3}'); raise exception 'skipped'; exception when invalid_parameter_value then null; end;
  begin perform public.ingest_field_voice(payload || '{"place":"synthetic"}'); raise exception 'leak'; exception when invalid_parameter_value then null; end;
  perform public.ingest_field_voice(payload || '{"revision":2,"state":"corrected"}');
  begin perform public.ingest_field_voice(payload); raise exception 'obsolete'; exception when invalid_parameter_value then null; end;
  set local role anon;
  begin perform 1 from field_voice.events; raise exception 'direct'; exception when insufficient_privilege then null; end;
  begin perform public.ingest_field_voice(payload); raise exception 'untrusted'; exception when insufficient_privilege then null; end;
  begin perform public.staff_field_voice_list('bad-key'); raise exception 'key'; exception when insufficient_privilege then null; end;
  response:=public.staff_field_voice_list('fixture-valid',100);
  if response is distinct from jsonb_build_array(payload || '{"revision":2,"state":"corrected"}') then raise exception 'shape'; end if;
  set local role authenticated;
  begin perform public.staff_field_voice_list(null); raise exception 'null'; exception when insufficient_privilege then null; end;
  begin perform 1 from field_voice.events; raise exception 'direct'; exception when insufficient_privilege then null; end;
  reset role;
end;
$test$;
select 'core_voice_ok';
rollback;
