create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  is_platform_admin boolean not null default false,
  avatar_color text not null default 'lilac',
  created_at timestamptz not null default now()
);

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  weekday text not null,
  time time not null,
  location text not null default '',
  status text not null default 'approved' check (status in ('approved', 'inactive')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (name)
);

create table if not exists public.group_admins (
  group_id uuid not null references public.groups(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id, profile_id)
);

create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  primary key (group_id, profile_id)
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  profile_id uuid references public.profiles(id),
  name text not null,
  role text not null default 'player' check (role in ('player', 'goalkeeper')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (group_id, name)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  title text not null,
  match_date date not null,
  match_time time not null,
  location text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'finished')),
  created_at timestamptz not null default now(),
  unique (group_id, match_date)
);

create table if not exists public.match_entries (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  player_name text,
  player_role text,
  attendance boolean not null default false,
  team text not null default '',
  goals integer not null default 0,
  yellow_cards integer not null default 0,
  red_cards integer not null default 0,
  primary key (match_id, player_id)
);

create table if not exists public.group_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id),
  name text not null,
  weekday text not null,
  time time not null,
  location text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.is_platform_admin()
returns boolean language sql security definer stable set search_path = public
as $$ select exists (
  select 1 from public.profiles
  where id = auth.uid() and is_platform_admin
) $$;

create or replace function public.is_group_admin(target_group uuid)
returns boolean language sql security definer stable set search_path = public
as $$ select public.is_platform_admin() or exists (
  select 1 from public.group_admins
  where group_id = target_group and profile_id = auth.uid()
) $$;

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_admins enable row level security;
alter table public.group_members enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.match_entries enable row level security;
alter table public.group_requests enable row level security;

create policy "profiles readable by authenticated users" on public.profiles
  for select to authenticated using (true);

create policy "users update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "authenticated read groups" on public.groups
  for select to authenticated using (
    public.is_platform_admin()
    or exists (select 1 from public.group_admins ga where ga.group_id = groups.id and ga.profile_id = auth.uid())
    or exists (select 1 from public.group_members gm where gm.group_id = groups.id and gm.profile_id = auth.uid())
  );

create policy "platform admin creates groups" on public.groups
  for insert to authenticated with check (public.is_platform_admin());

create policy "group admins update groups" on public.groups
  for update to authenticated using (public.is_group_admin(id)) with check (public.is_group_admin(id));

create policy "authenticated read group admins" on public.group_admins
  for select to authenticated using (true);

create policy "platform admins manage group admins" on public.group_admins
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

create policy "authenticated read members" on public.group_members
  for select to authenticated using (true);

create policy "admins manage members" on public.group_members
  for all to authenticated using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

create policy "authenticated read players" on public.players
  for select to authenticated using (true);

create policy "group admins manage players" on public.players
  for all to authenticated using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

create policy "authenticated read matches" on public.matches
  for select to authenticated using (true);

create policy "group admins manage matches" on public.matches
  for all to authenticated using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

create policy "authenticated read entries" on public.match_entries
  for select to authenticated using (true);

create policy "group admins manage entries" on public.match_entries
  for all to authenticated using (
    exists (
      select 1 from public.matches m
      where m.id = match_entries.match_id
        and public.is_group_admin(m.group_id)
    )
  ) with check (
    exists (
      select 1 from public.matches m
      where m.id = match_entries.match_id
        and public.is_group_admin(m.group_id)
    )
  );

create policy "users read own requests" on public.group_requests
  for select to authenticated using (requester_id = auth.uid() or public.is_platform_admin());

create policy "users create requests" on public.group_requests
  for insert to authenticated with check (requester_id = auth.uid());

create policy "platform admins review requests" on public.group_requests
  for update to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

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
