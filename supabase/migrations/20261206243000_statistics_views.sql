create or replace view public.group_player_statistics
with (security_invoker = true)
as
with attendance_counts as (
  select
    me.player_id,
    count(*)::integer as matches_played
  from public.match_entries me
  join public.matches m on m.id = me.match_id
  where m.status = 'finished'
    and me.attendance = true
  group by me.player_id
),
goal_counts as (
  select
    g.player_id,
    count(*)::integer as goals_count
  from public.goals g
  join public.matches m on m.id = g.match_id
  where m.status = 'finished'
  group by g.player_id
),
card_counts as (
  select
    c.player_id,
    count(*) filter (where c.card_type = 'YELLOW')::integer as yellow_cards_count,
    count(*) filter (where c.card_type = 'RED')::integer as red_cards_count
  from public.cards c
  join public.matches m on m.id = c.match_id
  where m.status = 'finished'
  group by c.player_id
)
select
  p.id as player_id,
  p.group_id,
  p.profile_id,
  p.name as player_name,
  p.role,
  p.position,
  p.shirt_number,
  p.age,
  p.active,
  coalesce(ac.matches_played, 0) as matches_played,
  coalesce(gc.goals_count, 0) as goals_count,
  coalesce(cc.yellow_cards_count, 0) as yellow_cards_count,
  coalesce(cc.red_cards_count, 0) as red_cards_count
from public.players p
left join attendance_counts ac on ac.player_id = p.id
left join goal_counts gc on gc.player_id = p.id
left join card_counts cc on cc.player_id = p.id;

create or replace view public.global_player_statistics
with (security_invoker = true)
as
select
  pr.id as profile_id,
  pr.display_name,
  pr.position,
  count(distinct gps.group_id)::integer as groups_count,
  coalesce(sum(gps.matches_played), 0)::integer as matches_played,
  coalesce(sum(gps.goals_count), 0)::integer as goals_count,
  coalesce(sum(gps.yellow_cards_count), 0)::integer as yellow_cards_count,
  coalesce(sum(gps.red_cards_count), 0)::integer as red_cards_count
from public.profiles pr
left join public.group_player_statistics gps on gps.profile_id = pr.id
group by pr.id, pr.display_name, pr.position;

grant select on public.group_player_statistics to authenticated;
grant select on public.global_player_statistics to authenticated;
