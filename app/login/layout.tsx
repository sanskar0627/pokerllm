import { publicPage } from '@/lib/seo'
import { PAGES } from '@/lib/site'

export const metadata = publicPage(PAGES.login)

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children
}
