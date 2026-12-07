create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  registered_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists goals_match_id_idx on public.goals (match_id);
create index if not exists goals_group_id_idx on public.goals (group_id);
create index if not exists goals_player_id_idx on public.goals (player_id);

create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  card_type text not null check (card_type in ('YELLOW', 'RED')),
  registered_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists cards_match_id_idx on public.cards (match_id);
create index if not exists cards_group_id_idx on public.cards (group_id);
create index if not exists cards_player_id_idx on public.cards (player_id);

alter table public.goals enable row level security;
alter table public.cards enable row level security;

drop policy if exists "members read goals" on public.goals;
create policy "members read goals" on public.goals
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "group admins manage goals" on public.goals;
create policy "group admins manage goals" on public.goals
  for all to authenticated
  using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

drop policy if exists "members read cards" on public.cards;
create policy "members read cards" on public.cards
  for select to authenticated using (public.can_access_group(group_id));

drop policy if exists "group admins manage cards" on public.cards;
create policy "group admins manage cards" on public.cards
  for all to authenticated
  using (public.is_group_admin(group_id))
  with check (public.is_group_admin(group_id));

-- Backfill existing counter-based events into individual records (idempotent)
do $$
declare
  entry_row record;
  i integer;
  v_registrar uuid;
begin
  for entry_row in
    select
      me.match_id,
      m.group_id,
      me.player_id,
      me.goals,
      me.yellow_cards,
      me.red_cards,
      coalesce(m.created_by, g.created_by) as fallback_registrar
    from public.match_entries me
    join public.matches m on m.id = me.match_id
    join public.groups g on g.id = m.group_id
    where (me.goals > 0 or me.yellow_cards > 0 or me.red_cards > 0)
  loop
    v_registrar := entry_row.fallback_registrar;

    if entry_row.goals > 0 and not exists (
      select 1 from public.goals
      where match_id = entry_row.match_id and player_id = entry_row.player_id
    ) then
      for i in 1..entry_row.goals loop
        insert into public.goals (match_id, group_id, player_id, registered_by)
        values (entry_row.match_id, entry_row.group_id, entry_row.player_id, v_registrar);
      end loop;
    end if;

    if entry_row.yellow_cards > 0 and not exists (
      select 1 from public.cards
      where match_id = entry_row.match_id and player_id = entry_row.player_id and card_type = 'YELLOW'
    ) then
      for i in 1..least(entry_row.yellow_cards, 2) loop
        insert into public.cards (match_id, group_id, player_id, card_type, registered_by)
        values (entry_row.match_id, entry_row.group_id, entry_row.player_id, 'YELLOW', v_registrar);
      end loop;
    end if;

    if entry_row.red_cards > 0 and not exists (
      select 1 from public.cards
      where match_id = entry_row.match_id and player_id = entry_row.player_id and card_type = 'RED'
    ) then
      for i in 1..least(entry_row.red_cards, 1) loop
        insert into public.cards (match_id, group_id, player_id, card_type, registered_by)
        values (entry_row.match_id, entry_row.group_id, entry_row.player_id, 'RED', v_registrar);
      end loop;
    end if;
  end loop;
end;
$$;

create or replace function public.validate_card_insert()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_existing integer;
begin
  if new.card_type = 'YELLOW' then
    select count(*) into v_existing
    from public.cards
    where match_id = new.match_id
      and player_id = new.player_id
      and card_type = 'YELLOW';
    if v_existing >= 2 then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de dois cartões amarelos por partida.';
    end if;
  elsif new.card_type = 'RED' then
    select count(*) into v_existing
    from public.cards
    where match_id = new.match_id
      and player_id = new.player_id
      and card_type = 'RED';
    if v_existing >= 1 then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de um cartão vermelho por partida.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists validate_card_insert on public.cards;
create trigger validate_card_insert
before insert on public.cards
for each row execute function public.validate_card_insert();

create or replace function public.sync_match_entry_goals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match_id uuid := coalesce(new.match_id, old.match_id);
  v_player_id uuid := coalesce(new.player_id, old.player_id);
begin
  update public.match_entries
  set goals = (
    select count(*)::integer
    from public.goals
    where match_id = v_match_id and player_id = v_player_id
  )
  where match_id = v_match_id and player_id = v_player_id;
  return null;
end;
$$;

drop trigger if exists sync_match_entry_goals on public.goals;
create trigger sync_match_entry_goals
after insert or update or delete on public.goals
for each row execute function public.sync_match_entry_goals();

create or replace function public.sync_match_entry_cards()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match_id uuid := coalesce(new.match_id, old.match_id);
  v_player_id uuid := coalesce(new.player_id, old.player_id);
