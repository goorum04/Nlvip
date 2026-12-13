-- Dos arreglos sueltos que salieron al revisar los permisos.

-- ---------------------------------------------------------------------
-- 1. Los avisos «a todos» del admin no aparecían en la pestaña Avisos
-- ---------------------------------------------------------------------
-- El aviso general se guarda con member_id vacío, y la regla de lectura solo
-- dejaba ver los avisos dirigidos a uno mismo: llegaba la notificación al
-- móvil, pero en la app no quedaba rastro (6 enviados, 0 leídos).
--
-- Ahora los ve todo el mundo si los manda el admin principal del gimnasio
-- (no una cuenta de admin secundaria o de prueba). Solo los nuevos: los seis
-- antiguos —cinco de ellos «Nueva versión disponible» de noviembre— se
-- quedan como estaban para que no aparezcan de golpe como pendientes.

create or replace function public.is_main_admin_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user_id
      and p.role = 'admin'
      and coalesce(p.email, '') not like '%@nlvipnutrition.internal'
      and coalesce(p.email, '') not like '%@example.com'
  )
$$;

grant execute on function public.is_main_admin_user(uuid) to anon, authenticated, service_role;

alter policy trainer_notices_select on public.trainer_notices
  to authenticated
  using (
    member_id = (select auth.uid())
    or trainer_id = (select auth.uid())
    or (select public.is_admin())
    or (
      member_id is null
      and public.is_my_trainer(trainer_id)
      and not public.is_admin_user(trainer_id)
    )
    or (
      member_id is null
      and created_at >= timestamptz '2026-12-13 00:00:00+00'
      and public.is_main_admin_user(trainer_id)
    )
  );

-- ---------------------------------------------------------------------
-- 2. Los códigos de invitación se podían listar sin cuenta
-- ---------------------------------------------------------------------
-- Un código activo da premium. La app nunca los lee así: el código se
-- comprueba en el servidor al canjearlo (/api/redeem-premium-code). Siguen
-- las reglas que dejan verlos al admin y al entrenador dueño del código.
drop policy if exists anon_can_read_active_codes on public.invitation_codes;
