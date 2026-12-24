-- 食べた人の声: 承認前の声を読む・公開や却下を切り替えるのは、スタッフキーの端末だけにする（2026-12-25）
--
-- 背景: staff_voices_list('pending'/'all') と staff_voice_moderate は、公開キーだけで誰でも呼べた
--   （承認前の感想を読める・勝手に公開や却下ができる）。
-- 公開済みの一覧（p_status = 'published'）は、voices.html と aji.html がログインなしで使うので今までどおり。
--   ただしキーの無い端末には、承認したスタッフ名（moderated_by）を返さない。
-- 先に index.html の新しい版（承認の前にキーを確かめる）を本番に反映してから流す。
-- 中身はそれ以外変えない。スタッフキーで守る関数は VOLATILE（20261010 の約束）。
-- ロールバック: migrations/rollback/20261225_3_voices_staff_key_rollback.sql

create or replace function public.staff_voices_list(p_status text default 'pending', p_limit integer default 200)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public'
as $function$
declare v_st text := coalesce(nullif(btrim(p_status), ''), 'pending'); v_key boolean := staff_key_header_ok();
begin
  if v_st not in ('pending','published','rejected','all') then
    raise exception '状態の指定が不正です: %', v_st;
  end if;
  if v_st <> 'published' and not v_key then
    raise exception 'STAFF_KEY_REQUIRED: 公開前の感想はスタッフキーを入れた端末でだけ表示できます' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'at' desc)
    from (
      select jsonb_build_object(
        'id', v.id,
        'scan_code', v.scan_code,
        'individual_label', v.individual_label,
        'nickname', v.nickname, 'rating', v.rating, 'dish', v.dish, 'comment', v.comment,
        'at', to_char(v.created_at at time zone 'Asia/Tokyo','YYYY/MM/DD HH24:MI'),
        'status', case when v.deleted_at is not null then 'rejected'
                       when v.published_at is not null then 'published'
                       else 'pending' end,
        'moderated_by', case when v_key then v.moderated_by end,
        'product', coalesce((select coalesce(i.process_type, i.part_name) from inventory i
                     where i.scan_code = v.scan_code limit 1),
                   (select '🍱 ' || m.title from voice_menus m where m.id = v.menu_id))
      ) as x
      from meal_voices v
      where (v_st = 'all')
         or (v_st = 'pending'   and v.published_at is null     and v.deleted_at is null)
         or (v_st = 'published' and v.published_at is not null and v.deleted_at is null)
         or (v_st = 'rejected'  and v.deleted_at is not null)
      order by v.created_at desc
      limit greatest(1, least(coalesce(p_limit, 200), 1000))
    ) s
  ), '[]'::jsonb);
end $function$;

create or replace function public.staff_voice_moderate(p_id uuid, p_action text, p_by text default null)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to 'public'
as $function$
declare v_act text := btrim(coalesce(p_action,'')); v_n int;
begin
  if not staff_key_header_ok() then
    raise exception 'STAFF_KEY_REQUIRED: 感想の公開・却下はスタッフキーを入れた端末でだけできます' using errcode = '42501';
  end if;
  if p_id is null then raise exception '対象が指定されていません'; end if;
  if v_act not in ('publish','unpublish','reject','restore') then
    raise exception '操作の指定が不正です: %', v_act;
  end if;

  if v_act = 'publish' then
    update meal_voices set published_at = now(), published_by = nullif(btrim(coalesce(p_by,'')),''),
           deleted_at = null, moderated_at = now(), moderated_by = nullif(btrim(coalesce(p_by,'')),'')
     where id = p_id;
  elsif v_act = 'unpublish' then
    update meal_voices set published_at = null, published_by = null,
           moderated_at = now(), moderated_by = nullif(btrim(coalesce(p_by,'')),'')
     where id = p_id;
  elsif v_act = 'reject' then
    update meal_voices set deleted_at = now(), published_at = null, published_by = null,
           moderated_at = now(), moderated_by = nullif(btrim(coalesce(p_by,'')),'')
     where id = p_id;
  else
    update meal_voices set deleted_at = null, published_at = null, published_by = null,
           moderated_at = now(), moderated_by = nullif(btrim(coalesce(p_by,'')),'')
     where id = p_id;
  end if;

  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'その感想は見つかりませんでした'; end if;
  return jsonb_build_object('ok', true, 'action', v_act);
end $function$;
