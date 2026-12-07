import { useCallback, useEffect, useState } from 'react'
import MatchDrawSection from './components/MatchDrawSection'
import PwaInstallDialog from './components/PwaInstallDialog'
import {
  PLAYER_POSITIONS,
  calculateAgeFromBirthDate,
  getPositionLabel,
  getPositionShort,
} from './lib/constants'
import {
  cancelMatch as cancelMatchRpc,
  confirmMatchDraw as confirmMatchDrawRpc,
  createGroup as insertGroup,
  createMatch as insertMatch,
  deactivatePlayer as persistPlayerDeactivation,
  deletePendingGroupRequest as removePendingGroupRequest,
  finishMatch as finishMatchRpc,
  loadAppData,
  registerCard as registerCardRpc,
  registerGoal as registerGoalRpc,
  removeCard as removeCardRpc,
  removeGoal as removeGoalRpc,
  removeLastCard as removeLastCardRpc,
  removeLastGoal as removeLastGoalRpc,
  reviewGroupRequest as persistRequestReview,
  savePlayer as persistPlayer,
  setMatchAttendance as setMatchAttendanceRpc,
  setPlayerActive as persistPlayerActivation,
  setPlayerGoals as setPlayerGoalsRpc,
  startMatch as startMatchRpc,
  submitGroupRequest as insertGroupRequest,
  updateMatchRoster as persistMatchRoster,
  updateProfile as persistProfile,
} from './lib/data'
import { isSupabaseConfigured } from './lib/supabase'
import './App.css'

const mainNavigation = [
  { id: 'overview', label: 'Visão geral', icon: 'grid' },
  { id: 'groups', label: 'Grupos', icon: 'users' },
]

const groupNavigation = [
  { id: 'group-home', label: 'Resumo', icon: 'grid' },
  { id: 'group-matches', label: 'Partidas', icon: 'calendar' },
  { id: 'group-roster', label: 'Elenco', icon: 'users' },
  { id: 'group-stats', label: 'Estatísticas', icon: 'chart' },
]

const avatarColors = ['lilac', 'peach', 'blue', 'green', 'wine']
const recurringWeekdays = {
  'Todo domingo': 0,
  'Toda segunda-feira': 1,
  'Toda terça-feira': 2,
  'Toda quarta-feira': 3,
  'Toda quinta-feira': 4,
  'Toda sexta-feira': 5,
  'Todo sábado': 6,
}

function getNextSunday() {
  const date = new Date()
  date.setDate(date.getDate() + ((7 - date.getDay()) % 7))
  date.setHours(0, 0, 0, 0)
  return date
}

function toDateInputValue(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

function groupIsScheduledOn(group, date) {
  return recurringWeekdays[group.weekday] === date.getDay()
}

function formatDate(dateString, options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Intl.DateTimeFormat('pt-BR', options).format(new Date(`${dateString}T12:00:00`))
}

function formatEventTime(isoString) {
  if (!isoString) return ''
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(isoString))
}

function getEmptyStatistics() {
  return { matches: 0, goals: 0, yellowCards: 0, redCards: 0 }
}

function aggregateStatistics(matches) {
  const byPlayer = new Map()
  let finishedMatches = 0

  for (const match of matches) {
    if (match.status !== 'finished') continue
    finishedMatches += 1
    for (const entry of match.players) {
      const current = byPlayer.get(entry.playerId) ?? {
        playerId: entry.playerId,
        profileId: entry.profileId,
        name: entry.playerName,
        matches: 0,
        goals: 0,
        yellowCards: 0,
        redCards: 0,
      }
      if (entry.attendance) current.matches += 1
      current.goals += entry.goals
      current.yellowCards += entry.yellowCards
      current.redCards += entry.redCards
      byPlayer.set(entry.playerId, current)
    }
  }

  return { byPlayer, finishedMatches }
}

function buildGroupStatsMap(group, matches, groupPlayerStats, filterMode) {
  if (filterMode === 'all' && groupPlayerStats.length > 0) {
    const map = new Map()
    for (const row of groupPlayerStats) {
      if (row.group_id !== group.id) continue
      map.set(row.player_id, {
        playerId: row.player_id,
        profileId: row.profile_id,
        name: row.player_name,
        matches: row.matches_played,
        goals: row.goals_count,
        yellowCards: row.yellow_cards_count,
        redCards: row.red_cards_count,
      })
    }
    const finishedMatches = matches.filter((match) => match.status === 'finished').length
    return { byPlayer: map, finishedMatches }
  }
  return aggregateStatistics(matches)
}

const iconPaths = {
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="16" rx="2.5" /><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01" /></>,
  users: <><path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20" /><circle cx="9.5" cy="7" r="4" /><path d="M17 11a4 4 0 0 0 0-8M21 20v-1.5a4 4 0 0 0-3-3.87" /></>,
  chart: <><path d="M4 19.5h16M6.5 16v-4M12 16V6M17.5 16v-7" /><circle cx="6.5" cy="10" r="1" /><circle cx="17.5" cy="7" r="1" /></>,
  bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
  back: <><path d="M19 12H5M11 18l-6-6 6-6" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
  whistle: <><path d="M4 11h7a5 5 0 1 1-4.9 6H4zM11 11l1-4h5l2 4M16 7V4h3" /><circle cx="14" cy="15" r="1.5" /></>,
  goal: <><circle cx="12" cy="12" r="9" /><path d="m8 6 4 2 4-2M5 10l3 2-1 5m12-7-3 2 1 5m-8 1 3-2 3 2" /></>,
}

function Icon({ name, size = 20, className }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  )
}

