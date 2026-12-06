alter table public.match_entries
  add column if not exists player_name text,
  add column if not exists player_role text;

update public.match_entries entry
set player_name = player.name,
    player_role = player.role
from public.players player
where player.id = entry.player_id
  and (entry.player_name is null or entry.player_role is null);

alter table public.matches
  drop constraint if exists matches_status_check;

alter table public.matches
  add constraint matches_status_check
  check (status in ('scheduled', 'in_progress', 'finished'));

alter table public.match_entries
  alter column player_name set not null,
  alter column player_role set not null;

revoke update on public.profiles from authenticated;
grant update (display_name, avatar_color) on public.profiles to authenticated;

create or replace function public.approve_group_request(request_id uuid)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  request record;
  new_group_id uuid;
  new_player_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Apenas administrador global pode aprovar grupos';
  end if;

  select * into request from public.group_requests where id = request_id and status = 'pending';
  if not found then
    raise exception 'Solicitacao nao encontrada ou ja revisada';
  end if;

  insert into public.groups (name, weekday, time, location, created_by)
  values (request.name, request.weekday, request.time, request.location, request.requester_id)
  returning id into new_group_id;

  insert into public.group_admins (group_id, profile_id)
  values (new_group_id, request.requester_id);

  insert into public.players (group_id, profile_id, name)
  values (new_group_id, request.requester_id,
    (select display_name from public.profiles where id = request.requester_id))
  returning id into new_player_id;

  insert into public.group_members (group_id, profile_id)
  values (new_group_id, request.requester_id)
  on conflict do nothing;

  update public.group_requests set status = 'approved' where id = request_id;
  return new_group_id;
end;
$$;
