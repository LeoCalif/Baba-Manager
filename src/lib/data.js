import { supabase } from './supabase'

function initialsFor(name) {
  return name.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
}

function mapGroup(row, index) {
  const adminNames = Object.fromEntries(
    (row.group_admins ?? []).map((admin) => [admin.profile_id, admin.profiles?.display_name ?? 'Administrador']),
  )

  return {
    id: row.id,
    name: row.name,
    weekday: row.weekday,
    time: row.time.slice(0, 5),
    location: row.location,
    adminIds: (row.group_admins ?? []).map((admin) => admin.profile_id),
    adminNames,
    players: (row.players ?? []).map((player, playerIndex) => ({
      id: player.id,
      profileId: player.profile_id,
      name: player.name,
      role: player.role,
      position: player.position ?? null,
      shirtNumber: player.shirt_number ?? null,
      age: player.age ?? null,
      initials: initialsFor(player.name),
      color: ['lilac', 'peach', 'blue', 'green', 'wine'][playerIndex % 5],
      active: player.active,
    })),
    colorIndex: index,
  }
}

function mapMatch(row) {
  const entries = (row.match_entries ?? []).map((entry) => ({
    playerId: entry.player_id,
    profileId: entry.players?.profile_id ?? null,
    playerName: entry.player_name ?? entry.players?.name ?? 'Jogador',
    role: entry.player_role ?? entry.players?.role ?? 'player',
    position: entry.players?.position ?? null,
    shirtNumber: entry.players?.shirt_number ?? null,
    age: entry.players?.age ?? null,
    attendance: entry.attendance,
    assignmentStatus: entry.assignment_status ?? 'unassigned',
    team: entry.team,
    goals: entry.goals,
    yellowCards: entry.yellow_cards,
    redCards: entry.red_cards,
  }))

  const entryByPlayerId = new Map(entries.map((entry) => [entry.playerId, entry]))

  const teams = [...(row.teams ?? [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((team) => ({
      id: team.id,
      name: team.name,
      color: team.color,
      sortOrder: team.sort_order,
      players: [...(team.team_players ?? [])]
        .map((tp) => {
          const entry = entryByPlayerId.get(tp.player_id)
          return {
            id: tp.id,
            playerId: tp.player_id,
            playerName: entry?.playerName ?? 'Jogador',
            position: entry?.position ?? null,
            shirtNumber: entry?.shirtNumber ?? null,
            assignment: tp.assignment,
          }
        })
        .sort((a, b) => {
          if (a.assignment !== b.assignment) return a.assignment === 'GOALKEEPER' ? -1 : 1
          return a.playerName.localeCompare(b.playerName, 'pt-BR')
        }),
    }))

  const teamById = new Map(teams.map((team) => [team.id, team]))

  const goalEvents = [...(row.goals ?? [])]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((goal) => ({
      id: goal.id,
      type: 'GOAL',
      playerId: goal.player_id,
      playerName: entryByPlayerId.get(goal.player_id)?.playerName ?? 'Jogador',
      teamId: goal.team_id,
      teamName: goal.team_id ? (teamById.get(goal.team_id)?.name ?? entryByPlayerId.get(goal.player_id)?.team ?? '') : (entryByPlayerId.get(goal.player_id)?.team ?? ''),
      createdAt: goal.created_at,
    }))

  const cardEvents = [...(row.cards ?? [])]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((card) => ({
      id: card.id,
      type: card.card_type,
      playerId: card.player_id,
      playerName: entryByPlayerId.get(card.player_id)?.playerName ?? 'Jogador',
      teamName: entryByPlayerId.get(card.player_id)?.team ?? '',
      createdAt: card.created_at,
    }))

  const drawHistory = [...(row.match_draw_history ?? [])]
    .sort((a, b) => b.version - a.version)

  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    date: row.match_date,
    time: row.match_time.slice(0, 5),
    location: row.location,
    status: row.status,
    teamCount: row.team_count ?? 2,
    linePlayersPerTeam: row.line_players_per_team ?? 5,
    drawVersion: row.draw_version ?? 0,
    drawnAt: row.drawn_at ?? null,
    players: entries,
    teams,
    goalEvents,
    cardEvents,
    drawHistory,
  }
}

export async function loadAppData(userId) {
  const [
    profileResult,
    groupsResult,
    matchesResult,
    requestsResult,
    globalStatsResult,
    groupStatsResult,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).single(),
    supabase.from('groups')
      .select('*, group_admins(profile_id, profiles(display_name)), players(*), group_members(profile_id)')
      .eq('status', 'approved')
      .order('created_at'),
    supabase.from('matches')
      .select('*, match_entries(*, players(name, role, position, shirt_number, age, profile_id)), teams(*, team_players(id, player_id, assignment)), goals(id, player_id, team_id, registered_by, created_at), cards(id, player_id, card_type, registered_by, created_at), match_draw_history(id, version, team_count, line_players_per_team, snapshot, created_at)')
      .order('match_date', { ascending: false }),
    supabase.from('group_requests')
      .select('*, profiles!group_requests_requester_id_fkey(display_name)')
      .order('created_at', { ascending: false }),
    supabase.from('global_player_statistics')
      .select('*')
      .eq('profile_id', userId)
      .maybeSingle(),
    supabase.from('group_player_statistics')
      .select('*'),
  ])

  for (const result of [
    profileResult,
    groupsResult,
    matchesResult,
    requestsResult,
    globalStatsResult,
    groupStatsResult,
  ]) {
    if (result.error) throw result.error
  }

  return {
    profile: profileResult.data,
    groups: groupsResult.data.map(mapGroup),
    matches: matchesResult.data.map(mapMatch),
    requests: requestsResult.data.map((request) => ({
      id: request.id,
      name: request.name,
      weekday: request.weekday,
      time: request.time.slice(0, 5),
      location: request.location,
      status: request.status,
      requesterId: request.requester_id,
      requesterName: request.profiles?.display_name ?? 'Usuário',
      createdAt: request.created_at,
    })),
    globalStats: globalStatsResult.data ?? {
      profile_id: userId,
      groups_count: 0,
      matches_played: 0,
      goals_count: 0,
      yellow_cards_count: 0,
      red_cards_count: 0,
    },
    groupPlayerStats: groupStatsResult.data ?? [],
  }
}