function App({ session, signOut }) {
  const [activePage, setActivePage] = useState('overview')
  const [profile, setProfile] = useState(null)
  const [groups, setGroups] = useState([])
  const [selectedGroupId, setSelectedGroupId] = useState(null)
  const [matches, setMatches] = useState([])
  const [todayDate, setTodayDate] = useState(() => toDateInputValue(new Date()))
  const [selectedMatchId, setSelectedMatchId] = useState(null)
  const [groupRequests, setGroupRequests] = useState([])
  const [globalStats, setGlobalStats] = useState({
    groups_count: 0,
    matches_played: 0,
    goals_count: 0,
    yellow_cards_count: 0,
    red_cards_count: 0,
  })
  const [groupPlayerStats, setGroupPlayerStats] = useState([])
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [isLoading, setLoading] = useState(true)
  const [isRequestDialogOpen, setRequestDialogOpen] = useState(false)
  const [isMatchDialogOpen, setMatchDialogOpen] = useState(false)
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [installPromptEvent, setInstallPromptEvent] = useState(null)
  const [isInstalledPwa, setIsInstalledPwa] = useState(() => (
    typeof window !== 'undefined'
    && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true)
  ))
  const [isInstallDialogOpen, setInstallDialogOpen] = useState(false)

  const currentUserId = session?.user?.id
  const activeUserName = profile?.display_name || session?.user?.email || 'Usuário'
  const isPlatformAdmin = profile?.is_platform_admin === true
  const group = groups.find((item) => item.id === selectedGroupId) ?? groups[0]
  const groupMatches = group ? matches.filter((match) => match.groupId === group.id) : []
  const managedGroups = groups.filter((item) => item.adminIds.includes(currentUserId))
  const memberGroups = groups.filter((item) => item.players.some((player) => player.profileId === currentUserId && player.active))
  const canManageGroup = group?.adminIds.includes(currentUserId) ?? false
  const currentMatch = matches.find((match) => match.id === selectedMatchId)

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPromptEvent(event)
    }
    const handleAppInstalled = () => {
      setIsInstalledPwa(true)
      setInstallPromptEvent(null)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  async function triggerInstallPrompt() {
    if (!installPromptEvent) {
      setInstallDialogOpen(true)
      return
    }
    await installPromptEvent.prompt()
    const choice = await installPromptEvent.userChoice
    if (choice?.outcome === 'accepted') {
      setIsInstalledPwa(true)
    }
    setInstallPromptEvent(null)
  }

  const refreshData = useCallback(async () => {
    if (!currentUserId) return
    const data = await loadAppData(currentUserId)
    setProfile(data.profile)
    setGroups(data.groups)
    setMatches(data.matches)
    setGroupRequests(data.requests)
    setGlobalStats(data.globalStats)
    setGroupPlayerStats(data.groupPlayerStats)
    if (selectedGroupId && !data.groups.some((item) => item.id === selectedGroupId)) {
      setSelectedGroupId(data.groups[0]?.id ?? null)
    } else if (!selectedGroupId && data.groups.length) {
      setSelectedGroupId(data.groups[0].id)
    }
    setLoadError('')
  }, [currentUserId, selectedGroupId])

  useEffect(() => {
    let active = true
    async function load() {
      if (!currentUserId) {
        setLoading(false)
        return
      }
      setLoading(true)
      try {
        const data = await loadAppData(currentUserId)
        if (!active) return
        setProfile(data.profile)
        setGroups(data.groups)
        setMatches(data.matches)
        setGroupRequests(data.requests)
        setGlobalStats(data.globalStats)
        setGroupPlayerStats(data.groupPlayerStats)
        setSelectedGroupId((current) => current && data.groups.some((item) => item.id === current) ? current : data.groups[0]?.id ?? null)
        setLoadError('')
      } catch (error) {
        if (active) setLoadError(error.message || 'Não foi possível carregar os dados do Supabase.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => { active = false }
  }, [currentUserId])

  const runDatabaseAction = useCallback(async (action) => {
    try {
      await action()
      await refreshData()
      setActionError('')
      return ''
    } catch (error) {
      const message = error.message || 'Não foi possível salvar. Tente novamente.'
      setActionError(message)
      return message
    }
  }, [refreshData])

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined

    async function createMatchesForToday() {
      const now = new Date()
      const currentMinutes = now.getHours() * 60 + now.getMinutes()
      const date = toDateInputValue(now)
      setTodayDate((currentDate) => currentDate === date ? currentDate : date)
      const dueGroups = groups.filter((item) => {
        const [hour, minute] = item.time.split(':').map(Number)
        return item.adminIds.includes(currentUserId) && groupIsScheduledOn(item, now) && currentMinutes >= hour * 60 + minute
      })

      for (const item of dueGroups) {
        if (matches.some((match) => match.groupId === item.id && match.date === date)) continue
        await runDatabaseAction(() => insertMatch(item, {
          title: `Baba de ${formatDate(date, { weekday: 'long' })}`,
          date,
          time: item.time,
          location: item.location,
          teamCount: 2,
          linePlayersPerTeam: 5,
        }, currentUserId))
      }
    }

    createMatchesForToday()
    const timerId = window.setInterval(createMatchesForToday, 30_000)
    return () => window.clearInterval(timerId)
  }, [groups, matches, currentUserId, runDatabaseAction])

  function navigateTo(page) {
    setActivePage(page)
  }

  function openGroup(selectedGroup, page = 'group-home') {
    setSelectedGroupId(selectedGroup.id)
    setActivePage(page)
  }

  function openTodayItem(todayGroup, todayMatch) {
    setSelectedGroupId(todayGroup.id)
    if (todayMatch) {
      setSelectedMatchId(todayMatch.id)
      setActivePage('match-detail')
      return
    }
    setActivePage('group-home')
  }

  function pageTitle() {
    if (activePage === 'profile') return 'Meu perfil'
    if (activePage === 'group-list-managed') return 'Grupos que você gerencia'
    if (activePage === 'group-list-member') return 'Grupos que você faz parte'
    if (activePage.startsWith('group-') || activePage === 'match-detail') return group?.name ?? 'Seus grupos'
    return mainNavigation.find((item) => item.id === activePage)?.label ?? 'Visão geral'
  }

  async function saveProfile(profileDetails) {
    if (!profileDetails.displayName.trim()) return 'Informe seu nome.'
    return runDatabaseAction(() => persistProfile(currentUserId, profileDetails))
  }

  async function createMatch(matchDetails) {
    if (groupMatches.some((match) => match.date === matchDetails.date)) {
      return 'Já existe uma partida deste grupo nessa data. Escolha outra data.'
    }

    return runDatabaseAction(async () => {
      const id = await insertMatch(group, matchDetails, currentUserId)
      setSelectedMatchId(id)
      setMatchDialogOpen(false)
      setActivePage('match-detail')
    })
  }

  async function savePlayer(playerDetails) {
    if (!playerDetails.name.trim()) return 'Informe o nome do jogador.'
    const duplicate = group.players.some((player) =>
      player.id !== playerDetails.id && player.name.trim().toLocaleLowerCase('pt-BR') === playerDetails.name.trim().toLocaleLowerCase('pt-BR'),
    )
    if (duplicate) return 'Já existe um jogador com esse nome no elenco.'

    return runDatabaseAction(() => persistPlayer(group.id, playerDetails))
  }

  function deactivatePlayer(playerId) {
    return runDatabaseAction(() => persistPlayerDeactivation(playerId))
  }

  function reactivatePlayer(playerId) {
    return runDatabaseAction(() => persistPlayerActivation(playerId, true))
  }

  async function submitGroupRequest(requestDetails) {
    const normalizedName = requestDetails.name.trim().toLocaleLowerCase('pt-BR')
    const groupExists = groups.some((item) => item.name.toLocaleLowerCase('pt-BR') === normalizedName)
    const conflictingRequest = groupRequests.find((request) =>
      request.status === 'pending' && request.name.toLocaleLowerCase('pt-BR') === normalizedName,
    )
    if (!isPlatformAdmin && managedGroups.length > 0) return 'Você já administra um grupo. Fale com o administrador global se precisar de outro.'
    if (groupExists || (conflictingRequest && conflictingRequest.requesterId !== currentUserId)) {
      return 'Já existe um grupo ou uma solicitação pendente com esse nome.'
    }

    if (isPlatformAdmin) {
      return runDatabaseAction(async () => {
        const newGroupId = await insertGroup(requestDetails)
        setSelectedGroupId(newGroupId)
        setActivePage('group-home')
        setRequestDialogOpen(false)
      })
    }

    if (groupRequests.some((request) => request.requesterId === currentUserId && request.status === 'pending')) {
      return 'Você já tem uma solicitação aguardando aprovação.'
    }

    return runDatabaseAction(async () => {
      await insertGroupRequest(currentUserId, requestDetails)
      setRequestDialogOpen(false)
    })
  }

  function reviewGroupRequest(requestId, approved) {
    const request = groupRequests.find((item) => item.id === requestId)
    if (!request || !isPlatformAdmin || request.requesterId === currentUserId || request.status !== 'pending') return
    return runDatabaseAction(() => persistRequestReview(requestId, approved))
  }

  function deleteGroupRequest(requestId) {
    const request = groupRequests.find((item) => item.id === requestId)
    if (!request || request.status !== 'pending') return 'A solicitação não está mais pendente.'
    if (request.requesterId !== currentUserId && !isPlatformAdmin) return 'Você não tem permissão para excluir esta solicitação.'
    return runDatabaseAction(() => removePendingGroupRequest(requestId))
  }

  const today = new Date(`${todayDate}T12:00:00`)
  const todayGroups = groups.filter((item) =>
    (item.adminIds.includes(currentUserId) || item.players.some((player) => player.active && player.profileId === currentUserId))
    && groupIsScheduledOn(item, today),
  )
  const todayItems = todayGroups.map((item) => ({
    group: item,
    match: matches.find((match) => match.groupId === item.id && match.date === todayDate),
  }))

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#inicio" onClick={() => navigateTo('overview')} aria-label="KLIF Baba Manager — início">
          <span className="brand-mark">K</span>
          <span className="brand-copy"><strong>KLIF</strong><span>BABA MANAGER</span></span>
        </a>
        <div className="sidebar-label">MENU PRINCIPAL</div>
        <nav className="side-nav" aria-label="Navegação principal">
          {mainNavigation.map((item) => (
            <button className={`nav-item ${activePage === item.id || (item.id === 'groups' && activePage.startsWith('group-')) || (item.id === 'groups' && activePage === 'match-detail') ? 'is-active' : ''}`} key={item.id} onClick={() => navigateTo(item.id)} type="button">
              <Icon name={item.icon} size={19} /><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="profile-card" onClick={() => navigateTo('profile')} type="button">
            <span className="avatar avatar-lilac">{activeUserName.slice(0, 2).toUpperCase()}</span>
            <span className="profile-copy"><strong>{activeUserName}</strong><small>{isPlatformAdmin ? 'Administrador global' : 'Meu perfil'}</small></span>
            <span className="profile-menu" aria-hidden="true">···</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark">K</span><span>KLIF <strong>BABA MANAGER</strong></span></div>
          <div className="breadcrumb"><span>{activePage.startsWith('group-') || activePage === 'match-detail' ? group?.name ?? 'Seus grupos' : 'Área pessoal'}</span><span className="breadcrumb-divider">/</span><strong>{pageTitle()}</strong></div>
          <div className="topbar-actions">
            {!isInstalledPwa && (
              <button className="pwa-install-pill" onClick={() => (installPromptEvent ? triggerInstallPrompt() : setInstallDialogOpen(true))} type="button">
                Instalar app
              </button>
            )}
            <span className={`demo-pill ${isOnline ? '' : 'is-offline'}`}><span /> {isOnline ? 'Online' : 'Offline'}</span>
            <button className="avatar avatar-lilac top-avatar" onClick={() => navigateTo('profile')} type="button" aria-label="Abrir meu perfil">{activeUserName.slice(0, 2).toUpperCase()}</button>
          </div>
        </header>

        <div className="page-content">
          {loadError && <section className="panel data-error" role="alert"><strong>Não foi possível carregar os dados.</strong><p>{loadError}</p><button className="outline-button" onClick={() => { setLoadError(''); setLoading(true); refreshData().catch((error) => setLoadError(error.message)).finally(() => setLoading(false)) }} type="button">Tentar novamente</button></section>}
          {actionError && <p className="auth-error app-action-error" role="alert">{actionError}</p>}
          {isLoading && <div className="panel loading-panel">Carregando seus dados...</div>}
          {!isLoading && !loadError && activePage === 'overview' && (
            <PersonalOverview
              userName={activeUserName}
              profile={profile}
              isPlatformAdmin={isPlatformAdmin}
              managedGroups={managedGroups}
              memberGroups={memberGroups}
              globalStats={globalStats}
              todayItems={todayItems}
              onOpenToday={openTodayItem}
              onOpenGroups={navigateTo}
            />
          )}
          {!isLoading && !loadError && activePage === 'groups' && (
            <GroupsHub
              managedGroups={managedGroups}
              memberGroups={memberGroups}
              isPlatformAdmin={isPlatformAdmin}
              requests={groupRequests}
              currentUserId={currentUserId}
              onOpenRequest={() => setRequestDialogOpen(true)}
              onOpenList={navigateTo}
              onReview={reviewGroupRequest}
              onDeleteRequest={deleteGroupRequest}
            />
          )}
          {!isLoading && !loadError && activePage === 'group-list-managed' && <GroupList groups={managedGroups} heading="Grupos que você gerencia" role="Administrador" onBack={() => navigateTo('groups')} onOpen={openGroup} />}
          {!isLoading && !loadError && activePage === 'group-list-member' && <GroupList groups={memberGroups} heading="Grupos que você faz parte" role="Jogador" onBack={() => navigateTo('groups')} onOpen={openGroup} />}
          {!isLoading && !loadError && activePage === 'profile' && (
            <ProfilePage
              key={profile?.updated_at ?? profile?.id ?? 'profile'}
              profile={profile}
              userName={activeUserName}
              isPlatformAdmin={isPlatformAdmin}
              groupsManaged={managedGroups}
              groupsJoined={memberGroups}
              globalStats={globalStats}
              isOnline={isOnline}
              isInstalledPwa={isInstalledPwa}
              canPromptInstall={Boolean(installPromptEvent)}
              onOpenInstall={() => (installPromptEvent ? triggerInstallPrompt() : setInstallDialogOpen(true))}
              onOpenGroups={navigateTo}
              onSaveProfile={saveProfile}
              email={session?.user?.email}
              onSignOut={async () => {
                const error = await signOut()
                if (error) setActionError(error.message)
              }}
            />
          )}
          {!isLoading && !loadError && activePage.startsWith('group-') && !activePage.startsWith('group-list-') && group && (
            <GroupWorkspace
              page={activePage}
              group={group}
              matches={groupMatches}
              groupPlayerStats={groupPlayerStats}
              isGroupAdmin={canManageGroup}
              currentUserId={currentUserId}
              currentUserName={activeUserName}
              onNavigate={navigateTo}
              onBack={() => navigateTo('groups')}
              onCreateMatch={() => setMatchDialogOpen(true)}
              onOpenMatch={(matchId) => {
                setSelectedMatchId(matchId)
                setActivePage('match-detail')
              }}
              onSavePlayer={savePlayer}
              onDeactivatePlayer={deactivatePlayer}
              onReactivatePlayer={reactivatePlayer}
            />
          )}
          {!isLoading && !loadError && activePage === 'match-detail' && currentMatch && (
            <MatchDetail
              key={currentMatch.id}
              match={currentMatch}
              group={group}
              canManage={canManageGroup}
              isPlatformAdmin={isPlatformAdmin}
              onBack={() => navigateTo('group-matches')}
              onSetAttendance={(playerId, attendance) => runDatabaseAction(() => setMatchAttendanceRpc(currentMatch.id, playerId, attendance))}
              onConfirmDraw={(teamCount, linePlayersPerTeam, goalkeeperIds, linePlayerIds) =>
                runDatabaseAction(() => confirmMatchDrawRpc(currentMatch.id, teamCount, linePlayersPerTeam, goalkeeperIds, linePlayerIds))}
              onRegisterGoal={(playerId) => runDatabaseAction(() => registerGoalRpc(currentMatch.id, playerId))}
              onRemoveGoal={(goalId) => runDatabaseAction(() => removeGoalRpc(goalId))}
              onRemoveLastGoal={(playerId) => runDatabaseAction(() => removeLastGoalRpc(currentMatch.id, playerId))}
              onSetPlayerGoals={(playerId, targetCount) => runDatabaseAction(() => setPlayerGoalsRpc(currentMatch.id, playerId, targetCount))}
              onRegisterCard={(playerId, cardType) => runDatabaseAction(() => registerCardRpc(currentMatch.id, playerId, cardType))}
              onRemoveCard={(cardId) => runDatabaseAction(() => removeCardRpc(cardId))}
              onRemoveLastCard={(playerId, cardType) => runDatabaseAction(() => removeLastCardRpc(currentMatch.id, playerId, cardType))}
              onStartMatch={() => runDatabaseAction(() => startMatchRpc(currentMatch.id))}
              onFinishMatch={() => runDatabaseAction(() => finishMatchRpc(currentMatch.id))}
              onCancelMatch={() => runDatabaseAction(() => cancelMatchRpc(currentMatch.id))}
              onRefreshPlayers={() => runDatabaseAction(() => persistMatchRoster(currentMatch.id, group))}
            />
          )}
          {!isLoading && !loadError && activePage.startsWith('group-') && !activePage.startsWith('group-list-') && !group && (
            <EmptyState title="Você ainda não faz parte de nenhum grupo." actionLabel="Ver grupos" onAction={() => navigateTo('groups')} />
          )}
          {!isLoading && !loadError && activePage === 'match-detail' && !currentMatch && (
            <EmptyState title="Partida não encontrada" actionLabel="Voltar às partidas" onAction={() => navigateTo('group-matches')} />
          )}
        </div>

        {isRequestDialogOpen && <GroupRequestDialog isPlatformAdmin={isPlatformAdmin} onClose={() => setRequestDialogOpen(false)} onSubmit={submitGroupRequest} />}
        {isMatchDialogOpen && (
          <MatchDialog
            group={group}
            matches={groupMatches}
            onClose={() => setMatchDialogOpen(false)}
            onCreate={createMatch}
          />
        )}
        {isInstallDialogOpen && (
          <PwaInstallDialog
            canPromptInstall={Boolean(installPromptEvent)}
            isInstalled={isInstalledPwa}
            onPromptInstall={triggerInstallPrompt}
            onClose={() => setInstallDialogOpen(false)}
          />
        )}

        <nav className="mobile-nav mobile-main-nav" aria-label="Navegação principal mobile">
          {mainNavigation.map((item) => (
            <button className={`mobile-nav-item ${activePage === item.id || (item.id === 'groups' && activePage.startsWith('group-')) || (item.id === 'groups' && activePage === 'match-detail') ? 'is-active' : ''}`} key={item.id} onClick={() => navigateTo(item.id)} type="button">
              <Icon name={item.icon} size={20} /><span>{item.label}</span>
            </button>
          ))}
          <button className={`mobile-nav-item ${activePage === 'profile' ? 'is-active' : ''}`} onClick={() => navigateTo('profile')} type="button">
            <span className="mobile-user-initials">{activeUserName.slice(0, 2).toUpperCase()}</span><span>Meu perfil</span>
          </button>
        </nav>
      </main>
    </div>
  )
}

function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>
      {action}
    </div>
  )
}

function StatCard({ icon, label, value, detail, tone = 'purple', onClick }) {
  const contents = (
    <>
      <span className={`stat-icon ${tone}`}><Icon name={icon} size={19} /></span>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      <span className="stat-detail">{detail}</span>
    </>
  )
  return onClick
    ? <button className="stat-card personal-stat-card" onClick={onClick} type="button">{contents}</button>
    : <article className="stat-card">{contents}</article>
}

function PersonalOverview({ userName, profile, isPlatformAdmin, managedGroups, memberGroups, globalStats, todayItems, onOpenToday, onOpenGroups }) {
  const positionLabel = getPositionLabel(profile?.position)
  return (
    <>
      <PageHeading
        eyebrow={`ÁREA PESSOAL · ${userName.toUpperCase()}`}
        title="Visão geral"
        description={positionLabel ? `${positionLabel} · Um resumo dos seus grupos, estatísticas globais e agenda de hoje.` : 'Um resumo dos seus grupos, estatísticas globais e agenda de hoje.'}
      />
      {todayItems.length > 0 && (
        <section className="today-matches panel" aria-label="Partidas de hoje">
          <div className="today-matches-heading">
            <div><span className="today-matches-label"><Icon name="calendar" size={15} /> AGENDA DE HOJE</span><h2>{todayItems.length === 1 ? 'Você tem uma partida hoje' : `Você tem ${todayItems.length} partidas hoje`}</h2></div>
          </div>
          <div className="today-match-list">
            {todayItems.map(({ group, match }) => (
              <button className="today-match-link" key={group.id} onClick={() => onOpenToday(group, match)} type="button">
                <span className="today-match-icon"><Icon name="whistle" size={18} /></span>
                <span className="today-match-info"><strong>{group.name}</strong><small>Hoje às {group.time} · {match ? 'Partida criada' : 'Partida programada'}</small></span>
                <span className="today-match-action">{match ? 'Abrir partida' : 'Ver grupo'} <Icon name="arrow" size={15} /></span>
              </button>
            ))}
          </div>
        </section>
      )}
      {isPlatformAdmin && <div className="personal-role-note"><span className="role-tag role-platform">Administrador global da plataforma</span></div>}
      <section className="stats-grid stats-grid-large personal-stats-grid" aria-label="Resumo pessoal">
        <StatCard icon="users" label="Grupos que você faz parte" value={memberGroups.length} detail="Ver grupos" tone="purple" onClick={() => onOpenGroups('group-list-member')} />
        <StatCard icon="whistle" label="Grupos que você administra" value={managedGroups.length} detail="Ver grupos" tone="wine" onClick={() => onOpenGroups('group-list-managed')} />
        <StatCard icon="calendar" label="Partidas globais" value={globalStats?.matches_played ?? 0} detail="em partidas finalizadas" tone="lavender" />
        <StatCard icon="goal" label="Gols globais" value={globalStats?.goals_count ?? 0} detail={`${globalStats?.yellow_cards_count ?? 0} amarelos · ${globalStats?.red_cards_count ?? 0} vermelhos`} tone="dark" />
      </section>
      <p className="prototype-note">As estatísticas globais consolidam automaticamente os dados de partidas finalizadas dos grupos vinculados ao seu perfil.</p>
    </>
  )
}

function GroupsHub({ managedGroups, memberGroups, isPlatformAdmin, requests, currentUserId, onOpenRequest, onOpenList, onReview, onDeleteRequest }) {
  const [requestToDelete, setRequestToDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const myRequests = requests.filter((request) => request.requesterId === currentUserId)
  const pendingRequests = requests.filter((request) => request.status === 'pending')

  async function confirmRequestDeletion() {
    if (!requestToDelete) return
    const message = await onDeleteRequest(requestToDelete.id)
    if (message) {
      setDeleteError(message)
      return
    }
    setRequestToDelete(null)
    setDeleteError('')
  }

  return (
    <>
      <PageHeading
        eyebrow="SEUS ESPAÇOS"
        title="Grupos"
        description="Escolha se quer gerenciar um grupo ou acessar um grupo como jogador."
      />
      <section className="groups-choice-grid">
        <button className="panel groups-choice-card" onClick={() => onOpenList('group-list-managed')} type="button">
          <span className="groups-choice-icon"><Icon name="whistle" size={23} /></span>
          <span className="eyebrow">ADMINISTRAÇÃO</span>
          <strong>Grupos que você gerencia</strong>
          <span className="groups-choice-meta">{managedGroups.length} {managedGroups.length === 1 ? 'grupo' : 'grupos'}</span>
          <span className="groups-choice-open">Abrir lista <Icon name="arrow" size={16} /></span>
        </button>
        <button className="panel groups-choice-card member-choice" onClick={() => onOpenList('group-list-member')} type="button">
          <span className="groups-choice-icon"><Icon name="users" size={23} /></span>
          <span className="eyebrow">PARTICIPAÇÃO</span>
          <strong>Grupos que você faz parte</strong>
          <span className="groups-choice-meta">{memberGroups.length} {memberGroups.length === 1 ? 'grupo' : 'grupos'}</span>
          <span className="groups-choice-open">Abrir lista <Icon name="arrow" size={16} /></span>
        </button>
      </section>
      <section className="group-request-box">
        <div><span className="eyebrow">{isPlatformAdmin ? 'ADMINISTRADOR GLOBAL' : 'QUER CRIAR UM GRUPO?'}</span><p>{isPlatformAdmin ? 'Cadastre o grupo diretamente. Você será adicionado como administrador e jogador.' : 'Envie os dados do novo grupo para aprovação do administrador global.'}</p></div>
        <button className="primary-button" onClick={onOpenRequest} type="button"><Icon name="plus" size={17} /> {isPlatformAdmin ? 'Criar grupo' : 'Solicitar criação'}</button>
      </section>
      {myRequests.map((request) => (
        <section className="panel request-status-card" key={request.id}>
          <div><span className="eyebrow">SOLICITAÇÃO DE GRUPO</span><h2>{request.name}</h2><p>Solicitada por você · {request.weekday} às {request.time}</p></div>
          <div className="request-status-actions">
            <span className={`request-status request-${request.status}`}>{request.status === 'pending' ? 'Aguardando aprovação' : request.status === 'approved' ? 'Aprovada' : 'Recusada'}</span>
            {request.status === 'pending' && <button className="reject-button" onClick={() => { setDeleteError(''); setRequestToDelete(request) }} type="button">Cancelar solicitação</button>}
          </div>
        </section>
      ))}
      {isPlatformAdmin && pendingRequests.length > 0 && (
        <details className="panel approval-queue">
          <summary><span>Solicitações para aprovação</span><span className="queue-count">{pendingRequests.length} pendentes</span></summary>
          {pendingRequests.map((request) => (
            <div className="approval-request" key={request.id}>
              <div><strong>{request.name}</strong><p>Solicitado por {request.requesterName} · {request.weekday}, {request.time}{request.location ? ` · ${request.location}` : ''}</p></div>
              {request.requesterId !== currentUserId
                ? <div className="approval-actions"><button className="reject-button" onClick={() => onReview(request.id, false)} type="button">Recusar</button><button className="approve-button" onClick={() => onReview(request.id, true)} type="button">Aprovar grupo</button><button className="danger-button" onClick={() => { setDeleteError(''); setRequestToDelete(request) }} type="button">Excluir</button></div>
                : <div className="approval-actions"><span className="self-approval-note">Esta é sua solicitação.</span><button className="danger-button" onClick={() => { setDeleteError(''); setRequestToDelete(request) }} type="button">Excluir</button></div>}
            </div>
          ))}
        </details>
      )}
      <p className="prototype-note">Administradores globais podem aprovar vários grupos. Não há limite de grupos por administrador global.</p>
      {requestToDelete && (
        <ConfirmDialog
          title={requestToDelete.requesterId === currentUserId ? 'Cancelar esta solicitação?' : `Excluir solicitação de ${requestToDelete.requesterName}?`}
          description="A solicitação pendente será excluída permanentemente e não poderá mais ser aprovada."
          confirmLabel={requestToDelete.requesterId === currentUserId ? 'Cancelar solicitação' : 'Excluir solicitação'}
          error={deleteError}
          onCancel={() => { setRequestToDelete(null); setDeleteError('') }}
          onConfirm={confirmRequestDeletion}
        />
      )}
    </>
  )
}

function GroupList({ groups, heading, role, onBack, onOpen }) {
  return (
    <>
      <PageHeading
        eyebrow="GRUPOS"
        title={heading}
        description={role === 'Administrador' ? 'Acesse as ferramentas de cada grupo que você administra.' : 'Abra um grupo para consultar partidas, elenco e estatísticas.'}
        action={<button className="outline-button" onClick={onBack} type="button"><Icon name="back" size={16} /> Voltar</button>}
      />
      {groups.length ? (
        <div className="group-list-grid">
          {groups.map((group) => (
            <article className="panel group-list-card" key={group.id}>
              <span className="group-card-icon"><Icon name="whistle" size={21} /></span>
              <div><span className="eyebrow">{role.toUpperCase()}</span><h2>{group.name}</h2><p>{group.weekday} · {group.time}</p><small>{group.players.filter((player) => player.active).length} jogadores · Administradores: {group.adminIds.map((id) => group.adminNames[id] ?? 'Administrador').join(', ')}</small></div>
              <button className="group-open-button" onClick={() => onOpen(group)} type="button">{role === 'Administrador' ? 'Gerenciar grupo' : 'Acessar grupo'} <Icon name="arrow" size={16} /></button>
            </article>
          ))}
        </div>
      ) : <EmptyState title="Nenhum grupo nesta lista." actionLabel="Voltar aos grupos" onAction={onBack} />}
    </>
  )
}

function ProfilePage({
  profile,
  userName,
  email,
  isPlatformAdmin,
  groupsManaged,
  groupsJoined,
  globalStats,
  isOnline,
  isInstalledPwa,
  canPromptInstall,
  onOpenInstall,
  onOpenGroups,
  onSaveProfile,
  onSignOut,
}) {
  const [displayName, setDisplayName] = useState(profile?.display_name ?? userName)
  const [position, setPosition] = useState(profile?.position ?? '')
  const [birthDate, setBirthDate] = useState(profile?.birth_date ?? '')
  const [height, setHeight] = useState(profile?.height ? String(profile.height) : '')
  const [weight, setWeight] = useState(profile?.weight ? String(profile.weight) : '')
  const [neighborhood, setNeighborhood] = useState(profile?.neighborhood ?? '')
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [todayIso] = useState(() => toDateInputValue(new Date()))

  const calculatedAge = calculateAgeFromBirthDate(birthDate)
  const positionLabel = getPositionLabel(profile?.position)

  async function submitProfile(event) {
    event.preventDefault()
    setSaveError('')
    setSaveMessage('')
    setSaving(true)
    const message = await onSaveProfile({
      displayName,
      position,
      birthDate,
      height,
      weight,
      neighborhood,
    })
    setSaving(false)
    if (message) {
      setSaveError(message)
      return
    }
    setSaveMessage('Perfil atualizado com sucesso.')
  }

  return (
    <>
      <PageHeading eyebrow="ÁREA PESSOAL" title="Meu perfil" description="Seus dados pessoais, informações esportivas, estatísticas globais e aplicativo." />
      <section className="panel profile-detail-card">
        <span className="avatar avatar-lilac profile-large-avatar">{userName.slice(0, 2).toUpperCase()}</span>
        <div className="profile-detail-info">
          <span className="eyebrow">USUÁRIO</span>
          <h2>{userName}</h2>
          <p>{email}</p>
          <div className="profile-roles">
            {isPlatformAdmin && <span className="role-tag role-platform">Administrador global</span>}
            {groupsManaged.length > 0 && <span className="role-tag role-admin">Administrador de grupo</span>}
            {groupsJoined.length > 0 && <span className="role-tag role-you">Jogador</span>}
            {positionLabel && <span className="role-tag">{positionLabel}</span>}
            {calculatedAge !== null && <span className="role-tag">{calculatedAge} anos</span>}
          </div>
        </div>
      </section>

      <section className="panel profile-edit-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">DADOS DO JOGADOR</span>
            <h2>Editar perfil</h2>
          </div>
        </div>
        <form className="profile-edit-form" onSubmit={submitProfile}>
          <div className="profile-form-grid">
            <label>
              Nome completo
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={80} required />
            </label>
            <label>
              Posição em que joga
              <select value={position} onChange={(event) => setPosition(event.target.value)}>
                <option value="">Não informada</option>
                {PLAYER_POSITIONS.map((item) => (
                  <option key={item.code} value={item.code}>{item.label}</option>
                ))}
              </select>
            </label>
            <label>
              Data de nascimento {calculatedAge !== null ? `(${calculatedAge} anos)` : ''}
              <input
                type="date"
                value={birthDate}
                onChange={(event) => setBirthDate(event.target.value)}
                min="1920-01-01"
                max={todayIso}
              />
            </label>
            <label>
              Altura (cm)
              <input type="number" min="100" max="250" step="1" placeholder="Ex.: 178" value={height} onChange={(event) => setHeight(event.target.value)} />
            </label>
            <label>
              Peso (kg)
              <input type="number" min="30" max="250" step="0.5" placeholder="Ex.: 74" value={weight} onChange={(event) => setWeight(event.target.value)} />
            </label>
            <label>
              Bairro
              <input type="text" maxLength={80} placeholder="Ex.: Pituba" value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)} />
            </label>
          </div>
          {saveError && <p className="form-error" role="alert">{saveError}</p>}
          {saveMessage && <p className="auth-message" role="status">{saveMessage}</p>}
          <div className="profile-edit-actions">
            <button className="primary-button" disabled={saving} type="submit">
              {saving ? 'Salvando...' : 'Salvar alterações'}
            </button>
          </div>
        </form>
      </section>

      <section className="panel profile-global-stats">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">ESTATÍSTICAS GLOBAIS CONSOLIDADAS</span>
            <h2>Seu histórico na plataforma</h2>
          </div>
        </div>
        <div className="profile-global-grid">
          <div><small>Partidas jogadas</small><strong>{globalStats?.matches_played ?? 0}</strong></div>
          <div><small>Gols</small><strong>{globalStats?.goals_count ?? 0}</strong></div>
          <div><small>Amarelos</small><strong>{globalStats?.yellow_cards_count ?? 0}</strong></div>
          <div><small>Vermelhos</small><strong>{globalStats?.red_cards_count ?? 0}</strong></div>
        </div>
      </section>

      <div className="profile-groups-summary">
        <button className="panel profile-summary-tile" onClick={() => onOpenGroups('group-list-managed')} type="button"><span className="eyebrow">GRUPOS GERENCIADOS</span><strong>{groupsManaged.length}</strong><span>Ver lista <Icon name="arrow" size={14} /></span></button>
        <button className="panel profile-summary-tile" onClick={() => onOpenGroups('group-list-member')} type="button"><span className="eyebrow">GRUPOS COMO JOGADOR</span><strong>{groupsJoined.length}</strong><span>Ver lista <Icon name="arrow" size={14} /></span></button>
      </div>

      <section className="panel profile-pwa-card">
        <div>
          <span className="eyebrow">APLICATIVO PWA</span>
          <h2>{isInstalledPwa ? 'Aplicativo instalado' : 'Instalar no celular ou desktop'}</h2>
          <p>
            Conexão atual: <strong>{isOnline ? 'Online' : 'Offline'}</strong>.{' '}
            {isInstalledPwa
              ? 'Você já está usando o app instalado.'
              : 'Adicione à tela inicial para abrir em tela cheia na quadra.'}
          </p>
        </div>
        {!isInstalledPwa && (
          <button className="outline-button" onClick={onOpenInstall} type="button">
            {canPromptInstall ? 'Instalar agora' : 'Como instalar'}
          </button>
        )}
      </section>

      <button className="outline-button profile-signout" onClick={onSignOut} type="button">Sair da conta</button>
    </>
  )
}

