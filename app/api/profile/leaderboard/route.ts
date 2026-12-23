import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/db'
import { hashToken } from '@/lib/apiSecurity'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const stats = await prisma.gameRecord.groupBy({
    by: ['userId'],
    where: { OR: [{ result: null }, { result: { not: 'watched' } }] },
    _count: { id: true },
    _sum: { rounds: true },
    having: { id: { _count: { gte: 1 } } },
  })

  const winCounts = await prisma.gameRecord.groupBy({
    by: ['userId'],
    where: { result: 'win' },
    _count: { id: true },
  })
  const winMap = new Map(winCounts.map((w: { userId: string; _count: { id: number } }) => [w.userId, w._count.id]))

  const userIds = stats.map((s: { userId: string }) => s.userId)
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, image: true },
  })
  const userMap = new Map(users.map((u: { id: string; name: string | null; image: string | null }) => [u.id, u]))

  const leaderboard = stats
    .map((s: { userId: string; _count: { id: number }; _sum: { rounds: number | null } }) => {
      const user = userMap.get(s.userId)
      const total = s._count.id
      const wins = winMap.get(s.userId) ?? 0
      const winRate = total > 0 ? Math.round((wins / total) * 100) : 0

      return {
        userId: s.userId === session.user.id ? s.userId : hashToken(s.userId).slice(0, 12),
        name: user?.name ?? 'Anonymous',
        image: user?.image ?? null,
        totalGames: total,
        wins,
        winRate,
        totalRounds: s._sum.rounds ?? 0,
      }
    })
    .sort((a: { wins: number; winRate: number; totalGames: number }, b: { wins: number; winRate: number; totalGames: number }) => {
      if (b.wins !== a.wins) return b.wins - a.wins
      if (b.winRate !== a.winRate) return b.winRate - a.winRate
      return b.totalGames - a.totalGames
    })
    .slice(0, 20)

  return NextResponse.json({
    leaderboard,
    currentUserId: session.user.id,
  })
}
