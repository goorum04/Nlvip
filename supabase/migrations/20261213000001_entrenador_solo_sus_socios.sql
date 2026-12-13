-- Cada entrenador solo ve y toca a SUS socios.
--
-- Hasta ahora el rol "entrenador" podía leer la ficha completa de todos los
-- socios (alergias, condiciones médicas, ciclo...), todos los cuestionarios,
-- los registros de comidas y las aversiones, y modificar rutinas, recetas y
-- vídeos que no eran suyos. No había ningún entrenador dado de alta, así que
-- nadie lo ha usado; se cierra antes de crear los primeros.
--
-- Regla: lo que es de un socio lo ven el propio socio, el admin y el
-- entrenador que lo tiene asignado en trainer_members. Nada cambia para el
-- admin ni para los socios.

-- ---------------------------------------------------------------------
-- 0. Copia de las reglas tal como estaban antes de este cambio
-- ---------------------------------------------------------------------
create schema if not exists nl_respaldo;
revoke all on schema nl_respaldo from public, anon, authenticated;

create table if not exists nl_respaldo.reglas_20261213 (
  id bigint generated always as identity primary key,
  tipo text not null,
  objeto text not null,
  sql text not null,
  guardado_en timestamptz not null default now()
);
revoke all on nl_respaldo.reglas_20261213 from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from nl_respaldo.reglas_20261213) then
    insert into nl_respaldo.reglas_20261213 (tipo, objeto, sql)
    select 'policy', schemaname || '.' || tablename || ' / ' || policyname,
      format('drop policy if exists %I on %I.%I;%screate policy %I on %I.%I as %s for %s to %s%s%s;',
        policyname, schemaname, tablename, E'\n',
        policyname, schemaname, tablename, lower(permissive), lower(cmd), array_to_string(roles, ', '),
        case when qual is not null then E'\n  using (' || qual || ')' else '' end,
        case when with_check is not null then E'\n  with check (' || with_check || ')' else '' end)
    from pg_policies
    where schemaname in ('public', 'storage')
    order by schemaname, tablename, cmd, policyname;

    insert into nl_respaldo.reglas_20261213 (tipo, objeto, sql)
    select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('can_access_member', 'rpc_get_member_notes_text', 'rpc_get_admin_preferences_text',
                        'rpc_add_member_note', 'rpc_list_member_notes', 'rpc_remove_member_note',
                        'rpc_add_admin_preference', 'rpc_list_admin_preferences', 'rpc_remove_admin_preference',
                        'start_conversation');

    insert into nl_respaldo.reglas_20261213 (tipo, objeto, sql)
    select 'view', 'public.public_profiles',
      'create or replace view public.public_profiles with (security_invoker = false) as ' ||
      pg_get_viewdef('public.public_profiles'::regclass, true);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Funciones de apoyo
-- ---------------------------------------------------------------------

-- ¿El socio p_member_id está asignado a quien llama?
create or replace function public.is_my_member(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trainer_members tm
    where tm.trainer_id = (select auth.uid())
      and tm.member_id = p_member_id
  )
$$;

-- ¿p_trainer_id es el entrenador asignado a quien llama?
create or replace function public.is_my_trainer(p_trainer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trainer_members tm
    where tm.member_id = (select auth.uid())
      and tm.trainer_id = p_trainer_id
  )
$$;

-- ¿p_user_id es una cuenta de administrador?
create or replace function public.is_admin_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user_id and p.role = 'admin'
  )
$$;

-- Quién puede GESTIONAR a un socio: el servidor, el admin o su entrenador.
create or replace function public.can_manage_member(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    coalesce(auth.role(), '') not in ('authenticated', 'anon')
    or public.is_admin()
    or (p_member_id is not null and public.is_my_member(p_member_id)),
    false)
$$;

