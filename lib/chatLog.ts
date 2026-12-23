import type { AIChatMessage } from '@/types/poker'

export interface ChatLogEntry extends AIChatMessage {
  pending?: boolean
  past?:    boolean
}

export const CHAT_LOG_LIMIT = 100

const cap = (log: ChatLogEntry[]) => log.slice(-CHAT_LOG_LIMIT)

export const isHumanLine = (e: Pick<AIChatMessage, 'playerId'>) => /^(human|spectator|local)_/.test(e.playerId)

export function withMessage(log: ChatLogEntry[], msg: ChatLogEntry): ChatLogEntry[] {
  if (log.some(e => e.id === msg.id && !e.pending)) return log
  return cap([...log.filter(e => e.id !== msg.id), msg])
}

export function withHistory(log: ChatLogEntry[], history: AIChatMessage[]): ChatLogEntry[] {
  const live = new Map(log.filter(e => !e.pending).map(e => [e.id, e]))
  const known = new Set(history.map(m => m.id))
  return cap([
    ...history.map(m => live.get(m.id) ?? { ...m, past: true }),
    ...log.filter(e => e.pending && !known.has(e.id)),
  ])
}

export function dropPending(log: ChatLogEntry[], id: string): ChatLogEntry[] {
  return log.filter(e => e.id !== id || !e.pending)
}

export function unreadCount(log: ChatLogEntry[], seenTs: number): number {
  return log.filter(e => !e.past && e.ts > seenTs && !isHumanLine(e)).length
}

export const lastSeenTs = (log: ChatLogEntry[]) => log.findLast(e => !e.pending)?.ts ?? 0
