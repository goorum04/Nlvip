-- Lecturas y acciones que estaban abiertas a cualquier cuenta (algunas,
-- incluso sin cuenta). Salieron al revisar qué puede ver un entrenador:
-- daba igual limitar al entrenador si estas puertas seguían abiertas para
-- cualquiera con sesión.
--
-- Requiere 20261213000001 (funciones is_my_member, is_my_trainer, is_admin_user).

-- ---------------------------------------------------------------------
-- 1. Dietas
-- ---------------------------------------------------------------------
-- Antes: cualquier cuenta podía leer TODAS las dietas (las personalizadas
-- llevan el nombre del socio y están hechas a partir de su salud).
-- Ahora: el socio que la tiene asignada, su entrenador, quien la creó y el admin.
drop policy if exists diet_templates_select on public.diet_templates;
create policy diet_templates_select on public.diet_templates
  for select to authenticated
  using (
    (select public.is_admin())
    or trainer_id = (select auth.uid())
    or exists (
      select 1 from public.member_diets md
      where md.diet_template_id = diet_templates.id
        and (md.member_id = (select auth.uid()) or public.is_my_member(md.member_id))
    )
  );

-- ---------------------------------------------------------------------
-- 2. Rutinas: días y ejercicios
-- ---------------------------------------------------------------------
-- Antes: cualquier cuenta podía leer los días y ejercicios de todas las
-- rutinas. Siguen: "Members view assigned..." (el socio, las suyas),
-- "Trainers manage..." (el dueño de la rutina y el admin) y
-- "Trainers view their members..." (el entrenador, las de sus socios).
drop policy if exists "Authenticated users can view workout days" on public.workout_days;
drop policy if exists "Authenticated users can view workout exercises" on public.workout_exercises;

-- ---------------------------------------------------------------------
-- 3. Retos
-- ---------------------------------------------------------------------
-- Cada socio ve los retos del gimnasio (creados por un admin) y los de su
-- entrenador; no los de entrenadores ajenos.
drop policy if exists challenges_select on public.challenges;
drop policy if exists challenges_select_active on public.challenges;
create policy challenges_select on public.challenges
  for select to authenticated
  using (
    (select public.is_admin())
    or created_by = (select auth.uid())
    or public.is_admin_user(created_by)
    or public.is_my_trainer(created_by)
  );

-- ---------------------------------------------------------------------
-- 4. Insignias de otras personas
-- ---------------------------------------------------------------------
-- Queda user_badges_select: las propias, el admin y el entrenador del socio.
drop policy if exists user_badges_read on public.user_badges;

-- ---------------------------------------------------------------------
-- 5. Nombres y fotos de perfil (vista public_profiles)
-- ---------------------------------------------------------------------
-- Antes: cualquier cuenta veía el nombre de todos los socios.
-- Ahora: el propio, el del equipo (admin y entrenadores), los de tus socios
-- y, para quien tiene premium, los del resto (los necesita el muro).
create or replace view public.public_profiles
with (security_invoker = false) as
select p.id, p.name, p.avatar_url, p.role
from public.profiles p
where coalesce(auth.role(), '') not in ('authenticated', 'anon')
   or p.id = auth.uid()
   or p.role in ('admin', 'trainer')
   or public.is_admin()
   or public.is_premium()
   or public.is_my_member(p.id);

-- ---------------------------------------------------------------------
-- 6. Audios e imágenes del chat
-- ---------------------------------------------------------------------
-- Antes: cualquiera (también sin cuenta) podía listar y descargar todos los
-- audios del chat y del asistente.
-- Ahora: quien lo subió, quien participa en esa conversación y el admin.
create or replace function public.can_read_chat_file(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.is_admin()
    or split_part(p_name, '_', 1) = (select auth.uid())::text
    or exists (
      select 1
      from public.messages m
      join public.conversation_participants cp on cp.conversation_id = m.conversation_id
      where cp.user_id = (select auth.uid())
        and (
          (p_bucket = 'chat_audios' and m.audio_path = p_name)
          or (p_bucket = 'chat_images' and m.image_path = p_name)
        )
    ),
    false)
$$;

grant execute on function public.can_read_chat_file(text, text) to anon, authenticated, service_role;

drop policy if exists "Anyone can access chat audios" on storage.objects;
drop policy if exists "Public Access" on storage.objects;
drop policy if exists "Chat audios read participants" on storage.objects;
drop policy if exists "Chat images read public" on storage.objects;
drop policy if exists "Chat images selectable by participants" on storage.objects;
drop policy if exists chat_files_read_participants on storage.objects;

create policy chat_files_read_participants on storage.objects
  for select to authenticated
  using (
    bucket_id in ('chat_audios', 'chat_images')
    and public.can_read_chat_file(bucket_id, name)
  );

-- ---------------------------------------------------------------------
-- 7. Imágenes del muro
-- ---------------------------------------------------------------------
-- Antes: cualquier cuenta podía borrar la imagen de cualquier publicación.
drop policy if exists feed_images_storage_delete on storage.objects;
drop policy if exists feed_images_owner_delete on storage.objects;

create policy feed_images_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'feed_images'
    and (
      (select public.is_admin())
      or owner = (select auth.uid())
      or owner_id = (select auth.uid())::text
      or (storage.foldername(name))[2] = (select auth.uid())::text
    )
  );

-- ---------------------------------------------------------------------
-- 8. Abrir un chat
-- ---------------------------------------------------------------------
-- Antes: cualquier cuenta podía abrir una conversación con cualquier otra
-- (y escribirle). Ahora: con el admin, con tu entrenador o con tus socios.
create or replace function public.start_conversation(p_type text, p_participant_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
DECLARE
  new_conv_id uuid;
  p_id uuid;
  v_caller uuid := auth.uid();
  v_ids uuid[];
BEGIN
  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_participant_ids) AS x WHERE x IS NOT NULL;
  IF v_ids IS NULL OR array_length(v_ids, 1) < 2 THEN
    RAISE EXCEPTION 'Hacen falta al menos dos participantes';
  END IF;

  -- Las llamadas del servidor (sin usuario) no pasan por estas comprobaciones.
  IF coalesce(auth.role(), '') IN ('authenticated', 'anon') THEN
    IF v_caller IS NULL OR NOT (v_caller = ANY (v_ids)) THEN
      RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_admin() THEN
      FOREACH p_id IN ARRAY v_ids LOOP
        CONTINUE WHEN p_id = v_caller;
        IF NOT (
          public.is_admin_user(p_id)
          OR public.is_my_trainer(p_id)
          OR public.is_my_member(p_id)
        ) THEN
          RAISE EXCEPTION 'No puedes abrir un chat con esa persona' USING ERRCODE = '42501';
        END IF;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO public.conversations (type, created_by)
  VALUES (p_type::public.conversation_type, coalesce(v_caller, p_participant_ids[1]))
  RETURNING id INTO new_conv_id;

  FOREACH p_id IN ARRAY v_ids LOOP
    INSERT INTO public.conversation_participants (conversation_id, user_id)
    VALUES (new_conv_id, p_id);
  END LOOP;

  RETURN new_conv_id;
END;
$function$;