function GroupWorkspace({
  page,
  group,
  matches,
  groupPlayerStats,
  isGroupAdmin,
  currentUserId,
  currentUserName,
  onNavigate,
  onBack,
  onCreateMatch,
  onOpenMatch,
  onSavePlayer,
  onDeactivatePlayer,
  onReactivatePlayer,
}) {
  return (
    <>
      <div className="group-context-header">
        <button className="back-link" onClick={onBack} type="button"><Icon name="back" size={17} /> Meus grupos</button>
        <div className="group-context-title"><span className="group-card-icon"><Icon name="whistle" size={20} /></span><div><span className="eyebrow">{isGroupAdmin ? 'GRUPO QUE VOCÊ GERENCIA' : 'GRUPO QUE VOCÊ FAZ PARTE'}</span><h1>{group.name}</h1><p>{group.weekday} · {group.time}{group.location ? ` · ${group.location}` : ''}</p></div></div>
        <nav className="group-tabs" aria-label={`Seções do grupo ${group.name}`}>
          {groupNavigation.map((item) => <button className={page === item.id || (page === 'match-detail' && item.id === 'group-matches') ? 'is-active' : ''} key={item.id} onClick={() => onNavigate(item.id)} type="button"><Icon name={item.icon} size={17} /><span>{item.label}</span></button>)}
        </nav>
      </div>
      {page === 'group-home' && <GroupHome group={group} matches={matches} isAdmin={isGroupAdmin} onNavigate={onNavigate} onCreateMatch={onCreateMatch} />}
      {page === 'group-matches' && <GroupMatches group={group} matches={matches} isAdmin={isGroupAdmin} onCreateMatch={onCreateMatch} onOpenMatch={onOpenMatch} />}
      {page === 'group-roster' && (
        <GroupRoster
          group={group}
          matches={matches}
          groupPlayerStats={groupPlayerStats}
          isAdmin={isGroupAdmin}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          onSavePlayer={onSavePlayer}
          onDeactivatePlayer={onDeactivatePlayer}
          onReactivatePlayer={onReactivatePlayer}
        />
      )}
      {page === 'group-stats' && <GroupStatistics group={group} matches={matches} groupPlayerStats={groupPlayerStats} />}
      {page === 'match-detail' && <EmptyState title="Selecione uma partida para ver seu registro." actionLabel="Voltar às partidas" onAction={() => onNavigate('group-matches')} />}
    </>
  )
}