-- Quién puede ACCEDER a los datos de un socio: los de arriba y el propio socio.
-- (Antes dejaba pasar a cualquier entrenador con cualquier socio.)
create or replace function public.can_access_member(p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.can_manage_member(p_member_id)
    or (p_member_id is not null and p_member_id = auth.uid()),
    false)
$$;

-- Las usan las reglas de acceso, así que tienen que poder evaluarse también
-- sin sesión (devuelven falso): si no, una consulta sin sesión daría error
-- en vez de venir vacía.
grant execute on function public.is_my_member(uuid) to anon, authenticated, service_role;
grant execute on function public.is_my_trainer(uuid) to anon, authenticated, service_role;
grant execute on function public.is_admin_user(uuid) to anon, authenticated, service_role;
grant execute on function public.can_manage_member(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Ficha del socio
-- ---------------------------------------------------------------------
alter policy profiles_select on public.profiles
  using (
    id = (select auth.uid())
    or (select public.is_admin())
    or public.is_my_member(id)
  );

-- ---------------------------------------------------------------------
-- 3. Cuestionarios (salud, medidas, alergias...)
-- ---------------------------------------------------------------------
drop policy if exists "Staff manage onboarding requests" on public.diet_onboarding_requests;
drop policy if exists "Members see own requests" on public.diet_onboarding_requests;
drop policy if exists diet_onboarding_select on public.diet_onboarding_requests;
drop policy if exists diet_onboarding_insert on public.diet_onboarding_requests;
drop policy if exists diet_onboarding_update on public.diet_onboarding_requests;
drop policy if exists diet_onboarding_staff_delete on public.diet_onboarding_requests;

create policy diet_onboarding_select on public.diet_onboarding_requests
  for select to authenticated
  using (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id));

create policy diet_onboarding_insert on public.diet_onboarding_requests
  for insert to authenticated
  with check (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id));

create policy diet_onboarding_update on public.diet_onboarding_requests
  for update to authenticated
  using (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id))
  with check (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id));

create policy diet_onboarding_staff_delete on public.diet_onboarding_requests
  for delete to authenticated
  using ((select public.is_admin()) or public.is_my_member(member_id));

-- ---------------------------------------------------------------------
-- 4. Registro de comidas y aversiones
-- ---------------------------------------------------------------------
drop policy if exists "Admins and trainers read all meal logs" on public.meal_logs;
drop policy if exists meal_logs_staff_select on public.meal_logs;
create policy meal_logs_staff_select on public.meal_logs
  for select to authenticated
  using ((select public.is_admin()) or public.is_my_member(member_id));

drop policy if exists food_aversions_staff_select on public.member_food_aversions;
drop policy if exists food_aversions_staff_insert on public.member_food_aversions;
drop policy if exists food_aversions_staff_delete on public.member_food_aversions;

create policy food_aversions_staff_select on public.member_food_aversions
  for select to authenticated
  using ((select public.is_admin()) or public.is_my_member(member_id));

create policy food_aversions_staff_insert on public.member_food_aversions
  for insert to authenticated
  with check ((select public.is_admin()) or public.is_my_member(member_id));

create policy food_aversions_staff_delete on public.member_food_aversions
  for delete to authenticated
  using ((select public.is_admin()) or public.is_my_member(member_id));

-- ---------------------------------------------------------------------
-- 5. Insignias, bloqueos y denuncias (la moderación es cosa del admin)
-- ---------------------------------------------------------------------
drop policy if exists user_badges_insert on public.user_badges;
create policy user_badges_insert on public.user_badges
  for insert to authenticated
  with check (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id));

drop policy if exists user_badges_select on public.user_badges;
create policy user_badges_select on public.user_badges
  for select to authenticated
  using (member_id = (select auth.uid()) or (select public.is_admin()) or public.is_my_member(member_id));

alter policy user_blocks_select_staff on public.user_blocks
  using ((select public.is_admin()));

alter policy "Admins/Trainers can view reports" on public.feed_reports
  using ((select public.is_admin()));

