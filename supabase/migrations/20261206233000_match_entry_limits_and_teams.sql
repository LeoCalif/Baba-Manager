update public.match_entries
set team = 'Time 1'
where team = 'Time A';

update public.match_entries
set team = 'Time 2'
where team = 'Time B';

create or replace function public.enforce_match_entry_card_limits()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.yellow_cards < 0 or new.yellow_cards > 2 then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de dois cartões amarelos por partida.';
    end if;
    if new.red_cards < 0 or new.red_cards > 1 then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de um cartão vermelho por partida.';
    end if;
  else
    if new.yellow_cards is distinct from old.yellow_cards
      and (new.yellow_cards < 0 or new.yellow_cards > 2) then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de dois cartões amarelos por partida.';
    end if;
    if new.red_cards is distinct from old.red_cards
      and (new.red_cards < 0 or new.red_cards > 1) then
      raise exception using errcode = '23514', message = 'A quantidade máxima é de um cartão vermelho por partida.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_match_entry_card_limits on public.match_entries;
create trigger enforce_match_entry_card_limits
before insert or update of yellow_cards, red_cards
on public.match_entries
for each row
execute function public.enforce_match_entry_card_limits();
