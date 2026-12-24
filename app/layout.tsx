import type { Metadata, Viewport } from 'next'
import { Chakra_Petch, Press_Start_2P } from 'next/font/google'
import { Providers } from '@/components/Providers'
import { BfcacheFix } from '@/components/BfcacheFix'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { JsonLd } from '@/components/JsonLd'
import { SITE_GRAPH } from '@/lib/seo'
import { PAGES, SITE_NAME, SITE_URL } from '@/lib/site'
import './globals.css'

const chakraPetch = Chakra_Petch({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  display: 'swap',
  variable: '--font-chakra-petch',
})

const pressStart = Press_Start_2P({
  subsets: ['latin'],
  weight: '400',
  display: 'swap',
  variable: '--font-press-start',
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1a0a2e',
}

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: PAGES.home.title, template: `%s · ${SITE_NAME}` },
  description: PAGES.home.description,
  applicationName: SITE_NAME,
  authors: [{ name: 'Sanskar Shukla', url: 'https://www.sanskarshukla.com' }],
  creator: 'Sanskar Shukla',
  robots: {
    index: true,
    follow: true,
    'max-image-preview': 'large',
    'max-snippet': -1,
    'max-video-preview': -1,
  },
  verification: { other: { 'msvalidate.01': '6AF50858F3D157E627AC5FAEE7C9E89E' } },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/images/icon-192.png', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/images/apple-icon-180.png',
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${chakraPetch.variable} ${pressStart.variable}`} suppressHydrationWarning>
      <body className="font-game antialiased" suppressHydrationWarning>
        <JsonLd graph={SITE_GRAPH} />
        <BfcacheFix />
        <Providers>
          <ErrorBoundary>{children}</ErrorBoundary>
        </Providers>
      </body>
    </html>
  )
}
