import { useMemo, useState } from 'react'
import { getPositionShort, shuffleArray } from '../lib/constants'

function formatPlayerLabel(player) {
  const tags = []
  if (player.role === 'goalkeeper' || player.position === 'GOL') tags.push('Goleiro')
  else if (player.position) tags.push(getPositionShort(player.position))
  if (player.shirtNumber) tags.push(`#${player.shirtNumber}`)
  return tags.length ? `${player.playerName} (${tags.join(' · ')})` : player.playerName
}

export default function MatchDrawSection({ match, canEdit, onConfirmDraw }) {
  const presentPlayers = useMemo(
    () => match.players.filter((player) => player.attendance),
    [match.players],
  )
  const presentIds = useMemo(
    () => new Set(presentPlayers.map((player) => player.playerId)),
    [presentPlayers],
  )
  const playerById = useMemo(
    () => new Map(presentPlayers.map((player) => [player.playerId, player])),
    [presentPlayers],
  )

  const sortedGoalkeeperCandidates = useMemo(
    () => [...presentPlayers].sort((a, b) => {
      const aIsGk = a.role === 'goalkeeper' || a.position === 'GOL' ? 0 : 1
      const bIsGk = b.role === 'goalkeeper' || b.position === 'GOL' ? 0 : 1
      if (aIsGk !== bIsGk) return aIsGk - bIsGk
      return a.playerName.localeCompare(b.playerName, 'pt-BR')
    }),
    [presentPlayers],
  )

  const hasConfirmedDraw = match.drawVersion > 0 && match.teams.length > 0
  const [isEditingDraw, setEditingDraw] = useState(!hasConfirmedDraw)
  const [teamCount, setTeamCount] = useState(match.teamCount || 2)
  const [linePlayersPerTeam, setLinePlayersPerTeam] = useState(match.linePlayersPerTeam || 5)
  const [goalkeeperIds, setGoalkeeperIds] = useState(() => {
    const initial = Array.from({ length: match.teamCount || 2 }, (_, index) => {
      const team = match.teams[index]
      const gk = team?.players.find((player) => player.assignment === 'GOALKEEPER')
      return gk?.playerId ?? ''
    })
    return initial
  })
  const [shuffledLineIds, setShuffledLineIds] = useState(null)
  const [drawError, setDrawError] = useState('')
  const [isSaving, setSaving] = useState(false)

  const sanitizedGoalkeeperIds = useMemo(
    () => Array.from({ length: teamCount }, (_, index) => {
      const id = goalkeeperIds[index] ?? ''
      return presentIds.has(id) ? id : ''
    }),
    [goalkeeperIds, presentIds, teamCount],
  )

  const chosenGoalkeeperSet = useMemo(
    () => new Set(sanitizedGoalkeeperIds.filter(Boolean)),
    [sanitizedGoalkeeperIds],
  )

  const availableLinePlayers = useMemo(
    () => presentPlayers.filter((player) => !chosenGoalkeeperSet.has(player.playerId)),
    [presentPlayers, chosenGoalkeeperSet],
  )

  const allGoalkeepersChosen = sanitizedGoalkeeperIds.every(Boolean)
    && chosenGoalkeeperSet.size === teamCount

  const neededLinePlayers = teamCount * linePlayersPerTeam
  const hasEnoughLinePlayers = availableLinePlayers.length >= neededLinePlayers
  const missingLinePlayers = Math.max(0, neededLinePlayers - availableLinePlayers.length)

  const previewDraw = useMemo(() => {
    if (!shuffledLineIds || !allGoalkeepersChosen) return null
    const availableIds = new Set(availableLinePlayers.map((player) => player.playerId))
    const validShuffled = shuffledLineIds.filter((id) => availableIds.has(id))
    const missingFromShuffle = availableLinePlayers
      .map((player) => player.playerId)
      .filter((id) => !validShuffled.includes(id))
    const orderedLineIds = [...validShuffled, ...missingFromShuffle]

    if (orderedLineIds.length < neededLinePlayers) return null

    const starterLineIds = orderedLineIds.slice(0, neededLinePlayers)
    const reserveIds = orderedLineIds.slice(neededLinePlayers)

    const teams = Array.from({ length: teamCount }, (_, index) => ({
      name: `Time ${index + 1}`,
      goalkeeper: playerById.get(sanitizedGoalkeeperIds[index]),
      linePlayers: [],
    }))

    starterLineIds.forEach((playerId, idx) => {
      const teamIndex = idx % teamCount
      const player = playerById.get(playerId)
      if (player) teams[teamIndex].linePlayers.push(player)
    })

    return {
      teams,
      reserves: reserveIds.map((id) => playerById.get(id)).filter(Boolean),
      orderedLineIds,
    }
  }, [
    shuffledLineIds,
    allGoalkeepersChosen,
    availableLinePlayers,
    neededLinePlayers,
    teamCount,
    playerById,
    sanitizedGoalkeeperIds,
  ])

  const confirmedReserves = useMemo(
    () => presentPlayers.filter((player) => player.assignmentStatus === 'reserve'),
    [presentPlayers],
  )

  function handleTeamCountChange(nextCount) {
    const count = Math.min(6, Math.max(2, Number(nextCount) || 2))
    setTeamCount(count)
    setGoalkeeperIds((current) => Array.from({ length: count }, (_, idx) => current[idx] ?? ''))
    setShuffledLineIds(null)
    setDrawError('')
  }

  function handleLineCountChange(nextCount) {
    const count = Math.min(15, Math.max(1, Number(nextCount) || 1))
    setLinePlayersPerTeam(count)
    setShuffledLineIds(null)
    setDrawError('')
  }

  function handleGoalkeeperChange(teamIndex, playerId) {
    setGoalkeeperIds((current) => {
      const next = Array.from({ length: teamCount }, (_, idx) => current[idx] ?? '')
      next[teamIndex] = playerId
      return next
    })
    setShuffledLineIds(null)
    setDrawError('')
  }

  function generateShuffle() {
    setDrawError('')
    if (!allGoalkeepersChosen) {
      setDrawError(`Escolha um goleiro exclusivo para cada um dos ${teamCount} times antes de sortear.`)
      return
    }
    if (!hasEnoughLinePlayers) {
      setDrawError(`Faltam ${missingLinePlayers} jogador${missingLinePlayers === 1 ? '' : 'es'} de linha presente${missingLinePlayers === 1 ? '' : 's'} para completar ${teamCount} times com ${linePlayersPerTeam} na linha.`)
      return
    }
    const shuffled = shuffleArray(availableLinePlayers.map((player) => player.playerId))
    setShuffledLineIds(shuffled)
  }

  async function confirmDraw() {
    if (!previewDraw) {
      setDrawError('Gere o sorteio antes de confirmar.')
      return
    }
    setSaving(true)
    setDrawError('')
    const message = await onConfirmDraw(
      teamCount,
      linePlayersPerTeam,
      sanitizedGoalkeeperIds,
      previewDraw.orderedLineIds,
    )
    setSaving(false)
    if (message) {
      setDrawError(message)
      return
    }
    setShuffledLineIds(null)
    setEditingDraw(false)
  }

  return (
    <section className="panel draw-panel">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">SORTEIO E ESCALAÇÃO</span>
          <h2>
            {hasConfirmedDraw
              ? `Times confirmados (v${match.drawVersion})`
              : 'Montar e sortear times'}
          </h2>
        </div>
        {canEdit && hasConfirmedDraw && !isEditingDraw && (
          <button
            className="outline-button"
            onClick={() => {
              setTeamCount(match.teamCount || 2)
              setLinePlayersPerTeam(match.linePlayersPerTeam || 5)
              setGoalkeeperIds(
                Array.from({ length: match.teamCount || 2 }, (_, index) => {
                  const team = match.teams[index]
                  const gk = team?.players.find((player) => player.assignment === 'GOALKEEPER')
                  return gk?.playerId ?? ''
                }),
              )
              setShuffledLineIds(null)
              setDrawError('')
              setEditingDraw(true)
            }}
            type="button"
          >
            Refazer sorteio
          </button>
        )}
      </div>

      {hasConfirmedDraw && !isEditingDraw && (
        <>
          <p className="draw-summary-copy">
            Configuração confirmada: {match.teamCount} times · {match.linePlayersPerTeam} jogadores de linha + 1 goleiro por time.
          </p>
          <div className="draw-teams-grid">
            {match.teams.map((team) => (
              <article className="draw-team-card" key={team.id}>
                <div className="draw-team-header">
                  <strong>{team.name}</strong>
                  <span>{team.players.length} escalados</span>
                </div>
                <ul className="draw-team-list">
                  {team.players.map((player) => (
                    <li key={player.id}>
                      <span className={`draw-role-pill ${player.assignment === 'GOALKEEPER' ? 'is-gk' : ''}`}>
                        {player.assignment === 'GOALKEEPER' ? 'GOL' : (player.position ? getPositionShort(player.position) : 'LINHA')}
                      </span>
                      <span className="draw-player-name">{player.playerName}</span>
                      {player.shirtNumber && <small>#{player.shirtNumber}</small>}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
            <article className="draw-team-card draw-reserve-card">
              <div className="draw-team-header">
                <strong>Reservas</strong>
                <span>{confirmedReserves.length}</span>
              </div>
              {confirmedReserves.length ? (
                <ul className="draw-team-list">
                  {confirmedReserves.map((player) => (
                    <li key={player.playerId}>
                      <span className="draw-role-pill is-reserve">RES</span>
                      <span className="draw-player-name">{player.playerName}</span>
                      {player.position && <small>{getPositionShort(player.position)}</small>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">Nenhum reserva neste sorteio.</p>
              )}
            </article>
          </div>
        </>
      )}

      {!hasConfirmedDraw && !canEdit && (
        <p className="empty-copy">O administrador do grupo ainda não confirmou o sorteio dos times.</p>
      )}

      {canEdit && isEditingDraw && (
        <div className="draw-builder">
          <div className="draw-config-grid">
            <label>
              Quantidade de times
              <select value={teamCount} onChange={(event) => handleTeamCountChange(event.target.value)}>
                {[2, 3, 4, 5, 6].map((count) => (
                  <option key={count} value={count}>{count} times</option>
                ))}
              </select>
            </label>
            <label>
              Jogadores de linha por time
              <input
                type="number"
                min="1"
                max="15"
                value={linePlayersPerTeam}
                onChange={(event) => handleLineCountChange(event.target.value)}
              />
            </label>
          </div>

          <div className="draw-requirements">
            <span>Presentes: <strong>{presentPlayers.length}</strong></span>
            <span>Goleiros: <strong>{chosenGoalkeeperSet.size}/{teamCount}</strong></span>
            <span>
              Linha disponível: <strong>{availableLinePlayers.length}/{neededLinePlayers}</strong>
            </span>
            {hasEnoughLinePlayers && (
              <span>Reservas previstos: <strong>{availableLinePlayers.length - neededLinePlayers}</strong></span>
            )}
          </div>

          {!hasEnoughLinePlayers && presentPlayers.length > 0 && (
            <p className="draw-warning" role="status">
              Faltam {missingLinePlayers} jogador{missingLinePlayers === 1 ? '' : 'es'} de linha presente{missingLinePlayers === 1 ? '' : 's'} para confirmar {teamCount} times completos de {linePlayersPerTeam} na linha + goleiro. Marque mais presenças abaixo ou reduza a configuração.
            </p>
          )}

          {presentPlayers.length === 0 && (
            <p className="draw-warning" role="status">
              Marque a presença dos jogadores abaixo para liberar a escolha de goleiros e o sorteio.
            </p>
          )}

          <div className="draw-goalkeepers-grid">
            {Array.from({ length: teamCount }, (_, index) => {
              const selectedHere = sanitizedGoalkeeperIds[index]
              const usedElsewhere = new Set(
                sanitizedGoalkeeperIds.filter((id, idx) => idx !== index && Boolean(id)),
              )
              return (
                <label key={`gk-${index + 1}`}>
                  Goleiro — Time {index + 1}
                  <select
                    value={selectedHere}
                    onChange={(event) => handleGoalkeeperChange(index, event.target.value)}
                    disabled={presentPlayers.length === 0}
                  >
                    <option value="">Selecione um goleiro presente</option>
                    {sortedGoalkeeperCandidates
                      .filter((player) => !usedElsewhere.has(player.playerId))
                      .map((player) => (
                        <option key={player.playerId} value={player.playerId}>
                          {formatPlayerLabel(player)}
                        </option>
                      ))}
                  </select>
                </label>
              )
            })}
          </div>

          <div className="draw-builder-actions">
            <button
              className="outline-button"
              type="button"
              onClick={generateShuffle}
              disabled={!allGoalkeepersChosen || !hasEnoughLinePlayers || isSaving}
            >
              {previewDraw ? 'Reembaralhar linha' : 'Sortear times (aleatório)'}
            </button>
            {previewDraw && (
              <button
                className="primary-button"
                type="button"
                onClick={confirmDraw}
                disabled={isSaving}
              >
                {isSaving ? 'Confirmando...' : 'Confirmar e salvar sorteio'}
              </button>
            )}
            {hasConfirmedDraw && (
              <button
                className="cancel-button"
                type="button"
                onClick={() => {
                  setShuffledLineIds(null)
                  setDrawError('')
                  setEditingDraw(false)
                }}
              >
                Cancelar
              </button>
            )}
          </div>

          {drawError && <p className="form-error" role="alert">{drawError}</p>}

          {previewDraw && (
            <div className="draw-preview-box">
              <span className="eyebrow">PRÉVIA DO SORTEIO (AINDA NÃO SALVO)</span>
              <div className="draw-teams-grid">
                {previewDraw.teams.map((team) => (
                  <article className="draw-team-card is-preview" key={team.name}>
                    <div className="draw-team-header">
                      <strong>{team.name}</strong>
                      <span>{1 + team.linePlayers.length} jogadores</span>
                    </div>
                    <ul className="draw-team-list">
                      {team.goalkeeper && (
                        <li>
                          <span className="draw-role-pill is-gk">GOL</span>
                          <span className="draw-player-name">{team.goalkeeper.playerName}</span>
                        </li>
                      )}
                      {team.linePlayers.map((player) => (
                        <li key={player.playerId}>
                          <span className="draw-role-pill">
                            {player.position ? getPositionShort(player.position) : 'LINHA'}
                          </span>
                          <span className="draw-player-name">{player.playerName}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
                <article className="draw-team-card draw-reserve-card is-preview">
                  <div className="draw-team-header">
                    <strong>Reservas</strong>
                    <span>{previewDraw.reserves.length}</span>
                  </div>
                  {previewDraw.reserves.length ? (
                    <ul className="draw-team-list">
                      {previewDraw.reserves.map((player) => (
                        <li key={player.playerId}>
                          <span className="draw-role-pill is-reserve">RES</span>
                          <span className="draw-player-name">{player.playerName}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty-copy">Sem reservas.</p>
                  )}
                </article>
              </div>
            </div>
          )}
        </div>
      )}

      {match.drawHistory?.length > 0 && (
        <details className="draw-history-details">
          <summary>Histórico de sorteios ({match.drawHistory.length})</summary>
          <div className="draw-history-list">
            {match.drawHistory.map((item) => (
              <div className="draw-history-item" key={item.id}>
                <strong>Versão {item.version}</strong>
                <span>
                  {item.team_count} times · {item.line_players_per_team} na linha ·{' '}
                  {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.created_at))}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  )
}
