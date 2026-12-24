import { cookies } from 'next/headers'
import { HomeScreen } from '@/components/home/HomeScreen'
import { JsonLd } from '@/components/JsonLd'
import { GAME_GRAPH, publicPage } from '@/lib/seo'
import { PAGES } from '@/lib/site'

export const metadata = publicPage(PAGES.home)

interface HomeProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function HomePage({ searchParams }: HomeProps) {
  const { play } = await searchParams
  const signedOut = !(await cookies()).getAll().some(c => c.name.includes('session-token'))
  return (
    <>
      <JsonLd graph={GAME_GRAPH} />
      <HomeScreen startInLobby={play === '1'} signedOut={signedOut} />
    </>
  )
}
