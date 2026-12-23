import { NextResponse } from 'next/server'
import { cleanupUnverifiedUsers } from '@/lib/cleanup'
import { safeEqual } from '@/lib/apiSecurity'

const CRON_SECRET = process.env.CRON_SECRET

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  if (!CRON_SECRET || !authHeader || !safeEqual(authHeader, `Bearer ${CRON_SECRET}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await cleanupUnverifiedUsers()
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error('[Cron] Cleanup error:', error)
    return NextResponse.json({ error: 'Cleanup failed' }, { status: 500 })
  }
}