function GroupHome({ group, matches, isAdmin, onNavigate, onCreateMatch }) {
  const currentSeason = aggregateStatistics(matches)
  return (
    <>
      <PageHeading eyebrow="ESPAÇO DO GRUPO" title="Painel do grupo" description={isAdmin ? 'Gerencie o elenco e registre os encontros do grupo.' : 'Consulte a agenda, o elenco e o histórico deste grupo.'} />
      <section className="group-home-summary">
        <article className="panel group-summary-card"><span className="stat-icon purple"><Icon name="users" size={19} /></span><span className="eyebrow">ELENCO ATIVO</span><strong>{group.players.filter((player) => player.active).length}</strong><small>jogadores</small><button onClick={() => onNavigate('group-roster')} type="button">Abrir elenco <Icon name="arrow" size={14} /></button></article>
        <article className="panel group-summary-card"><span className="stat-icon wine"><Icon name="calendar" size={19} /></span><span className="eyebrow">PARTIDAS</span><strong>{matches.length}</strong><small>{matches.length ? 'registradas' : 'ainda não registradas'}</small><button onClick={() => onNavigate('group-matches')} type="button">Ver histórico <Icon name="arrow" size={14} /></button></article>
        <article className="panel group-summary-card"><span className="stat-icon lavender"><Icon name="chart" size={19} /></span><span className="eyebrow">FINALIZADAS</span><strong>{currentSeason.finishedMatches}</strong><small>contam nas estatísticas</small><button onClick={() => onNavigate('group-stats')} type="button">Ver estatísticas <Icon name="arrow" size={14} /></button></article>
      </section>
      <section className="panel group-schedule-card">
        <div><span className="eyebrow">BABA RECORRENTE</span><h2>{group.weekday} às {group.time}</h2><p>{group.location || 'Local da quadra ainda não informado.'}</p></div>
        {isAdmin && <button className="primary-button" onClick={onCreateMatch} type="button"><Icon name="plus" size={17} /> Registrar partida</button>}
      </section>
      <section className="panel group-admin-list">
        <div className="panel-heading"><div><span className="eyebrow">RESPONSÁVEIS</span><h2>Administradores do grupo</h2></div></div>
        <div className="admin-name-list">{group.adminIds.map((id) => <span className="role-tag role-admin" key={id}>{group.adminNames[id] ?? 'Administrador'}</span>)}</div>
      </section>
    </>
  )
}

