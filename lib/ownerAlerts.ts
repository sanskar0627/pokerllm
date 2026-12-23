import { sendOwnerAlert } from '@/lib/email'
import { normalizeEmail } from '@/lib/apiSecurity'
import { prisma } from '@/lib/db'
import { rateLimit } from '@/lib/rateLimit'
import { report } from '@/lib/monitoring'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_PER_DAY = 25

interface Person { id?: string; name?: string | null; email?: string | null }

function ownerFor(person: Person): string | null {
  const owner = normalizeEmail(process.env.OWNER_EMAIL)
  return owner && owner !== person.email?.toLowerCase() ? owner : null
}

const istTime = () => new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })

function describe(person: Person): [string, string][] {
  return [['Name', person.name?.trim() || 'No name'], ['Email', person.email ?? 'Unknown'], ['Time', `${istTime()} IST`]]
}

async function tellOwner(person: Person, once: string, title: string, facts: [string, string][]): Promise<void> {
  const owner = ownerFor(person)
  if (!owner || !rateLimit(`owner-alert:${once}`, 1, DAY_MS).allowed) return
  if (!rateLimit('owner-alerts', MAX_PER_DAY, DAY_MS).allowed) return
  await sendOwnerAlert(owner, title, [...describe(person), ...facts])
}

export function newPlayerJoined(person: Person, how: 'Google' | 'Email'): Promise<void> {
  return tellOwner(person, `joined:${person.email}`, 'New player joined', [['Signed up with', how]])
}

export async function gameStarted(userId: string, game: { watchOnly: boolean; opponents: string[] }): Promise<void> {
  if (!process.env.OWNER_EMAIL) return
  try {
    const [person, played] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
      prisma.gameRecord.count({ where: { userId } }),
    ])
    if (!person || played > 0) return
    await tellOwner(person, `first-game:${userId}`, game.watchOnly ? 'New player is watching a first game' : 'New player is at the table', [
      ['Mode', game.watchOnly ? 'Watching' : 'Playing'],
      ['Against', game.opponents.join(', ')],
    ])
  } catch (err) {
    console.error('[alerts] first game alert failed:', (err as Error).message)
    report('owner alerts', err)
  }
}
