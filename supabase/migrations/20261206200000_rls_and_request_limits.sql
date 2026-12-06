create or replace function public.can_access_group(target_group uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select public.is_platform_admin()
    or exists (
      select 1 from public.group_admins
      where group_id = target_group and profile_id = auth.uid()
    )
    or exists (
      select 1 from public.group_members
      where group_id = target_group and profile_id = auth.uid()
    )
$$;

create or replace function public.can_submit_group_request()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select auth.uid() is not null
    and (
      public.is_platform_admin()
      or not exists (
        select 1 from public.group_admins
        where profile_id = auth.uid()
      )
    )
    and not exists (
      select 1 from public.group_requests
      where requester_id = auth.uid() and status = 'pending'
    )
$$;

drop policy if exists "authenticated read group admins" on public.group_admins;
create policy "members read group admins" on public.group_admins
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "authenticated read members" on public.group_members;
create policy "members read group members" on public.group_members
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "authenticated read players" on public.players;
create policy "members read players" on public.players
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "authenticated read matches" on public.matches;
create policy "members read matches" on public.matches
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "authenticated read entries" on public.match_entries;
create policy "members read match entries" on public.match_entries
  for select to authenticated using (
    exists (
      select 1 from public.matches
      where matches.id = match_entries.match_id
        and public.can_access_group(matches.group_id)
    )
  );

drop policy if exists "users create requests" on public.group_requests;
create policy "eligible users create requests" on public.group_requests
  for insert to authenticated
  with check (requester_id = auth.uid() and public.can_submit_group_request());

create unique index if not exists group_requests_one_pending_per_user
  on public.group_requests (requester_id)
  where status = 'pending';

create unique index if not exists group_requests_unique_pending_name
  on public.group_requests (lower(name))
  where status = 'pending';

create unique index if not exists groups_unique_approved_name
  on public.groups (lower(name))
  where status = 'approved';

create or replace function public.approve_group_request(request_id uuid)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  request record;
  new_group_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Apenas administrador global pode aprovar grupos';
  end if;

  select * into request from public.group_requests where id = request_id and status = 'pending';
  if not found then
    raise exception 'Solicitacao nao encontrada ou ja revisada';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = request.requester_id and is_platform_admin
  ) and exists (
    select 1 from public.group_admins where profile_id = request.requester_id
  ) then
    raise exception 'Este usuario ja administra um grupo';
  end if;

  insert into public.groups (name, weekday, time, location, created_by)
  values (request.name, request.weekday, request.time, request.location, request.requester_id)
  returning id into new_group_id;

  insert into public.group_admins (group_id, profile_id)
  values (new_group_id, request.requester_id);

  insert into public.players (group_id, profile_id, name)
  values (new_group_id, request.requester_id,
    (select display_name from public.profiles where id = request.requester_id));

  insert into public.group_members (group_id, profile_id)
  values (new_group_id, request.requester_id)
  on conflict do nothing;

  update public.group_requests set status = 'approved' where id = request_id;
  return new_group_id;
end;
$$;