function useMatchPeriod(matches) {
  const [mode, setMode] = useState('all')
  const [month, setMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7))
  const [date, setDate] = useState(() => toDateInputValue(new Date()))
  const filteredMatches = matches.filter((match) => {
    if (mode === 'month') return match.date.slice(0, 7) === month
    if (mode === 'date') return match.date === date
    return true
  })
  return { mode, setMode, month, setMonth, date, setDate, filteredMatches }
}

function PeriodFilter({ filter }) {
  return (
    <div className="period-filter" aria-label="Filtrar por período">
      <label>Período<select aria-label="Período" onChange={(event) => filter.setMode(event.target.value)} value={filter.mode}><option value="all">Geral</option><option value="month">Mês específico</option><option value="date">Data específica</option></select></label>
      {filter.mode === 'month' && <label>Mês<input aria-label="Mês específico" onChange={(event) => filter.setMonth(event.target.value)} type="month" value={filter.month} /></label>}
      {filter.mode === 'date' && <label>Data<input aria-label="Data específica" onChange={(event) => filter.setDate(event.target.value)} type="date" value={filter.date} /></label>}
    </div>
  )
}

function getMatchStatusLabel(status) {
  if (status === 'finished') return 'FINALIZADA'
  if (status === 'in_progress') return 'EM ANDAMENTO'
  if (status === 'cancelled') return 'CANCELADA'
  return 'AGENDADA'
}

