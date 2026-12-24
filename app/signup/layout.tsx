import { publicPage } from '@/lib/seo'
import { PAGES } from '@/lib/site'

export const metadata = publicPage(PAGES.signup)

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children
}
