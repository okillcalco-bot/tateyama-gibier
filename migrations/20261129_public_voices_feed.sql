-- 食べた人の声の一覧（スタッフ・捕獲者に見せる共有ページ voices.html 用・2026-11-29 沖）
--   公開した声（published_at あり・deleted_at なし）だけを返す。承認待ち・却下は返さない。
--   返すのは: ニックネーム・星・料理・感想・スタンプ・日付・商品名・個体の獣種/捕獲日/捕獲地（市・地区）。
--   捕獲者名・承認したスタッフ名・scan_code 以外の識別子は返さない（s.html の公開範囲と同じ）。
--   追加のみ（既存の関数・表は変えない）。
create or replace function public.public_voices_feed(p_limit integer default 500)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(x order by x->>'at_ts' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', v.id,
      'nickname', v.nickname, 'rating', v.rating, 'dish', v.dish, 'comment', v.comment,
      'stamps', coalesce(to_jsonb(v.stamps), '[]'::jsonb),
      'at', to_char(v.created_at at time zone 'Asia/Tokyo', 'YYYY/MM/DD'),
      'at_ts', to_char(v.created_at, 'YYYY-MM-DD"T"HH24:MI:SS'),
      'scan_code', v.scan_code,
      'kind', case when v.menu_id is not null then 'menu' else 'pack' end,
      'product', coalesce((select coalesce(i.process_type, i.part_name) from inventory i
                           where i.scan_code = v.scan_code and i.deleted_at is null limit 1),
                          (select m.title from voice_menus m where m.id = v.menu_id)),
      'individual', (select jsonb_build_object(
                        'label', ind.label_id, 'species', ind.species,
                        'capture_date', to_char(ind.capture_date, 'YYYY/MM/DD'),
                        'place', trim(both ' ' from coalesce(ind.capture_city,'') || ' ' || coalesce(ind.capture_area,'')))
                     from individuals ind
                     where ind.label_id = v.individual_label and ind.deleted_at is null limit 1)
    ) as x
    from meal_voices v
    where v.published_at is not null and v.deleted_at is null
    order by v.created_at desc
    limit greatest(1, least(coalesce(p_limit, 500), 1000))
  ) s;
$$;
grant execute on function public.public_voices_feed(integer) to anon, authenticated;