function GroupMatches({ group, matches, isAdmin, onCreateMatch, onOpenMatch }) {
  const filter = useMatchPeriod(matches)
  const visibleMatches = [...filter.filteredMatches].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <>
      <PageHeading eyebrow={`${group.name.toUpperCase()} · HISTÓRICO`} title="Partidas" description="Consulte os jogos e seus registros por período." action={isAdmin && <button className="primary-button" onClick={onCreateMatch} type="button"><Icon name="plus" size={17} /> Registrar partida</button>} />
      <PeriodFilter filter={filter} />
      <div className="match-history-list">
        {visibleMatches.map((match) => {
          const goals = match.players.reduce((sum, player) => sum + player.goals, 0)
          const yellowCards = match.players.reduce((sum, player) => sum + player.yellowCards, 0)
          const redCards = match.players.reduce((sum, player) => sum + player.redCards, 0)
          return (
            <article className="panel history-match-card" key={match.id}>
              <div className="history-date"><span>{formatDate(match.date, { month: 'short' }).replace('.', '').toUpperCase()}</span><strong>{match.date.slice(-2)}</strong><small>{formatDate(match.date, { weekday: 'short' }).replace('.', '').toUpperCase()}</small></div>
              <div className="history-match-info"><span className="eyebrow">{getMatchStatusLabel(match.status)}</span><h2>{match.title}</h2><p><Icon name="clock" size={15} /> {match.time}{match.location ? ` · ${match.location}` : ''}</p></div>
              <div className="history-event-totals"><span><Icon name="goal" size={15} /> {goals}</span><span className="yellow-card-dot">A {yellowCards}</span><span className="red-card-dot">V {redCards}</span></div>
              <button className="outline-button history-open-button" onClick={() => onOpenMatch(match.id)} type="button">Ver registro <Icon name="arrow" size={15} /></button>
            </article>
          )
        })}
      </div>
      {visibleMatches.length === 0 && <EmptyState title={filter.mode === 'all' ? 'Nenhuma partida registrada ainda.' : 'Não há partidas nesse período.'} actionLabel={isAdmin && filter.mode === 'all' ? 'Registrar partida' : undefined} onAction={isAdmin && filter.mode === 'all' ? onCreateMatch : undefined} />}
      <p className="prototype-note">O mesmo grupo pode ter no máximo uma partida por data. Somente partidas finalizadas entram nas estatísticas oficiais.</p>
    </>
  )
}

function MatchDialog({ group, matches, onClose, onCreate }) {
  const [nextSunday] = useState(() => toDateInputValue(getNextSunday()))
  const [today] = useState(() => toDateInputValue(new Date()))
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const date = formData.get('date')
    if (matches.some((match) => match.date === date)) {
      setError('Já existe uma partida deste grupo nessa data. Escolha outra data.')
      return
    }
    const result = await onCreate({
      title: formData.get('title').trim(),
      date,
      time: formData.get('time'),
      location: formData.get('location').trim(),
      teamCount: Number(formData.get('teamCount')),
      linePlayersPerTeam: Number(formData.get('linePlayersPerTeam')),
    })
    if (result) setError(result)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="create-match-title" aria-modal="true" className="create-dialog" role="dialog">
        <div className="dialog-heading"><div><span className="eyebrow">{group.name.toUpperCase()}</span><h2 id="create-match-title">Registrar partida</h2></div><button aria-label="Fechar" className="dialog-close" onClick={onClose} type="button">×</button></div>
        <p>Escolha a data do baba e defina a quantidade de times e jogadores de linha.</p>
        <form onSubmit={handleSubmit}>
          <label>Nome<input autoFocus maxLength="60" name="title" placeholder="Baba de domingo" required /></label>
          <div className="dialog-form-row"><label>Data<input defaultValue={nextSunday} min={today} name="date" onChange={() => setError('')} required type="date" /></label><label>Horário<input defaultValue={group.time} name="time" required type="time" /></label></div>
          <div className="dialog-form-row">
            <label>Quantidade de times
              <select defaultValue="2" name="teamCount">
                {[2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count} times</option>)}
              </select>
            </label>
            <label>Linha por time<input defaultValue="5" max="15" min="1" name="linePlayersPerTeam" required type="number" /></label>
          </div>
          <label>Local<input defaultValue={group.location} maxLength="100" name="location" placeholder="Local da quadra (opcional)" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="dialog-actions"><button className="cancel-button" onClick={onClose} type="button">Cancelar</button><button className="primary-button" type="submit">Criar partida</button></div>
        </form>
      </section>
    </div>
  )
}

