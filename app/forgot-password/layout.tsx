import type { Metadata } from 'next'
import { PRIVATE_PAGE } from '@/lib/seo'

export const metadata: Metadata = {
  ...PRIVATE_PAGE,
  title: 'Forgot Password',
  description: 'Get a link to choose a new PokerLLM password.',
}

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return children
}
