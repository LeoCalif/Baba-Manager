alter table public.matches
  add column if not exists team_count integer not null default 2,
  add column if not exists line_players_per_team integer not null default 5,
  add column if not exists draw_version integer not null default 0,
  add column if not exists drawn_at timestamptz,
  add column if not exists drawn_by uuid references public.profiles(id),
  add column if not exists created_by uuid references public.profiles(id);

alter table public.matches
  drop constraint if exists matches_team_count_check;
alter table public.matches
  add constraint matches_team_count_check
  check (team_count >= 2 and team_count <= 6);

alter table public.matches
  drop constraint if exists matches_line_players_per_team_check;
alter table public.matches
  add constraint matches_line_players_per_team_check
  check (line_players_per_team >= 1 and line_players_per_team <= 15);

alter table public.matches
  drop constraint if exists matches_status_check;
alter table public.matches
  add constraint matches_status_check
  check (status in ('scheduled', 'in_progress', 'finished', 'cancelled'));

create index if not exists matches_group_id_idx on public.matches (group_id);

alter table public.match_entries
  add column if not exists assignment_status text not null default 'unassigned';

alter table public.match_entries
  drop constraint if exists match_entries_assignment_status_check;
alter table public.match_entries
  add constraint match_entries_assignment_status_check
  check (assignment_status in ('unassigned', 'starter', 'reserve'));

update public.match_entries
set assignment_status = case
  when team = 'Reserva' then 'reserve'
  when nullif(btrim(team), '') is not null then 'starter'
  else 'unassigned'
end
where assignment_status = 'unassigned'
  and nullif(btrim(team), '') is not null;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null,
  color text not null default 'lilac',
  sort_order integer not null default 1,
  created_at timestamptz not null default now(),
  unique (match_id, name)
);

create index if not exists teams_match_id_idx on public.teams (match_id);

create table if not exists public.team_players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  assignment text not null check (assignment in ('LINE', 'GOALKEEPER')),
  created_at timestamptz not null default now(),
  unique (match_id, player_id)
);

create index if not exists team_players_match_id_idx on public.team_players (match_id);
create index if not exists team_players_team_id_idx on public.team_players (team_id);

create table if not exists public.match_draw_history (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  version integer not null,
  team_count integer not null,
  line_players_per_team integer not null,
  snapshot jsonb not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (match_id, version)
);

create index if not exists match_draw_history_match_id_idx on public.match_draw_history (match_id);

alter table public.teams enable row level security;
alter table public.team_players enable row level security;
alter table public.match_draw_history enable row level security;

drop policy if exists "members read match teams" on public.teams;
create policy "members read match teams" on public.teams
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "group admins manage match teams" on public.teams;
create policy "group admins manage match teams" on public.teams
  for all to authenticated
  using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

drop policy if exists "members read team players" on public.team_players;
create policy "members read team players" on public.team_players
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "group admins manage team players" on public.team_players;
create policy "group admins manage team players" on public.team_players
  for all to authenticated
  using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

drop policy if exists "members read draw history" on public.match_draw_history;
create policy "members read draw history" on public.match_draw_history
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "group admins insert draw history" on public.match_draw_history;
create policy "group admins insert draw history" on public.match_draw_history
  for insert to authenticated
  with check (public.is_group_admin(group_id));

