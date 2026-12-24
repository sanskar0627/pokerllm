export interface StrategyParams {
  doubt:       number
  betValue:    number
  bluffWeight: number
  flopBluff:   number
  foldSlope:   number
  coldCall:    number
  premium:     number
  sticky:      number
  squeezeIp:   number
  squeezeOop:  number
  implied:     number
  paid:        number
  reraise:     number
  checkRaise:  number
  defend:      number
  threat:      number
  lead:        number
  caution:     number
  stand:       number
}

export const PARAMS: StrategyParams = {
  doubt: 0.04, betValue: 0.4, bluffWeight: 0.95, flopBluff: 1.35, foldSlope: 1.5, coldCall: 0.3, premium: 0.06, sticky: 0.12,
  squeezeIp: 1, squeezeOop: 1.5, implied: 0.3, paid: 0.01, reraise: 1, checkRaise: 0.8, defend: 1.08, threat: 1, lead: 0.1, caution: 0.05, stand: 0.11,
}
