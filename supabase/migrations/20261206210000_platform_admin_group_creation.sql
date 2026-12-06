create or replace function public.create_group(
  p_name text,
  p_weekday text,
  p_time time,
  p_location text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_group_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Apenas administrador global pode criar grupos diretamente';
  end if;

  if nullif(btrim(p_name), '') is null then
    raise exception 'Informe o nome do grupo';
  end if;

  if exists (
    select 1
    from public.group_requests
    where status = 'pending'
      and lower(name) = lower(btrim(p_name))
      and requester_id <> auth.uid()
  ) then
    raise exception 'Já existe uma solicitação pendente com esse nome';
  end if;

  if not exists (
    select 1 from public.profiles where id = auth.uid()
  ) then
    raise exception 'Perfil do administrador não encontrado';
  end if;

  insert into public.groups (name, weekday, time, location, created_by)
  values (btrim(p_name), p_weekday, p_time, coalesce(btrim(p_location), ''), auth.uid())
  returning id into created_group_id;

  insert into public.group_admins (group_id, profile_id)
  values (created_group_id, auth.uid());

  insert into public.group_members (group_id, profile_id)
  values (created_group_id, auth.uid());

  insert into public.players (group_id, profile_id, name)
  select created_group_id, id, display_name
  from public.profiles
  where id = auth.uid();

  update public.group_requests
  set status = 'approved'
  where requester_id = auth.uid()
    and status = 'pending'
    and lower(name) = lower(btrim(p_name));

  return created_group_id;
end;
$$;

revoke all on function public.create_group(text, text, time, text) from public;
grant execute on function public.create_group(text, text, time, text) to authenticated;
