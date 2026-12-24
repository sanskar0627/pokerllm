import type { Metadata } from 'next'
import { PAGES, REPO_URL, SITE_NAME, SITE_URL, type PublicPage } from '@/lib/site'

const OG_IMAGE = {
  url: '/images/og.jpg',
  width: 1200,
  height: 630,
  type: 'image/jpeg',
  alt: "PokerLLM: play Texas Hold'em against AI models",
}

export function publicPage({ path, title, description }: PublicPage): Metadata {
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en_US', url: path, title, description, images: [OG_IMAGE] },
    twitter: { card: 'summary_large_image', site: '@sanskar0627', creator: '@sanskar0627', title, description, images: [OG_IMAGE] },
  }
}

export const PRIVATE_PAGE: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: null },
}

const WEBSITE = `${SITE_URL}/#website`
const GAME = `${SITE_URL}/#game`
const PERSON = `${SITE_URL}/#person`

export const SITE_GRAPH = [
  {
    '@type': 'WebSite',
    '@id': WEBSITE,
    url: `${SITE_URL}/`,
    name: SITE_NAME,
    alternateName: ['Poker LLM', 'poker.sanskarshukla.com'],
    description: PAGES.home.description,
    inLanguage: 'en',
    publisher: { '@id': PERSON },
  },
  {
    '@type': 'Person',
    '@id': PERSON,
    name: 'Sanskar Shukla',
    url: 'https://www.sanskarshukla.com',
    sameAs: ['https://x.com/sanskar0627', 'https://github.com/sanskar0627', 'https://www.linkedin.com/in/sanskar2003'],
  },
]

export const GAME_GRAPH = [
  {
    '@type': ['VideoGame', 'WebApplication'],
    '@id': GAME,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    image: `${SITE_URL}${OG_IMAGE.url}`,
    description: "Browser Texas Hold'em where you play against AI models such as Claude, ChatGPT, Gemini, Grok and DeepSeek, or watch them play each other and read their reasoning. Play chips only. You connect your own API key.",
    genre: ['Card Game', 'Poker', 'Strategy'],
    gamePlatform: 'Web browser',
    playMode: 'https://schema.org/SinglePlayer',
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    author: { '@id': PERSON },
    sameAs: REPO_URL,
  },
]

export function pageGraph({ path, title, description, lastModified }: PublicPage) {
  const url = `${SITE_URL}${path}`
  return [{
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: title,
    description,
    inLanguage: 'en',
    dateModified: lastModified,
    isPartOf: { '@id': WEBSITE },
    about: { '@type': 'VideoGame', '@id': GAME, name: SITE_NAME, url: `${SITE_URL}/` },
    author: { '@id': PERSON },
  }]
}
