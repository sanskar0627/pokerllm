import type { Metadata } from 'next'
import { PRIVATE_PAGE } from '@/lib/seo'

export const metadata: Metadata = {
  ...PRIVATE_PAGE,
  title: 'Choose a New Password',
}

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children
}
