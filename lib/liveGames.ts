import type { GameState, LiveGame } from '@/types/poker'

const isLiveFor = (userId: string) => (g: GameState) =>
  userId !== '' && g.userId === userId && g.phase !== 'ended'

export function liveGamesOf(games: GameState[], userId: string): LiveGame[] {
  return games
    .filter(isLiveFor(userId))
    .sort((a, b) => b.lastActionAt - a.lastActionAt)
    .map(g => {
      const rivals = g.players.filter(p => p.isAI)
      const seated = rivals.filter(p => p.isActive)
      return {
        id:           g.id,
        watchOnly:    g.watchOnly,
        roundNumber:  g.roundNumber,
        yourChips:    g.players.find(p => !p.isAI)?.stack ?? null,
        opponents:    (seated.length > 0 ? seated : rivals).map(p => ({ id: p.id, name: p.name, model: p.model! })),
        lastActionAt: g.lastActionAt,
      }
    })
}

export function gamesToRetire(
  games: GameState[],
  userId: string,
  limit: number,
  isIdle: (g: GameState) => boolean,
): GameState[] {
  const own = games.filter(isLiveFor(userId))
  const excess = own.length - limit + 1
  if (excess <= 0) return []
  const idle = own.filter(isIdle).sort((a, b) => a.lastActionAt - b.lastActionAt)
  return idle.length < excess ? [] : idle.slice(0, excess)
}
