-- El asistente del admin busca socios con rpc_find_member. Hasta ahora comparaba
-- el nombre tal cual (ILIKE), así que «Claudia Guri» no encontraba a
-- «Clàudia Guri»: al dictar por voz casi nunca sale el acento y el asistente
-- contestaba «No encuentro a ningún socio» con la socia delante.
--
-- Ahora la búsqueda no distingue acentos ni mayúsculas y compara palabra a
-- palabra (vale «Guri Clàudia» o solo «claudia»). El email se sigue buscando
-- igual que antes. Mismo nombre, mismos parámetros y mismas columnas.
create or replace function public.rpc_find_member(p_search text)
 returns table(id uuid, name text, email text, trainer_name text, has_diet boolean, has_workout boolean)
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  c_from constant text := 'áàäâãåéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÅÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ';
  c_to   constant text := 'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc';
  v_raw  text := btrim(coalesce(p_search, ''));
  v_key  text := btrim(regexp_replace(lower(translate(v_raw, c_from, c_to)), '\s+', ' ', 'g'));
  v_words text[];
begin
  if not is_admin() then raise exception 'Solo administradores pueden usar esta función'; end if;
  if v_key = '' then return; end if;
  v_words := string_to_array(v_key, ' ');

  return query
  select
    p.id, p.name, p.email,
    t.name as trainer_name,
    exists(select 1 from member_diets   md where md.member_id = p.id) as has_diet,
    exists(select 1 from member_workouts mw where mw.member_id = p.id) as has_workout
  from profiles p
  cross join lateral (select lower(translate(coalesce(p.name, ''), c_from, c_to)) as k) n
  left join trainer_members tm on tm.member_id = p.id
  left join profiles t on t.id = tm.trainer_id
  where p.role = 'member'
    and (
      strpos(n.k, v_key) > 0
      or (select bool_and(strpos(n.k, w) > 0) from unnest(v_words) w)
      or p.email ilike '%' || v_raw || '%'
    )
  order by
    (n.k = v_key) desc,            -- nombre exacto primero
    (strpos(n.k, v_key) = 1) desc, -- luego los que empiezan así
    (strpos(n.k, v_key) > 0) desc, -- luego los que lo contienen seguido
    p.name
  limit 10;
end;
$function$;
