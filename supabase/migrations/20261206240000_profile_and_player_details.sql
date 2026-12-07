create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

alter table public.profiles
  add column if not exists position text,
  add column if not exists birth_date date,
  add column if not exists height integer,
  add column if not exists weight numeric(5, 1),
  add column if not exists neighborhood text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles
  drop constraint if exists profiles_position_check;
alter table public.profiles
  add constraint profiles_position_check
  check (
    position is null
    or position in ('GOL', 'LD', 'LE', 'ZG', '1VOL', '2VOL', 'MC', 'PE', 'PD', 'AC')
  );

alter table public.profiles
  drop constraint if exists profiles_height_check;
alter table public.profiles
  add constraint profiles_height_check
  check (height is null or (height >= 100 and height <= 250));

alter table public.profiles
  drop constraint if exists profiles_weight_check;
alter table public.profiles
  add constraint profiles_weight_check
  check (weight is null or (weight >= 30 and weight <= 250));

alter table public.profiles
  drop constraint if exists profiles_birth_date_check;
alter table public.profiles
  add constraint profiles_birth_date_check
  check (
    birth_date is null
    or (birth_date >= date '1920-01-01' and birth_date <= current_date)
  );

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

revoke update on public.profiles from authenticated;
grant update (
  display_name,
  avatar_color,
  position,
  birth_date,
  height,
  weight,
  neighborhood
) on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_position text;
  v_birth_date date;
  v_height integer;
  v_weight numeric(5, 1);
  v_neighborhood text;
begin
  v_position := nullif(btrim(new.raw_user_meta_data->>'position'), '');
  if v_position is not null and v_position not in ('GOL', 'LD', 'LE', 'ZG', '1VOL', '2VOL', 'MC', 'PE', 'PD', 'AC') then
    v_position := null;
  end if;

  begin
    v_birth_date := nullif(btrim(new.raw_user_meta_data->>'birth_date'), '')::date;
    if v_birth_date < date '1920-01-01' or v_birth_date > current_date then
      v_birth_date := null;
    end if;
  exception when others then
    v_birth_date := null;
  end;

  begin
    v_height := nullif(btrim(new.raw_user_meta_data->>'height'), '')::integer;
    if v_height < 100 or v_height > 250 then
      v_height := null;
    end if;
  exception when others then
    v_height := null;
  end;

  begin
    v_weight := nullif(btrim(new.raw_user_meta_data->>'weight'), '')::numeric(5, 1);
    if v_weight < 30 or v_weight > 250 then
      v_weight := null;
    end if;
  exception when others then
    v_weight := null;
  end;

  v_neighborhood := nullif(btrim(new.raw_user_meta_data->>'neighborhood'), '');

  insert into public.profiles (
    id,
    display_name,
    position,
    birth_date,
    height,
    weight,
    neighborhood
  )
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
    v_position,
    v_birth_date,
    v_height,
    v_weight,
    v_neighborhood
  );
  return new;
end;
$$;

alter table public.players
  add column if not exists position text,
  add column if not exists shirt_number integer,
  add column if not exists age integer,
  add column if not exists updated_at timestamptz not null default now();

alter table public.players
  drop constraint if exists players_position_check;
alter table public.players
  add constraint players_position_check
  check (
    position is null
    or position in ('GOL', 'LD', 'LE', 'ZG', '1VOL', '2VOL', 'MC', 'PE', 'PD', 'AC')
  );

alter table public.players
  drop constraint if exists players_shirt_number_check;
alter table public.players
  add constraint players_shirt_number_check
  check (shirt_number is null or (shirt_number >= 1 and shirt_number <= 99));

alter table public.players
  drop constraint if exists players_age_check;
alter table public.players
  add constraint players_age_check
  check (age is null or (age >= 10 and age <= 99));

create unique index if not exists players_unique_group_profile
  on public.players (group_id, profile_id)
  where profile_id is not null;

create index if not exists players_group_id_idx on public.players (group_id);
create index if not exists players_profile_id_idx on public.players (profile_id) where profile_id is not null;

drop trigger if exists set_players_updated_at on public.players;
create trigger set_players_updated_at
before update on public.players
for each row execute function public.set_updated_at();

create or replace function public.approve_group_request(request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  request record;
  new_group_id uuid;
  requester_profile record;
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

  select * into requester_profile from public.profiles where id = request.requester_id;

  insert into public.groups (name, weekday, time, location, created_by)
  values (request.name, request.weekday, request.time, request.location, request.requester_id)
  returning id into new_group_id;

  insert into public.group_admins (group_id, profile_id)
  values (new_group_id, request.requester_id);

  insert into public.players (group_id, profile_id, name, role, position, age)
  values (
    new_group_id,
    request.requester_id,
    requester_profile.display_name,
    case when requester_profile.position = 'GOL' then 'goalkeeper' else 'player' end,
    requester_profile.position,
    case
      when requester_profile.birth_date is not null
        then extract(year from age(current_date, requester_profile.birth_date))::integer
      else null
    end
  );

  insert into public.group_members (group_id, profile_id)
  values (new_group_id, request.requester_id)
  on conflict do nothing;

  update public.group_requests set status = 'approved' where id = request_id;
  return new_group_id;
end;
$$;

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
  admin_profile record;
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

  select * into admin_profile from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Perfil do administrador não encontrado';
  end if;

  insert into public.groups (name, weekday, time, location, created_by)
  values (btrim(p_name), p_weekday, p_time, coalesce(btrim(p_location), ''), auth.uid())
  returning id into created_group_id;

  insert into public.group_admins (group_id, profile_id)
  values (created_group_id, auth.uid());

  insert into public.group_members (group_id, profile_id)
  values (created_group_id, auth.uid());

  insert into public.players (group_id, profile_id, name, role, position, age)
  values (
    created_group_id,
    admin_profile.id,
    admin_profile.display_name,
    case when admin_profile.position = 'GOL' then 'goalkeeper' else 'player' end,
    admin_profile.position,
    case
      when admin_profile.birth_date is not null
        then extract(year from age(current_date, admin_profile.birth_date))::integer
      else null
    end
  );

  update public.group_requests
  set status = 'approved'
  where requester_id = auth.uid()
    and status = 'pending'
    and lower(name) = lower(btrim(p_name));

  return created_group_id;
end;
$$;
