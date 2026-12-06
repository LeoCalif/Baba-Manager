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
      initials: initialsFor(player.name),
      color: ['lilac', 'peach', 'blue', 'green', 'wine'][playerIndex % 5],
      active: player.active,
    })),
    colorIndex: index,
  }
}

function mapMatch(row) {
  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    date: row.match_date,
    time: row.match_time.slice(0, 5),
    location: row.location,
    status: row.status,
    players: (row.match_entries ?? []).map((entry) => ({
      playerId: entry.player_id,
      profileId: entry.players?.profile_id ?? null,
      playerName: entry.player_name ?? entry.players?.name ?? 'Jogador',
      role: entry.player_role ?? entry.players?.role ?? 'player',
      attendance: entry.attendance,
      team: entry.team,
      goals: entry.goals,
      yellowCards: entry.yellow_cards,
      redCards: entry.red_cards,
    })),
  }
}

export async function loadAppData(userId) {
  const [profileResult, groupsResult, matchesResult, requestsResult] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).single(),
    supabase.from('groups')
      .select('*, group_admins(profile_id, profiles(display_name)), players(*), group_members(profile_id)')
      .eq('status', 'approved')
      .order('created_at'),
    supabase.from('matches')
      .select('*, match_entries(*, players(name, role, profile_id))')
      .order('match_date', { ascending: false }),
    supabase.from('group_requests')
      .select('*, profiles!group_requests_requester_id_fkey(display_name)')
      .order('created_at', { ascending: false }),
  ])

  for (const result of [profileResult, groupsResult, matchesResult, requestsResult]) {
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
  }
}

export async function createMatch(group, details) {
  const { data: match, error } = await supabase.from('matches').insert({
    group_id: group.id,
    title: details.title,
    match_date: details.date,
    match_time: details.time,
    location: details.location,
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

export async function updateMatchEntry(matchId, playerId, updates) {
  const columns = {
    attendance: 'attendance',
    team: 'team',
    goals: 'goals',
    yellowCards: 'yellow_cards',
    redCards: 'red_cards',
  }
  const payload = Object.fromEntries(
    Object.entries(updates).map(([key, value]) => [columns[key], value]),
  )
  const { error } = await supabase.from('match_entries')
    .update(payload)
    .eq('match_id', matchId)
    .eq('player_id', playerId)
  if (error) throw error
}

export async function updateMatchStatus(matchId, status) {
  const { error } = await supabase.from('matches').update({ status }).eq('id', matchId)
  if (error) throw error
}

export async function savePlayer(groupId, details) {
  const payload = { name: details.name.trim(), role: details.role }
  const query = details.id
    ? supabase.from('players').update(payload).eq('id', details.id)
    : supabase.from('players').insert({ ...payload, group_id: groupId })
  const { error } = await query
  if (error) throw error
}

export async function deactivatePlayer(playerId) {
  const { error } = await supabase.from('players').update({ active: false }).eq('id', playerId)
  if (error) throw error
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