export async function updateProfile(userId, details) {
  const payload = {
    display_name: details.displayName.trim(),
    position: details.position || null,
    birth_date: details.birthDate || null,
    height: details.height ? Number(details.height) : null,
    weight: details.weight ? Number(details.weight) : null,
    neighborhood: details.neighborhood?.trim() || null,
  }
  const { error } = await supabase.from('profiles').update(payload).eq('id', userId)
  if (error) throw error
}

export async function createMatch(group, details, userId) {
  const { data: match, error } = await supabase.from('matches').insert({
    group_id: group.id,
    title: details.title,
    match_date: details.date,
    match_time: details.time,
    location: details.location,
    team_count: Number(details.teamCount) || 2,
    line_players_per_team: Number(details.linePlayersPerTeam) || 5,
    created_by: userId ?? null,
  }).select('id').single()
  if (error) throw error

  const entries = group.players.filter((player) => player.active).map((player) => ({
    match_id: match.id,
    player_id: player.id,
    player_name: player.name,
    player_role: player.role,
  }))
  if (entries.length) {
    const { error: entryError } = await supabase.from('match_entries').insert(entries)
    if (entryError) throw entryError
  }
  return match.id
}

export async function updateMatchRoster(matchId, group) {
  const entries = group.players.filter((player) => player.active).map((player) => ({
    match_id: matchId,
    player_id: player.id,
    player_name: player.name,
    player_role: player.role,
  }))
  if (!entries.length) return

  const { error } = await supabase.from('match_entries')
    .upsert(entries, { onConflict: 'match_id,player_id', ignoreDuplicates: true })
  if (error) throw error
}

export async function setMatchAttendance(matchId, playerId, attendance) {
  const { error } = await supabase.rpc('set_match_attendance', {
    p_match_id: matchId,
    p_player_id: playerId,
    p_attendance: attendance,
  })
  if (error) throw error
}

