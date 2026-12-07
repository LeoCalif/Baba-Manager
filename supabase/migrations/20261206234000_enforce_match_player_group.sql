create or replace function public.ensure_match_entry_player_in_group()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1
    from public.matches m
    join public.players p on p.id = new.player_id
    where m.id = new.match_id
      and p.group_id = m.group_id
  ) then
    raise exception using
      errcode = '23514',
      message = 'O jogador precisa fazer parte do grupo desta partida.';
  end if;

  return new;
end;
$$;

drop trigger if exists ensure_match_entry_player_in_group on public.match_entries;
create trigger ensure_match_entry_player_in_group
before insert or update of match_id, player_id
on public.match_entries
for each row
execute function public.ensure_match_entry_player_in_group();