create or replace function public.set_match_attendance(
  p_match_id uuid,
  p_player_id uuid,
  p_attendance boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match record;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Partida não encontrada.';
  end if;

  if not public.is_group_admin(v_match.group_id) then
    raise exception 'Apenas o administrador do grupo pode alterar a presença.';
  end if;

  if v_match.status in ('finished', 'cancelled') then
    raise exception 'Não é possível alterar a presença de uma partida encerrada.';
  end if;

  if not exists (
    select 1 from public.match_entries
    where match_id = p_match_id and player_id = p_player_id
  ) then
    raise exception 'Jogador não faz parte desta partida.';
  end if;

  if not p_attendance then
    delete from public.team_players
    where match_id = p_match_id and player_id = p_player_id;

    update public.match_entries
    set attendance = false,
        team = '',
        assignment_status = 'unassigned'
    where match_id = p_match_id and player_id = p_player_id;
  else
    update public.match_entries
    set attendance = true
    where match_id = p_match_id and player_id = p_player_id;
  end if;
end;
$$;

revoke all on function public.set_match_attendance(uuid, uuid, boolean) from public;
grant execute on function public.set_match_attendance(uuid, uuid, boolean) to authenticated;

create or replace function public.confirm_match_draw(
  p_match_id uuid,
  p_team_count integer,
  p_line_players_per_team integer,
  p_goalkeeper_ids uuid[],
  p_line_player_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match record;
  v_team_colors text[] := array['lilac', 'peach', 'blue', 'green', 'wine', 'dark'];
  v_team_ids uuid[] := '{}';
  v_team_id uuid;
  v_team_name text;
  v_gk_id uuid;
  v_line_id uuid;
  v_required_line integer;
  v_line_count integer;
  v_gk_count integer;
  v_distinct_gk integer;
  v_distinct_line integer;
  v_overlap integer;
  v_present_valid integer;
  v_new_version integer;
  v_snapshot jsonb;
  i integer;
  v_team_index integer;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;

  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'Partida não encontrada.';
  end if;

  if not public.is_group_admin(v_match.group_id) then
    raise exception 'Apenas o administrador do grupo pode confirmar o sorteio.';
  end if;

  if v_match.status in ('finished', 'cancelled') then
    raise exception 'Não é possível sortear times em uma partida encerrada.';
  end if;

  if p_team_count < 2 or p_team_count > 6 then
    raise exception 'A quantidade de times deve estar entre 2 e 6.';
  end if;

  if p_line_players_per_team < 1 or p_line_players_per_team > 15 then
    raise exception 'A quantidade de jogadores de linha por time deve estar entre 1 e 15.';
  end if;

  v_gk_count := coalesce(array_length(p_goalkeeper_ids, 1), 0);
  if v_gk_count <> p_team_count then
    raise exception 'Selecione exatamente um goleiro para cada time (% necessários).', p_team_count;
  end if;

  select count(distinct id) into v_distinct_gk from unnest(p_goalkeeper_ids) as id;
  if v_distinct_gk <> v_gk_count then
    raise exception 'Um goleiro não pode ser escolhido para mais de um time.';
  end if;

  v_line_count := coalesce(array_length(p_line_player_ids, 1), 0);
  select count(distinct id) into v_distinct_line from unnest(p_line_player_ids) as id;
  if v_distinct_line <> v_line_count then
    raise exception 'Há jogadores de linha duplicados na lista do sorteio.';
  end if;

  select count(*) into v_overlap
  from unnest(p_goalkeeper_ids) gk
  join unnest(p_line_player_ids) ln on ln = gk;
  if v_overlap > 0 then
    raise exception 'Um jogador não pode atuar como goleiro e jogador de linha na mesma partida.';
  end if;

  v_required_line := p_team_count * p_line_players_per_team;
  if v_line_count < v_required_line then
    raise exception 'Jogadores de linha presentes insuficientes: necessários %, disponíveis %.', v_required_line, v_line_count;
  end if;

  select count(*) into v_present_valid
  from (
    select id from unnest(p_goalkeeper_ids) as id
    union all
    select id from unnest(p_line_player_ids) as id
  ) selected
  join public.match_entries me
    on me.match_id = p_match_id
   and me.player_id = selected.id
   and me.attendance = true
  join public.players p
    on p.id = selected.id
   and p.group_id = v_match.group_id;

  if v_present_valid <> (v_gk_count + v_line_count) then
    raise exception 'Somente jogadores do grupo marcados como presentes podem participar do sorteio.';
  end if;

  delete from public.team_players where match_id = p_match_id;
  delete from public.teams where match_id = p_match_id;

  for i in 1..p_team_count loop
    v_team_name := 'Time ' || i;
    insert into public.teams (match_id, group_id, name, color, sort_order)
    values (
      p_match_id,
      v_match.group_id,
      v_team_name,
      v_team_colors[((i - 1) % array_length(v_team_colors, 1)) + 1],
      i
    )
    returning id into v_team_id;

    v_team_ids := array_append(v_team_ids, v_team_id);
    v_gk_id := p_goalkeeper_ids[i];

    insert into public.team_players (team_id, match_id, group_id, player_id, assignment)
    values (v_team_id, p_match_id, v_match.group_id, v_gk_id, 'GOALKEEPER');

    update public.match_entries
    set team = v_team_name,
        assignment_status = 'starter'
    where match_id = p_match_id and player_id = v_gk_id;
  end loop;

  for i in 1..v_required_line loop
    v_line_id := p_line_player_ids[i];
    v_team_index := ((i - 1) % p_team_count) + 1;
    v_team_id := v_team_ids[v_team_index];
    v_team_name := 'Time ' || v_team_index;

    insert into public.team_players (team_id, match_id, group_id, player_id, assignment)
    values (v_team_id, p_match_id, v_match.group_id, v_line_id, 'LINE');

    update public.match_entries
    set team = v_team_name,
        assignment_status = 'starter'
    where match_id = p_match_id and player_id = v_line_id;
  end loop;

  update public.match_entries me
  set team = case when me.attendance then 'Reserva' else '' end,
      assignment_status = case when me.attendance then 'reserve' else 'unassigned' end
  where me.match_id = p_match_id
    and not exists (
      select 1 from public.team_players tp
      where tp.match_id = p_match_id and tp.player_id = me.player_id
    );

  v_new_version := coalesce(v_match.draw_version, 0) + 1;

  update public.matches
  set team_count = p_team_count,
      line_players_per_team = p_line_players_per_team,
      draw_version = v_new_version,
      drawn_at = now(),
      drawn_by = auth.uid()
  where id = p_match_id;

  select jsonb_build_object(
    'teams', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'name', t.name,
          'players', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'player_id', tp.player_id,
                'player_name', me.player_name,
                'assignment', tp.assignment
              )
              order by case when tp.assignment = 'GOALKEEPER' then 0 else 1 end, me.player_name
            )
            from public.team_players tp
            join public.match_entries me on me.match_id = tp.match_id and me.player_id = tp.player_id
            where tp.team_id = t.id
          ), '[]'::jsonb)
        )
        order by t.sort_order
      )
      from public.teams t
      where t.match_id = p_match_id
    ), '[]'::jsonb),
    'reserves', coalesce((
      select jsonb_agg(
        jsonb_build_object('player_id', me.player_id, 'player_name', me.player_name)
        order by me.player_name
      )
      from public.match_entries me
      where me.match_id = p_match_id and me.assignment_status = 'reserve'
    ), '[]'::jsonb)
  ) into v_snapshot;

  insert into public.match_draw_history (
    match_id,
    group_id,
    version,
    team_count,
    line_players_per_team,
    snapshot,
    created_by
  )
  values (
    p_match_id,
    v_match.group_id,
    v_new_version,
    p_team_count,
    p_line_players_per_team,
    v_snapshot,
    auth.uid()
  );

  return v_new_version;
end;
$$;

revoke all on function public.confirm_match_draw(uuid, integer, integer, uuid[], uuid[]) from public;
grant execute on function public.confirm_match_draw(uuid, integer, integer, uuid[], uuid[]) to authenticated;