export async function confirmMatchDraw(matchId, teamCount, linePlayersPerTeam, goalkeeperIds, linePlayerIds) {
  const { data, error } = await supabase.rpc('confirm_match_draw', {
    p_match_id: matchId,
    p_team_count: teamCount,
    p_line_players_per_team: linePlayersPerTeam,
    p_goalkeeper_ids: goalkeeperIds,
    p_line_player_ids: linePlayerIds,
  })
  if (error) throw error
  return data
}

export async function registerGoal(matchId, playerId) {
  const { data, error } = await supabase.rpc('register_goal', {
    p_match_id: matchId,
    p_player_id: playerId,
  })
  if (error) throw error
  return data
}

export async function removeGoal(goalId) {
  const { error } = await supabase.rpc('remove_goal', {
    p_goal_id: goalId,
  })
  if (error) throw error
}

export async function removeLastGoal(matchId, playerId) {
  const { error } = await supabase.rpc('remove_last_goal', {
    p_match_id: matchId,
    p_player_id: playerId,
  })
  if (error) throw error
}

export async function setPlayerGoals(matchId, playerId, targetCount) {
  const { error } = await supabase.rpc('set_player_goals', {
    p_match_id: matchId,
    p_player_id: playerId,
    p_target_count: targetCount,
  })
  if (error) throw error
}

export async function registerCard(matchId, playerId, cardType) {
  const { data, error } = await supabase.rpc('register_card', {
    p_match_id: matchId,
    p_player_id: playerId,
    p_card_type: cardType,
  })
  if (error) throw error
  return data
}

export async function removeCard(cardId) {
  const { error } = await supabase.rpc('remove_card', {
    p_card_id: cardId,
  })
  if (error) throw error
}

export async function removeLastCard(matchId, playerId, cardType) {
  const { error } = await supabase.rpc('remove_last_card', {
    p_match_id: matchId,
    p_player_id: playerId,
    p_card_type: cardType,
  })
  if (error) throw error
}

export async function startMatch(matchId) {
  const { error } = await supabase.rpc('start_match', { p_match_id: matchId })
  if (error) throw error
}

export async function finishMatch(matchId) {
  const { error } = await supabase.rpc('finish_match', { p_match_id: matchId })
  if (error) throw error
}

export async function cancelMatch(matchId) {
  const { error } = await supabase.rpc('cancel_match', { p_match_id: matchId })
  if (error) throw error
}

export async function savePlayer(groupId, details) {
  const payload = {
    name: details.name.trim(),
    role: details.role,
    position: details.position || null,
    shirt_number: details.shirtNumber ? Number(details.shirtNumber) : null,
    age: details.age ? Number(details.age) : null,
  }
  const query = details.id
    ? supabase.from('players').update(payload).eq('id', details.id)
    : supabase.from('players').insert({ ...payload, group_id: groupId })
  const { error } = await query
  if (error) throw error
}

export async function setPlayerActive(playerId, active) {
  const { error } = await supabase.from('players').update({ active }).eq('id', playerId)
  if (error) throw error
}

export async function deactivatePlayer(playerId) {
  return setPlayerActive(playerId, false)
}

export async function submitGroupRequest(userId, details) {
  const { error } = await supabase.from('group_requests').insert({
    requester_id: userId,
    name: details.name.trim(),
    weekday: details.weekday,
    time: details.time,
    location: details.location.trim(),
  })
  if (error) throw error
}

export async function createGroup(details) {
  const { data, error } = await supabase.rpc('create_group', {
    p_name: details.name.trim(),
    p_weekday: details.weekday,
    p_time: details.time,
    p_location: details.location.trim(),
  })
  if (error) throw error
  return data
}

export async function deletePendingGroupRequest(requestId) {
  const { data, error } = await supabase.from('group_requests')
    .delete()
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('A solicitação não está mais pendente ou você não tem permissão para excluí-la.')
}

export async function reviewGroupRequest(requestId, approved) {
  if (approved) {
    const { error } = await supabase.rpc('approve_group_request', { request_id: requestId })
    if (error) throw error
    return
  }
  const { error } = await supabase.from('group_requests')
    .update({ status: 'rejected' })
    .eq('id', requestId)
  if (error) throw error
}