begin
  update public.match_entries
  set yellow_cards = (
        select count(*)::integer
        from public.cards
        where match_id = v_match_id and player_id = v_player_id and card_type = 'YELLOW'
      ),
      red_cards = (
        select count(*)::integer
        from public.cards
        where match_id = v_match_id and player_id = v_player_id and card_type = 'RED'
      )
  where match_id = v_match_id and player_id = v_player_id;
  return null;
end;
$$;

drop trigger if exists sync_match_entry_cards on public.cards;
create trigger sync_match_entry_cards
after insert or update or delete on public.cards
for each row execute function public.sync_match_entry_cards();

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
    if exists (select 1 from public.goals where match_id = p_match_id and player_id = p_player_id)
       or exists (select 1 from public.cards where match_id = p_match_id and player_id = p_player_id) then
      raise exception 'Remova os gols e cartões deste jogador antes de desmarcar a presença.';
    end if;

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

create or replace function public.register_goal(
  p_match_id uuid,
  p_player_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match record;
  v_team_id uuid;
  v_goal_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;

  select * into v_match from public.matches where id = p_match_id;
  if not found then
    raise exception 'Partida não encontrada.';
  end if;

  if not public.is_group_admin(v_match.group_id) then
    raise exception 'Apenas o administrador do grupo pode registrar gols.';
  end if;

  if v_match.status in ('finished', 'cancelled') then
    raise exception 'Não é possível registrar gols em uma partida encerrada.';
  end if;

  if not exists (
    select 1
    from public.match_entries me
    join public.players p on p.id = me.player_id
    where me.match_id = p_match_id
      and me.player_id = p_player_id
      and me.attendance = true
      and p.group_id = v_match.group_id
  ) then
    raise exception 'Somente jogadores presentes do grupo podem receber gols.';
  end if;

  select tp.team_id into v_team_id
  from public.team_players tp
  where tp.match_id = p_match_id and tp.player_id = p_player_id
  limit 1;

  insert into public.goals (match_id, group_id, player_id, team_id, registered_by)
  values (p_match_id, v_match.group_id, p_player_id, v_team_id, auth.uid())
  returning id into v_goal_id;

  return v_goal_id;
end;
$$;

create or replace function public.remove_goal(p_goal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_goal record;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;

  select g.*, m.status as match_status
  into v_goal
  from public.goals g
  join public.matches m on m.id = g.match_id
  where g.id = p_goal_id;

  if not found then
    raise exception 'Registro de gol não encontrado.';
  end if;

  if not public.is_group_admin(v_goal.group_id) then
    raise exception 'Apenas o administrador do grupo pode remover gols.';
  end if;

  if v_goal.match_status in ('finished', 'cancelled') then
    raise exception 'Não é possível remover gols de uma partida encerrada.';
  end if;

  delete from public.goals where id = p_goal_id;
end;
$$;

create or replace function public.remove_last_goal(
  p_match_id uuid,
  p_player_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_goal_id uuid;
begin
  select g.id into v_goal_id
  from public.goals g
  where g.match_id = p_match_id and g.player_id = p_player_id
  order by g.created_at desc, g.id desc
  limit 1;

  if v_goal_id is null then
    return;
  end if;

  perform public.remove_goal(v_goal_id);
end;
$$;

create or replace function public.set_player_goals(
  p_match_id uuid,
  p_player_id uuid,
  p_target_count integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current integer;
  v_diff integer;
  i integer;
begin
  if p_target_count < 0 or p_target_count > 50 then
    raise exception 'Informe uma quantidade válida de gols (0 a 50).';
  end if;

  select count(*)::integer into v_current
  from public.goals
  where match_id = p_match_id and player_id = p_player_id;

  v_diff := p_target_count - v_current;
  if v_diff > 0 then
    for i in 1..v_diff loop
      perform public.register_goal(p_match_id, p_player_id);
    end loop;
  elsif v_diff < 0 then
    for i in 1..abs(v_diff) loop
      perform public.remove_last_goal(p_match_id, p_player_id);
    end loop;
  end if;
end;
$$;

create or replace function public.register_card(
  p_match_id uuid,
  p_player_id uuid,
  p_card_type text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match record;
  v_card_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;

  if p_card_type not in ('YELLOW', 'RED') then
    raise exception 'Tipo de cartão inválido.';
  end if;

  select * into v_match from public.matches where id = p_match_id;
  if not found then
    raise exception 'Partida não encontrada.';
  end if;

  if not public.is_group_admin(v_match.group_id) then
    raise exception 'Apenas o administrador do grupo pode registrar cartões.';
  end if;

  if v_match.status in ('finished', 'cancelled') then
    raise exception 'Não é possível registrar cartões em uma partida encerrada.';
  end if;

  if not exists (
    select 1
    from public.match_entries me
    join public.players p on p.id = me.player_id
    where me.match_id = p_match_id
      and me.player_id = p_player_id
      and me.attendance = true
      and p.group_id = v_match.group_id
  ) then
    raise exception 'Somente jogadores presentes do grupo podem receber cartões.';
  end if;

  insert into public.cards (match_id, group_id, player_id, card_type, registered_by)
  values (p_match_id, v_match.group_id, p_player_id, p_card_type, auth.uid())
  returning id into v_card_id;

  return v_card_id;
end;
$$;

create or replace function public.remove_card(p_card_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card record;
begin
  if auth.uid() is null then
    raise exception 'Autenticação necessária.';
  end if;

  select c.*, m.status as match_status
  into v_card
  from public.cards c
  join public.matches m on m.id = c.match_id
  where c.id = p_card_id;

  if not found then
    raise exception 'Registro de cartão não encontrado.';
  end if;

  if not public.is_group_admin(v_card.group_id) then
    raise exception 'Apenas o administrador do grupo pode remover cartões.';
  end if;

  if v_card.match_status in ('finished', 'cancelled') then
    raise exception 'Não é possível remover cartões de uma partida encerrada.';
  end if;

  delete from public.cards where id = p_card_id;
end;
$$;

create or replace function public.remove_last_card(
  p_match_id uuid,
  p_player_id uuid,
  p_card_type text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card_id uuid;
begin
  select c.id into v_card_id
  from public.cards c
  where c.match_id = p_match_id
    and c.player_id = p_player_id
    and c.card_type = p_card_type
  order by c.created_at desc, c.id desc
  limit 1;

  if v_card_id is null then
    return;
  end if;

  perform public.remove_card(v_card_id);
end;
$$;

create or replace function public.start_match(p_match_id uuid)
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
    raise exception 'Apenas o administrador do grupo pode iniciar a partida.';
  end if;

  if v_match.status <> 'scheduled' then
    raise exception 'Somente partidas agendadas podem ser iniciadas.';
  end if;

  update public.matches set status = 'in_progress' where id = p_match_id;
end;
$$;

create or replace function public.finish_match(p_match_id uuid)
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
    raise exception 'Apenas o administrador do grupo pode finalizar a partida.';
  end if;

  if v_match.status not in ('scheduled', 'in_progress') then
    raise exception 'Esta partida já foi encerrada.';
  end if;

  if not exists (
    select 1 from public.match_entries
    where match_id = p_match_id and attendance = true
  ) then
    raise exception 'Marque a presença de pelo menos um jogador antes de finalizar a partida.';
  end if;

  if exists (
    select 1
    from public.goals g
    left join public.match_entries me
      on me.match_id = g.match_id and me.player_id = g.player_id
    where g.match_id = p_match_id
      and (me.player_id is null or me.attendance = false)
  ) then
    raise exception 'Existem gols registrados para jogadores sem presença confirmada.';
  end if;

  if exists (
    select 1
    from public.cards c
    left join public.match_entries me
      on me.match_id = c.match_id and me.player_id = c.player_id
    where c.match_id = p_match_id
      and (me.player_id is null or me.attendance = false)
  ) then
    raise exception 'Existem cartões registrados para jogadores sem presença confirmada.';
  end if;

  update public.matches set status = 'finished' where id = p_match_id;
end;
$$;

create or replace function public.cancel_match(p_match_id uuid)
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
    raise exception 'Apenas o administrador do grupo pode cancelar a partida.';
  end if;

  if v_match.status not in ('scheduled', 'in_progress') then
    raise exception 'Não é possível cancelar uma partida já encerrada.';
  end if;

  update public.matches set status = 'cancelled' where id = p_match_id;
end;
$$;

revoke all on function public.register_goal(uuid, uuid) from public;
grant execute on function public.register_goal(uuid, uuid) to authenticated;

revoke all on function public.remove_goal(uuid) from public;
grant execute on function public.remove_goal(uuid) to authenticated;

revoke all on function public.remove_last_goal(uuid, uuid) from public;
grant execute on function public.remove_last_goal(uuid, uuid) to authenticated;

revoke all on function public.set_player_goals(uuid, uuid, integer) from public;
grant execute on function public.set_player_goals(uuid, uuid, integer) to authenticated;

revoke all on function public.register_card(uuid, uuid, text) from public;
grant execute on function public.register_card(uuid, uuid, text) to authenticated;

revoke all on function public.remove_card(uuid) from public;
grant execute on function public.remove_card(uuid) to authenticated;

revoke all on function public.remove_last_card(uuid, uuid, text) from public;
grant execute on function public.remove_last_card(uuid, uuid, text) to authenticated;

revoke all on function public.start_match(uuid) from public;
grant execute on function public.start_match(uuid) to authenticated;

revoke all on function public.finish_match(uuid) from public;
grant execute on function public.finish_match(uuid) to authenticated;

revoke all on function public.cancel_match(uuid) from public;
grant execute on function public.cancel_match(uuid) to authenticated;
