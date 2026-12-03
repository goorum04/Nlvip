-- Ciclo de revisión por defecto: cada 14 días.
--
-- Hasta ahora un socio premium nuevo quedaba sin ciclo (progress_reminder_days
-- null) hasta que el entrenador lo elegía a mano, así que no recibía avisos de
-- revisión. Ahora, al pasar a premium, se le pone 14 días si no tiene ninguno.
-- El entrenador lo puede seguir cambiando desde la ficha del socio.

update public.profiles
   set progress_reminder_days = 14
 where role = 'member'
   and has_premium = true
   and progress_reminder_days is null;

create or replace function public.nl_default_checkin_cycle()
returns trigger
language plpgsql
set search_path = ''
as $fn$
begin
  if new.role = 'member'
     and new.has_premium = true
     and new.progress_reminder_days is null
     and (tg_op = 'INSERT' or coalesce(old.has_premium, false) = false) then
    new.progress_reminder_days := 14;
  end if;
  return new;
end;
$fn$;

-- "zz_" para que se ejecute después de protect_profile_privileges.
create or replace trigger zz_default_checkin_cycle
  before insert or update of has_premium on public.profiles
  for each row execute function public.nl_default_checkin_cycle();

revoke all on function public.nl_default_checkin_cycle() from public, anon, authenticated;