alter policy feed_reports_update_staff on public.feed_reports
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------
-- 6. Convivientes y retos
-- ---------------------------------------------------------------------
alter policy "Staff manage households" on public.households
  using ((select public.is_admin()) or created_by = (select auth.uid()))
  with check ((select public.is_admin()) or ((select public.is_trainer()) and created_by = (select auth.uid())));

-- Los entrenadores ya llegan a las participaciones de sus socios por las
-- reglas cp_*; estas tres dejaban pasar a cualquier entrenador con cualquiera.
alter policy participants_select on public.challenge_participants
  using (member_id = (select auth.uid()) or (select public.is_admin()));

alter policy participants_insert_self on public.challenge_participants
  with check (member_id = (select auth.uid()) or (select public.is_admin()));

alter policy participants_update_self on public.challenge_participants
  using (member_id = (select auth.uid()) or (select public.is_admin()));

alter policy challenges_insert_admin_trainer on public.challenges
  with check ((select public.is_admin()) or ((select public.is_trainer()) and created_by = (select auth.uid())));

-- ---------------------------------------------------------------------
-- 7. Rutinas: un entrenador edita las suyas y ve las de sus socios
-- ---------------------------------------------------------------------
-- Estas seis dejaban a cualquier entrenador añadir, cambiar o borrar días y
-- ejercicios de CUALQUIER rutina. Quedan "Trainers manage workout days" y
-- "Trainers manage exercises" (el dueño de la rutina o el admin).
drop policy if exists "Staff can insert workout days" on public.workout_days;
drop policy if exists "Staff can update workout days" on public.workout_days;
drop policy if exists "Staff can delete workout days" on public.workout_days;
drop policy if exists "Staff can insert workout exercises" on public.workout_exercises;
drop policy if exists "Staff can update workout exercises" on public.workout_exercises;
drop policy if exists "Staff can delete workout exercises" on public.workout_exercises;

alter policy workout_templates_select on public.workout_templates
  using (
    (select public.is_admin())
    or trainer_id = (select auth.uid())
    or exists (
      select 1 from public.member_workouts mw
      where mw.workout_template_id = workout_templates.id
        and (mw.member_id = (select auth.uid()) or public.is_my_member(mw.member_id))
    )
  );

drop policy if exists "Trainers view their members workout days" on public.workout_days;
create policy "Trainers view their members workout days" on public.workout_days
  for select to authenticated
  using (
    exists (
      select 1 from public.member_workouts mw
      where mw.workout_template_id = workout_days.workout_template_id
        and public.is_my_member(mw.member_id)
    )
  );

drop policy if exists "Trainers view their members workout exercises" on public.workout_exercises;
create policy "Trainers view their members workout exercises" on public.workout_exercises
  for select to authenticated
  using (
    exists (
      select 1
      from public.workout_days wd
      join public.member_workouts mw on mw.workout_template_id = wd.workout_template_id
      where wd.id = workout_exercises.workout_day_id
        and public.is_my_member(mw.member_id)
    )
  );

-- ---------------------------------------------------------------------
-- 8. Avisos: solo el admin o el entrenador a sus propios socios
-- ---------------------------------------------------------------------
-- Antes cualquier cuenta (también un socio) podía mandar un aviso a quien
-- quisiera con tal de firmarlo con su propio id.
alter policy trainer_notices_insert on public.trainer_notices
  with check (
    (select public.is_admin())
    or (
      (select public.is_trainer())
      and trainer_id = (select auth.uid())
      and (member_id is null or public.is_my_member(member_id))
    )
  );

-- El aviso "a todos" de un entrenador lo ven solo sus socios. Los avisos
-- generales del admin quedan exactamente como estaban.
alter policy trainer_notices_select on public.trainer_notices
  using (
    member_id = (select auth.uid())
    or trainer_id = (select auth.uid())
    or (select public.is_admin())
    or (
      member_id is null
      and public.is_my_trainer(trainer_id)
      and not public.is_admin_user(trainer_id)
    )
  );

