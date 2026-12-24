import type { MetadataRoute } from 'next'
import { PAGES, SITE_NAME } from '@/lib/site'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: PAGES.home.description,
    start_url: '/',
    display: 'browser',
    background_color: '#0e0a1e',
    theme_color: '#1a0a2e',
    icons: [
      { src: '/images/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/images/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