function MatchDetail({
  match,
  group,
  canManage,
  isPlatformAdmin,
  onBack,
  onSetAttendance,
  onConfirmDraw,
  onRegisterGoal,
  onRemoveGoal,
  onRemoveLastGoal,
  onSetPlayerGoals,
  onRegisterCard,
  onRemoveCard,
  onRemoveLastCard,
  onStartMatch,
  onFinishMatch,
  onCancelMatch,
  onRefreshPlayers,
}) {
  const [statusError, setStatusError] = useState('')
  const [isRefreshingPlayers, setRefreshingPlayers] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const isClosed = match.status === 'finished' || match.status === 'cancelled'
  const canEditEvents = canManage && !isClosed
  const statusLabel = match.status === 'finished'
    ? 'Finalizada'
    : match.status === 'in_progress'
      ? 'Em andamento'
      : match.status === 'cancelled'
        ? 'Cancelada'
        : 'Agendada'
  const currentPlayerIds = new Set(match.players.map((player) => player.playerId))
  const missingPlayersCount = group.players.filter((player) => player.active && !currentPlayerIds.has(player.id)).length

  const timelineEvents = [
    ...(match.goalEvents ?? []).map((event) => ({ ...event, sortTime: new Date(event.createdAt).getTime() })),
    ...(match.cardEvents ?? []).map((event) => ({ ...event, sortTime: new Date(event.createdAt).getTime() })),
  ].sort((a, b) => b.sortTime - a.sortTime)

  async function handleStart() {
    setStatusError('')
    const message = await onStartMatch()
    if (message) setStatusError(message)
  }

  async function handleFinish() {
    if (!match.players.some((player) => player.attendance)) {
      setStatusError('Marque a presença de pelo menos um jogador antes de finalizar a partida.')
      return
    }
    setStatusError('')
    const message = await onFinishMatch()
    if (message) setStatusError(message)
  }

  async function handleCancelConfirm() {
    const message = await onCancelMatch()
    if (message) {
      setStatusError(message)
      return
    }
    setConfirmCancelOpen(false)
  }

  async function refreshPlayers() {
    setRefreshingPlayers(true)
    await onRefreshPlayers()
    setRefreshingPlayers(false)
  }

  return (
    <>
      <PageHeading eyebrow={`${group.name.toUpperCase()} · REGISTRO DA PARTIDA`} title={match.title} description={formatDate(match.date)} action={<button className="outline-button" onClick={onBack} type="button"><Icon name="back" size={16} /> Histórico</button>} />
      <section className="match-detail-banner">
        <span className={`match-status-pill status-${match.status}`}>{statusLabel}</span>
        <span><Icon name="clock" size={16} /> {match.time}</span>
        {match.location && <span><Icon name="pin" size={16} /> {match.location}</span>}
        {canManage && !isClosed && (
          <div className="match-banner-actions">
            {match.status === 'scheduled' && (
              <button className="primary-button" onClick={handleStart} type="button">Iniciar partida</button>
            )}
            {match.status === 'in_progress' && (
              <button className="primary-button" onClick={handleFinish} type="button">Finalizar partida</button>
            )}
            {match.status === 'scheduled' && (
              <button className="outline-button" onClick={handleFinish} type="button">Finalizar</button>
            )}
            <button className="reject-button" onClick={() => setConfirmCancelOpen(true)} type="button">Cancelar partida</button>
          </div>
        )}
      </section>
      {statusError && <p className="form-error status-validation-error" role="alert">{statusError}</p>}
      {match.status === 'finished' && <p className="finished-match-note">Partida finalizada. Os gols, presenças e cartões agora entram nas estatísticas oficiais.</p>}
      {match.status === 'cancelled' && <p className="finished-match-note is-cancelled">Partida cancelada. Nenhum evento desta partida entra nas estatísticas oficiais.</p>}

      {isPlatformAdmin && !isClosed && (
        <section className="panel match-roster-refresh">
          <div>
            <strong>Jogadores da partida</strong>
            <p>{missingPlayersCount ? `${missingPlayersCount} jogador${missingPlayersCount === 1 ? '' : 'es'} atual${missingPlayersCount === 1 ? '' : 'is'} do elenco ainda não está${missingPlayersCount === 1 ? '' : 'ão'} nesta partida.` : 'A partida já inclui todos os jogadores ativos do elenco atual.'}</p>
          </div>
          <button className="outline-button" disabled={isRefreshingPlayers || missingPlayersCount === 0} onClick={refreshPlayers} type="button">
            {isRefreshingPlayers ? 'Atualizando...' : 'Atualizar lista com elenco atual'}
          </button>
        </section>
      )}

      <MatchDrawSection
        key={`${match.id}-${match.drawVersion}`}
        match={match}
        canEdit={canEditEvents}
        onConfirmDraw={onConfirmDraw}
      />

      <section className="panel match-events-panel">
        <div className="panel-heading"><div><span className="eyebrow">PRESENÇAS, EQUIPES E EVENTOS</span><h2>Registro por jogador</h2></div><span className="season-label">{match.players.filter((p) => p.attendance).length}/{match.players.length} PRESENTES</span></div>
        <p className="match-events-instructions">{canManage ? 'Marque a presença dos jogadores antes do sorteio. Durante ou após o jogo, registre gols e cartões individuais para os presentes.' : 'Consulte a equipe, a presença e os eventos registrados nesta partida.'}</p>
        <div className="match-player-list">
          {match.players.map((entry, index) => (
            <MatchEventRow
              key={entry.playerId}
              entry={entry}
              index={index}
              canEdit={canEditEvents}
              onToggleAttendance={() => onSetAttendance(entry.playerId, !entry.attendance)}
              onAddGoal={() => onRegisterGoal(entry.playerId)}
              onRemoveLastGoal={() => onRemoveLastGoal(entry.playerId)}
              onSetGoals={(targetCount) => onSetPlayerGoals(entry.playerId, targetCount)}
              onAddCard={(cardType) => onRegisterCard(entry.playerId, cardType)}
              onRemoveLastCard={(cardType) => onRemoveLastCard(entry.playerId, cardType)}
            />
          ))}
          {match.players.length === 0 && <p className="empty-copy">Não havia jogadores no elenco quando esta partida foi criada.</p>}
        </div>
      </section>

      <section className="panel match-events-log-panel">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">AUDITORIA DE EVENTOS</span>
            <h2>Histórico individual de gols e cartões</h2>
          </div>
          <span className="season-label">{timelineEvents.length} REGISTROS</span>
        </div>
        {timelineEvents.length ? (
          <div className="match-events-log-list">
            {timelineEvents.map((event) => (
              <div className="match-event-log-item" key={event.id}>
                <span className={`event-log-badge ${event.type === 'GOAL' ? 'is-goal' : event.type === 'YELLOW' ? 'is-yellow' : 'is-red'}`}>
                  {event.type === 'GOAL' ? 'Gol' : event.type === 'YELLOW' ? 'Amarelo' : 'Vermelho'}
                </span>
                <div className="event-log-info">
                  <strong>{event.playerName}</strong>
                  <small>{event.teamName ? `${event.teamName} · ` : ''}{formatEventTime(event.createdAt)}</small>
                </div>
                {canEditEvents && (
                  <button
                    className="event-log-remove"
                    onClick={() => (event.type === 'GOAL' ? onRemoveGoal(event.id) : onRemoveCard(event.id))}
                    type="button"
                  >
                    Remover
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="empty-copy">Nenhum gol ou cartão registrado nesta partida.</p>
        )}
      </section>

      <p className="prototype-note">Gols e cartões são gravados como eventos individuais no banco via RPC. Somente partidas finalizadas entram nas estatísticas oficiais.</p>
      {confirmCancelOpen && (
        <ConfirmDialog
          title="Cancelar esta partida?"
          description="A partida ficará marcada como cancelada e não entrará nas estatísticas oficiais."
          confirmLabel="Cancelar partida"
          error={statusError}
          onCancel={() => setConfirmCancelOpen(false)}
          onConfirm={handleCancelConfirm}
        />
      )}
    </>
  )
}

function MatchEventRow({
  entry,
  index,
  canEdit,
  onToggleAttendance,
  onAddGoal,
  onRemoveLastGoal,
  onSetGoals,
  onAddCard,
  onRemoveLastCard,
}) {
  const positionText = entry.position ? getPositionShort(entry.position) : (entry.role === 'goalkeeper' ? 'Goleiro' : 'Jogador')
  const teamLabel = entry.team || (entry.attendance ? 'Sem time' : 'Ausente')

  return (
    <div className="match-event-row">
      <span className={`avatar avatar-${avatarColors[index % avatarColors.length]}`}>{entry.playerName.trim().split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span>
      <span className="match-event-player">
        <strong>{entry.playerName}{entry.shirtNumber ? ` #${entry.shirtNumber}` : ''}</strong>
        <small>{positionText}{entry.attendance ? ' · Presente' : ' · Ausente'}</small>
      </span>
      <span className={`match-team-badge ${entry.assignmentStatus === 'starter' ? 'is-starter' : entry.assignmentStatus === 'reserve' ? 'is-reserve' : ''}`}>
        {teamLabel}
      </span>
      <button aria-label={`${entry.attendance ? 'Desmarcar presença de' : 'Marcar presença de'} ${entry.playerName}`} className={`attendance-toggle ${entry.attendance ? 'is-present' : ''}`} disabled={!canEdit} onClick={onToggleAttendance} type="button"><Icon name={entry.attendance ? 'check' : 'plus'} size={15} /><span>{entry.attendance ? 'Presente' : 'Presença'}</span></button>
      <div className="event-controls">
        <GoalCountControl
          key={entry.goals}
          entry={entry}
          canEdit={canEdit && entry.attendance}
          onAddGoal={onAddGoal}
          onRemoveLastGoal={onRemoveLastGoal}
          onSetGoals={onSetGoals}
        />
        <div className="card-control-pair">
          <button aria-label={`Adicionar amarelo a ${entry.playerName}`} className="event-button yellow-event" disabled={!canEdit || !entry.attendance || entry.yellowCards >= 2} onClick={() => onAddCard('YELLOW')} title="Adicionar cartão amarelo (máx. 2)" type="button"><span className="mini-card yellow-card" /><b>{entry.yellowCards}</b></button>
          {canEdit && entry.yellowCards > 0 && (
            <button aria-label={`Remover amarelo de ${entry.playerName}`} className="event-undo-button" onClick={() => onRemoveLastCard('YELLOW')} title="Remover último cartão amarelo" type="button">−</button>
          )}
        </div>
        <div className="card-control-pair">
          <button aria-label={`Adicionar vermelho a ${entry.playerName}`} className="event-button red-event" disabled={!canEdit || !entry.attendance || entry.redCards >= 1} onClick={() => onAddCard('RED')} title="Adicionar cartão vermelho (máx. 1)" type="button"><span className="mini-card red-card" /><b>{entry.redCards}</b></button>
          {canEdit && entry.redCards > 0 && (
            <button aria-label={`Remover vermelho de ${entry.playerName}`} className="event-undo-button" onClick={() => onRemoveLastCard('RED')} title="Remover cartão vermelho" type="button">−</button>
          )}
        </div>
      </div>
    </div>
  )
}

function GoalCountControl({ entry, canEdit, onAddGoal, onRemoveLastGoal, onSetGoals }) {
  const [goalsInput, setGoalsInput] = useState(String(entry.goals))

  async function saveGoals() {
    const goals = Number(goalsInput)
    if (!Number.isSafeInteger(goals) || goals < 0 || goals > 50) {
      setGoalsInput(String(entry.goals))
      return
    }
    if (goals === entry.goals) return
    const error = await onSetGoals(goals)
    if (error) setGoalsInput(String(entry.goals))
  }

  return (
    <div className="goal-control-group">
      {canEdit && entry.goals > 0 && (
        <button aria-label={`Remover gol de ${entry.playerName}`} className="event-undo-button" onClick={onRemoveLastGoal} title="Remover último gol" type="button">−</button>
      )}
      <button aria-label={`Adicionar gol para ${entry.playerName}`} className="event-button goal-event" disabled={!canEdit} onClick={onAddGoal} title="Adicionar gol" type="button"><Icon name="goal" size={17} /></button>
      <input aria-label={`Quantidade de gols de ${entry.playerName}`} className="goal-count-input" disabled={!canEdit} min="0" max="50" onBlur={saveGoals} onChange={(event) => setGoalsInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} step="1" type="number" value={goalsInput} />
    </div>
  )
}

function GroupRoster({
  group,
  matches,
  groupPlayerStats,
  isAdmin,
  currentUserId,
  currentUserName,
  onSavePlayer,
  onDeactivatePlayer,
  onReactivatePlayer,
}) {
  const filter = useMatchPeriod(matches)
  const [search, setSearch] = useState('')
  const [editingPlayer, setEditingPlayer] = useState(null)
  const [removingPlayer, setRemovingPlayer] = useState(null)
  const filteredMatches = filter.filteredMatches.filter((match) => match.status === 'finished')
  const stats = buildGroupStatsMap(group, filteredMatches, groupPlayerStats, filter.mode).byPlayer
  const visiblePlayers = group.players.filter((player) =>
    (player.active || isAdmin) && player.name.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')),
  )

  return (
    <>
      <PageHeading eyebrow={`${group.name.toUpperCase()} · ELENCO`} title="Elenco" description={isAdmin ? 'Administre jogadores, posições, camisas e consulte as estatísticas por período.' : 'Consulte os jogadores, posições e estatísticas registradas por período.'} action={isAdmin && <button className="primary-button" onClick={() => setEditingPlayer({ mode: 'add' })} type="button"><Icon name="plus" size={17} /> Adicionar jogador</button>} />
      <PeriodFilter filter={filter} />
      <section className="panel roster-panel">
        <div className="roster-toolbar">
          <div><strong>Jogadores</strong><span>{group.players.filter((player) => player.active).length} ativos</span></div>
          <label className="search-field"><Icon name="search" size={17} /><input aria-label="Buscar jogador" onChange={(event) => setSearch(event.target.value)} placeholder="Buscar no elenco" value={search} /></label>
        </div>
        <div className="roster-table-heading"><span>JOGADOR</span><span>JOGOS</span><span>GOLS</span><span>AMARELOS</span><span>VERMELHOS</span>{isAdmin && <span>AÇÕES</span>}</div>
        <div className="roster-stat-list">
          {visiblePlayers.map((player) => {
            const playerStats = stats.get(player.id) ?? getEmptyStatistics()
            const isCurrentUser = player.profileId ? player.profileId === currentUserId : player.name === currentUserName
            const metaParts = [
              player.role === 'goalkeeper' ? 'Goleiro' : 'Jogador',
              player.position ? getPositionLabel(player.position) : null,
              player.age ? `${player.age} anos` : null,
              !player.active ? 'Inativo' : null,
              isCurrentUser ? 'Você' : null,
            ].filter(Boolean)

            return (
              <div className={`roster-stat-row ${!player.active ? 'is-inactive' : ''}`} key={player.id}>
                <span className={`avatar avatar-${player.color}`}>{player.initials}</span>
                <span className="player-info">
                  <strong>
                    {player.name}
                    {player.shirtNumber ? <span className="shirt-badge">#{player.shirtNumber}</span> : null}
                  </strong>
                  <small>{metaParts.join(' · ')}</small>
                </span>
                <span aria-label={`${playerStats.matches} partidas`} className="roster-stat-value" data-label="Jogos">{playerStats.matches}</span>
                <span aria-label={`${playerStats.goals} gols`} className="roster-stat-value" data-label="Gols">{playerStats.goals}</span>
                <span aria-label={`${playerStats.yellowCards} amarelos`} className="roster-stat-value" data-label="Amarelos">{playerStats.yellowCards}</span>
                <span aria-label={`${playerStats.redCards} vermelhos`} className="roster-stat-value" data-label="Vermelhos">{playerStats.redCards}</span>
                {isAdmin && (
                  <span className="roster-admin-actions">
                    <button aria-label={`Alterar ${player.name}`} onClick={() => setEditingPlayer({ mode: 'edit', player })} type="button">Editar</button>
                    {player.active
                      ? <button aria-label={`Remover ${player.name}`} onClick={() => setRemovingPlayer(player)} type="button">Remover</button>
                      : <button aria-label={`Reativar ${player.name}`} onClick={() => onReactivatePlayer(player.id)} type="button">Reativar</button>}
                  </span>
                )}
              </div>
            )
          })}
          {visiblePlayers.length === 0 && <p className="empty-copy">Nenhum jogador encontrado.</p>}
        </div>
      </section>
      <p className="prototype-note">Os números usam somente partidas finalizadas no período selecionado. Jogadores removidos ficam inativos; seus registros históricos permanecem.</p>
      {editingPlayer && <PlayerDialog player={editingPlayer.mode === 'edit' ? editingPlayer.player : null} onClose={() => setEditingPlayer(null)} onSave={async (details) => { const error = await onSavePlayer(details); if (!error) setEditingPlayer(null); return error }} />}
      {removingPlayer && <ConfirmDialog title={`Remover ${removingPlayer.name} do elenco?`} description="O jogador ficará inativo no grupo. Os registros anteriores de partidas serão preservados." confirmLabel="Remover do elenco" onCancel={() => setRemovingPlayer(null)} onConfirm={() => { onDeactivatePlayer(removingPlayer.id); setRemovingPlayer(null) }} />}
    </>
  )
}

function PlayerDialog({ player, onClose, onSave }) {
  const [error, setError] = useState('')
  const [role, setRole] = useState(player?.role ?? 'player')
  const [position, setPosition] = useState(player?.position ?? '')

  async function submit(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const message = await onSave({
      id: player?.id,
      name: data.get('name'),
      role,
      position: position || null,
      age: data.get('age') || null,
      shirtNumber: data.get('shirtNumber') || null,
    })
    if (message) setError(message)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-modal="true" className="create-dialog" role="dialog">
        <div className="dialog-heading"><div><span className="eyebrow">ELENCO DO GRUPO</span><h2>{player ? 'Editar jogador' : 'Adicionar jogador'}</h2></div><button aria-label="Fechar" className="dialog-close" onClick={onClose} type="button">×</button></div>
        <form onSubmit={submit}>
          <label>Nome<input autoFocus defaultValue={player?.name ?? ''} maxLength="80" name="name" required /></label>
          <div className="dialog-form-row">
            <label>Função
              <select
                value={role}
                onChange={(event) => {
                  const nextRole = event.target.value
                  setRole(nextRole)
                  if (nextRole === 'goalkeeper' && !position) setPosition('GOL')
                }}
              >
                <option value="player">Jogador</option>
                <option value="goalkeeper">Goleiro</option>
              </select>
            </label>
            <label>Posição (opcional)
              <select value={position} onChange={(event) => setPosition(event.target.value)}>
                <option value="">Não informada</option>
                {PLAYER_POSITIONS.map((item) => (
                  <option key={item.code} value={item.code}>{item.label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="dialog-form-row">
            <label>Idade (opcional)<input defaultValue={player?.age ?? ''} max="99" min="10" name="age" placeholder="Ex.: 28" type="number" /></label>
            <label>Camisa (opcional)<input defaultValue={player?.shirtNumber ?? ''} max="99" min="1" name="shirtNumber" placeholder="Ex.: 10" type="number" /></label>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="dialog-actions"><button className="cancel-button" onClick={onClose} type="button">Cancelar</button><button className="primary-button" type="submit">Salvar</button></div>
        </form>
      </section>
    </div>
  )
}

function GroupStatistics({ group, matches, groupPlayerStats }) {
  const filter = useMatchPeriod(matches)
  const finishedMatches = filter.filteredMatches.filter((match) => match.status === 'finished')
  const summary = buildGroupStatsMap(group, finishedMatches, groupPlayerStats, filter.mode)
  const totals = [...summary.byPlayer.values()]
  const goals = totals.reduce((sum, player) => sum + player.goals, 0)
  const yellowCards = totals.reduce((sum, player) => sum + player.yellowCards, 0)
  const redCards = totals.reduce((sum, player) => sum + player.redCards, 0)
  const topScorers = totals.filter((player) => player.goals > 0).sort((a, b) => b.goals - a.goals)
  return (
    <>
      <PageHeading eyebrow={`${group.name.toUpperCase()} · DADOS OFICIAIS`} title="Estatísticas" description="Estatísticas do grupo calculadas a partir de partidas finalizadas." />
      <PeriodFilter filter={filter} />
      <section className="stats-grid stats-grid-large group-stat-cards">
        <StatCard icon="calendar" label="Partidas finalizadas" value={summary.finishedMatches} detail="no período selecionado" tone="purple" />
        <StatCard icon="goal" label="Gols marcados" value={goals} detail="no período selecionado" tone="wine" />
        <StatCard icon="chart" label="Cartões amarelos" value={yellowCards} detail="no período selecionado" tone="lavender" />
        <StatCard icon="chart" label="Cartões vermelhos" value={redCards} detail="no período selecionado" tone="dark" />
      </section>
      <section className="panel scorers-panel">
        <div className="panel-heading"><div><span className="eyebrow">ARTILHARIA</span><h2>Gols por jogador</h2></div><span className="season-label">{filter.mode === 'all' ? 'GERAL' : filter.mode === 'month' ? filter.month : formatDate(filter.date, { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}</span></div>
        {topScorers.length
          ? topScorers.map((player, index) => <div className="scorer-row" key={player.playerId}><span className="scorer-position">{String(index + 1).padStart(2, '0')}</span><strong>{player.name}</strong><span className="scorer-goals"><b>{player.goals}</b> gols</span></div>)
          : <p className="empty-copy">Nenhum gol registrado em partidas finalizadas neste período.</p>}
      </section>
      <p className="prototype-note">Registros de partidas agendadas, em andamento ou canceladas não entram nas estatísticas oficiais.</p>
    </>
  )
}

function EmptyState({ title, actionLabel, onAction }) {
  return <section className="panel empty-state"><span className="stat-icon lavender"><Icon name="calendar" size={20} /></span><h2>{title}</h2>{actionLabel && onAction && <button className="outline-button" onClick={onAction} type="button">{actionLabel}</button>}</section>
}

function GroupRequestDialog({ isPlatformAdmin, onClose, onSubmit }) {
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const message = await onSubmit({ name: data.get('name').trim(), weekday: data.get('weekday'), time: data.get('time'), location: data.get('location').trim() })
    if (message) setError(message)
  }
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="request-group-title" aria-modal="true" className="create-dialog" role="dialog">
        <div className="dialog-heading"><div><span className="eyebrow">{isPlatformAdmin ? 'ADMINISTRADOR GLOBAL' : 'PEDIDO PARA O ADMINISTRADOR GLOBAL'}</span><h2 id="request-group-title">{isPlatformAdmin ? 'Criar novo grupo' : 'Solicitar novo grupo'}</h2></div><button aria-label="Fechar" className="dialog-close" onClick={onClose} type="button">×</button></div>
        <p>{isPlatformAdmin ? 'O grupo será criado imediatamente e você será seu administrador e jogador.' : 'O grupo só será criado depois de aprovado pelo administrador global.'}</p>
        <form onSubmit={submit}>
          <label>Nome do grupo<input autoFocus maxLength="80" name="name" placeholder="Ex.: Baba do Parque" required /></label>
          <div className="dialog-form-row"><label>Dia<select defaultValue="Todo domingo" name="weekday"><option>Todo domingo</option><option>Toda segunda-feira</option><option>Toda terça-feira</option><option>Toda quarta-feira</option><option>Toda quinta-feira</option><option>Toda sexta-feira</option><option>Todo sábado</option><option>Data variável</option></select></label><label>Horário<input defaultValue="06:30" name="time" required type="time" /></label></div>
          <label>Local<input maxLength="100" name="location" placeholder="Opcional" /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="dialog-actions"><button className="cancel-button" onClick={onClose} type="button">Cancelar</button><button className="primary-button" type="submit">{isPlatformAdmin ? 'Criar grupo' : 'Enviar solicitação'}</button></div>
        </form>
      </section>
    </div>
  )
}

function ConfirmDialog({ title, description, confirmLabel, error, onCancel, onConfirm }) {
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
      <section aria-modal="true" className="create-dialog" role="dialog">
        <div className="dialog-heading"><div><span className="eyebrow">CONFIRMAR AÇÃO</span><h2>{title}</h2></div><button aria-label="Fechar" className="dialog-close" onClick={onCancel} type="button">×</button></div>
        <p>{description}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="cancel-button" onClick={onCancel} type="button">Cancelar</button><button className="danger-button" onClick={onConfirm} type="button">{confirmLabel}</button></div>
      </section>
    </div>
  )
}

export default App