-- ---------------------------------------------------------------------
-- 9. Contenido común: cada entrenador toca solo lo que ha creado él
-- ---------------------------------------------------------------------
-- Recetas: quedan recipes_staff_insert / _update / _delete (admin, o el
-- entrenador sobre las suyas).
drop policy if exists recipes_insert_admin_trainer on public.recipes;
drop policy if exists recipes_update_admin_trainer on public.recipes;

alter policy diet_recipes_insert_admin_trainer on public.diet_recipes
  with check (
    (select public.is_admin())
    or (
      (select public.is_trainer())
      and exists (
        select 1 from public.diet_templates dt
        where dt.id = diet_recipes.diet_template_id and dt.trainer_id = (select auth.uid())
      )
    )
  );

-- El catálogo de ejercicios lo usa la IA para todas las rutinas del gimnasio.
alter policy "Crear ejercicios" on public.exercises
  with check ((select public.is_admin()));

drop policy if exists "Trainers upload training videos" on public.training_videos;
drop policy if exists training_videos_staff_insert on public.training_videos;
drop policy if exists training_videos_staff_update on public.training_videos;
drop policy if exists training_videos_staff_delete on public.training_videos;

create policy training_videos_staff_insert on public.training_videos
  for insert to authenticated
  with check ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())));

create policy training_videos_staff_update on public.training_videos
  for update to authenticated
  using ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())))
  with check ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())));

create policy training_videos_staff_delete on public.training_videos
  for delete to authenticated
  using ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())));

drop policy if exists workout_videos_staff_insert on public.workout_videos;
drop policy if exists workout_videos_staff_update on public.workout_videos;
drop policy if exists workout_videos_staff_delete on public.workout_videos;

create policy workout_videos_staff_insert on public.workout_videos
  for insert to authenticated
  with check (
    (select public.is_admin())
    or (
      (select public.is_trainer())
      and uploaded_by = (select auth.uid())
      and exists (
        select 1 from public.workout_templates wt
        where wt.id = workout_videos.workout_template_id and wt.trainer_id = (select auth.uid())
      )
    )
  );

create policy workout_videos_staff_update on public.workout_videos
  for update to authenticated
  using ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())))
  with check ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())));

create policy workout_videos_staff_delete on public.workout_videos
  for delete to authenticated
  using ((select public.is_admin()) or ((select public.is_trainer()) and uploaded_by = (select auth.uid())));

-- Archivos de recetas y vídeos: borra el admin o quien subió el archivo.
drop policy if exists "Exercise Videos Borrado Trainers" on storage.objects;
drop policy if exists exercise_videos_storage_delete on storage.objects;
drop policy if exists recipe_images_staff_delete on storage.objects;
drop policy if exists recipe_images_storage_delete on storage.objects;
drop policy if exists workout_videos_storage_delete on storage.objects;
drop policy if exists shared_media_owner_delete on storage.objects;

create policy shared_media_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('exercise_videos', 'recipe_images', 'workout_videos')
    and (
      (select public.is_admin())
      or owner = (select auth.uid())
      or owner_id = (select auth.uid())::text
    )
  );

