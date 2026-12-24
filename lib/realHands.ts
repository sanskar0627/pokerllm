import type { GameState, LegalActions } from '@/types/poker'

type Street = 'flop' | 'turn' | 'river'
interface StreetFacts { fold: number[]; raise: number[]; checkRaise: number; foldToCheckRaise: number }

export const REAL_HANDS = {
  source: 'A Dataset of Poker Hand Histories, doi.org/10.5281/zenodo.10796885, CC BY 4.0',
  hands:  2_504_393,
  short: {
    flop:  { fold: [37, 51, 62, 74], raise: [19, 12, 9, 4], checkRaise: 10, foldToCheckRaise: 43 },
    turn:  { fold: [25, 48, 60, 70], raise: [16, 10, 7, 3], checkRaise: 9, foldToCheckRaise: 34 },
    river: { fold: [34, 56, 67, 81], raise: [16, 8, 6, 2], checkRaise: 5, foldToCheckRaise: 39 },
  } satisfies Record<Street, StreetFacts>,
  full: {
    flop:  { fold: [44, 56, 68, 75], raise: [17, 11, 7, 3], checkRaise: 8, foldToCheckRaise: 40 },
    turn:  { fold: [31, 52, 65, 71], raise: [15, 9, 6, 2], checkRaise: 8, foldToCheckRaise: 32 },
    river: { fold: [38, 58, 70, 80], raise: [15, 9, 6, 2], checkRaise: 4, foldToCheckRaise: 36 },
  } satisfies Record<Street, StreetFacts>,
  weakBets:  { flop: 27, turn: 37, river: 29 },
  weakRaises: { flop: 30, turn: 29, river: 11 },
}

const bucket = (share: number) => (share < 0.4 ? 0 : share < 0.8 ? 1 : share < 1.3 ? 2 : 3)

export function realHandsLine(state: GameState, legal: LegalActions): string {
  const street = state.phase
  if (street !== 'flop' && street !== 'turn' && street !== 'river') return ''
  const facts = state.players.filter(p => p.isActive).length <= 4 ? REAL_HANDS.short[street] : REAL_HANDS.full[street]
  if (legal.canCheck) {
    return `On the ${street}, real players fold to a small bet ${facts.fold[0]}%, a half pot bet ${facts.fold[1]}%, a pot bet ${facts.fold[2]}%, a bigger one ${facts.fold[3]}%. After a check, they raise a bet ${facts.checkRaise}% of the time.`
  }
  const raises = state.log.filter(e => e.phase === street && e.action === 'raise').length
  if (raises > 1) return `On the ${street}, about ${REAL_HANDS.weakRaises[street]} of 100 raises by experts were made with a weak hand or a draw.`
  const at = bucket(legal.callAmount / Math.max(1, state.pot - legal.callAmount))
  return `Against a ${street} bet this big, real players fold ${facts.fold[at]}% and raise ${facts.raise[at]}%. About ${REAL_HANDS.weakBets[street]} of 100 expert bets here were made with a weak hand or a draw. A bettor who gets check-raised folds ${facts.foldToCheckRaise}%.`
}
