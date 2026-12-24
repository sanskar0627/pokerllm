import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { GET as llms } from '@/app/llms.txt/route'
import { FAQ } from '@/lib/faq'
import { GAME_GRAPH, PRIVATE_PAGE, SITE_GRAPH, pageGraph, publicPage } from '@/lib/seo'
import { INDEXNOW_KEY, PAGES, SITE_URL } from '@/lib/site'

const root = join(import.meta.dir, '../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const pages = Object.values(PAGES)

describe('search metadata', () => {
  test('titles and descriptions are unique and fit in a result', () => {
    expect(new Set(pages.map(p => p.title)).size).toBe(pages.length)
    expect(new Set(pages.map(p => p.description)).size).toBe(pages.length)
    for (const p of pages) {
      expect(p.title.length).toBeLessThanOrEqual(60)
      expect(p.description.length).toBeGreaterThan(110)
      expect(p.description.length).toBeLessThanOrEqual(160)
    }
  })

  test('every public page has its own canonical and link preview', () => {
    for (const p of pages) {
      const m = publicPage(p)
      expect(m.alternates?.canonical).toBe(p.path)
      expect(m.openGraph?.url).toBe(p.path)
      expect(m.openGraph?.title).toBe(p.title)
      expect(m.twitter?.title).toBe(p.title)
    }
  })

  test('private pages ask not to be indexed, and robots.txt lets crawlers read that', () => {
    expect(PRIVATE_PAGE.robots).toEqual({ index: false, follow: false })
    for (const dir of ['game', 'profile', 'settings', 'verify', 'forgot-password', 'reset-password']) {
      expect(read(`app/${dir}/layout.tsx`)).toContain('PRIVATE_PAGE')
    }
    expect(robots().rules).toEqual([{ userAgent: '*', allow: '/', disallow: ['/api/'] }])
  })

  test('the sitemap lists exactly the public pages with real dates', () => {
    expect(sitemap().map(e => e.url)).toEqual(pages.map(p => `${SITE_URL}${p.path}`))
    for (const p of pages) {
      expect(Date.parse(p.lastModified)).not.toBeNaN()
      expect(existsSync(join(root, 'app', p.path, 'page.tsx'))).toBe(true)
    }
  })

  test('structured data points at things that exist', () => {
    const graph = [...SITE_GRAPH, ...GAME_GRAPH, ...pages.flatMap(pageGraph)]
    const ids = new Set(graph.map(n => n['@id']))
    const refs = [...JSON.stringify(graph).matchAll(/\{"@id":"([^"]+)"\}/g)].map(m => m[1])
    expect(refs.length).toBeGreaterThan(0)
    for (const r of refs) expect(ids.has(r)).toBe(true)
    expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|review/i)
  })

  test('llms.txt repeats the FAQ word for word', async () => {
    const text = await llms().text()
    for (const { question, answer } of FAQ) expect(text).toContain(answer.length ? answer : question)
  })

  test('image and key files are on disk', () => {
    for (const f of ['favicon.ico', 'images/og.jpg', 'images/icon-192.png', 'images/icon-512.png']) expect(existsSync(join(root, 'public', f))).toBe(true)
    expect(read(`public/${INDEXNOW_KEY}.txt`)).toBe(INDEXNOW_KEY)
  })
})

describe('home page for signed-out visitors', () => {
  test('it never opens a game socket, which would send visitors and crawlers to /login', () => {
    const home = read('components/home/HomeScreen.tsx')
    expect(home).not.toContain('useSocket')
    expect(home).toContain('{session && !transitioning && <HomeResume />}')
    expect(home).toContain("if (screen === 'home' || !session)")
  })
})