-- ---------------------------------------------------------------------
-- 10. Notas del socio y preferencias del asistente
-- ---------------------------------------------------------------------
create or replace function public.rpc_get_member_notes_text(p_member_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_text TEXT;
BEGIN
  IF NOT public.can_manage_member(p_member_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT STRING_AGG('• ' || note, E'\n')
  INTO v_text
  FROM (
    SELECT note FROM public.member_notes
    WHERE member_id = p_member_id
    ORDER BY created_at DESC
    LIMIT 20
  ) sub;
  RETURN COALESCE(v_text, '');
END;
$function$;

create or replace function public.rpc_add_member_note(p_member_id uuid, p_note text)
returns json
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_count INT;
BEGIN
  IF NOT public.can_manage_member(p_member_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.member_notes (member_id, note, created_by)
  VALUES (p_member_id, TRIM(p_note), auth.uid());
  SELECT COUNT(*) INTO v_count FROM public.member_notes WHERE member_id = p_member_id;
  RETURN jsonb_build_object(
    'success', TRUE,
    'message', CONCAT('Nota guardada. Total de notas de este socio: ', v_count),
    'total_notes', v_count
  );
END;
$function$;

create or replace function public.rpc_list_member_notes(p_member_id uuid)
returns table(note text, created_at timestamp with time zone)
language plpgsql
security definer
set search_path = public
as $function$
BEGIN
  IF NOT public.can_manage_member(p_member_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT mn.note, mn.created_at
  FROM public.member_notes mn
  WHERE mn.member_id = p_member_id
  ORDER BY mn.created_at DESC;
END;
$function$;

create or replace function public.rpc_remove_member_note(p_member_id uuid, p_note_text text)
returns json
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_id UUID;
  v_count INT;
BEGIN
  IF NOT public.can_manage_member(p_member_id) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_id FROM public.member_notes
  WHERE member_id = p_member_id AND note ILIKE '%' || p_note_text || '%'
  ORDER BY created_at DESC LIMIT 1;

  IF v_id IS NOT NULL THEN
    DELETE FROM public.member_notes WHERE id = v_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.member_notes WHERE member_id = p_member_id;
  RETURN jsonb_build_object(
    'success', TRUE,
    'message', CASE WHEN v_id IS NOT NULL THEN 'Nota eliminada.' ELSE 'No se encontró ninguna nota que coincida.' END,
    'total_notes', v_count
  );
END;
$function$;

-- Las preferencias del asistente son las reglas de trabajo del gimnasio y se
-- aplican a las dietas y rutinas de todos: solo las lee y cambia el admin.
create or replace function public.rpc_get_admin_preferences_text()
returns text
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_text TEXT;
BEGIN
  IF NOT public.can_manage_member(NULL) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT STRING_AGG('• ' || note, E'\n')
  INTO v_text
  FROM (
    SELECT note FROM public.gym_assistant_preferences
    ORDER BY created_at DESC
    LIMIT 30
  ) sub;
  RETURN COALESCE(v_text, '');
END;
$function$;

create or replace function public.rpc_add_admin_preference(p_note text)
returns json
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_count INT;
BEGIN
  IF NOT public.can_manage_member(NULL) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.gym_assistant_preferences (note, created_by)
  VALUES (TRIM(p_note), auth.uid());
  SELECT COUNT(*) INTO v_count FROM public.gym_assistant_preferences;
  RETURN jsonb_build_object(
    'success', TRUE,
    'message', CONCAT('Preferencia guardada. Total: ', v_count),
    'total_preferences', v_count
  );
END;
$function$;

create or replace function public.rpc_list_admin_preferences()
returns table(note text, created_at timestamp with time zone)
language plpgsql
security definer
set search_path = public
as $function$
BEGIN
  IF NOT public.can_manage_member(NULL) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT p.note, p.created_at
  FROM public.gym_assistant_preferences p
  ORDER BY p.created_at DESC;
END;
$function$;

create or replace function public.rpc_remove_admin_preference(p_note_text text)
returns json
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  v_id UUID;
  v_count INT;
BEGIN
  IF NOT public.can_manage_member(NULL) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_id FROM public.gym_assistant_preferences
  WHERE note ILIKE '%' || p_note_text || '%'
  ORDER BY created_at DESC LIMIT 1;

  IF v_id IS NOT NULL THEN
    DELETE FROM public.gym_assistant_preferences WHERE id = v_id;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.gym_assistant_preferences;
  RETURN jsonb_build_object(
    'success', TRUE,
    'message', CASE WHEN v_id IS NOT NULL THEN 'Preferencia eliminada.' ELSE 'No se encontró ninguna preferencia que coincida.' END,
    'total_preferences', v_count
  );
END;
$function$;
