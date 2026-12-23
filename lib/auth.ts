import NextAuth, { CredentialsSignin } from 'next-auth'
import type { Adapter } from 'next-auth/adapters'
import Credentials from 'next-auth/providers/credentials'
import Google from 'next-auth/providers/google'
import { PrismaAdapter } from '@auth/prisma-adapter'
import { compare } from 'bcryptjs'
import { prisma } from '@/lib/db'
import { rateLimit, clientIpFrom, UNKNOWN_CLIENT } from '@/lib/rateLimit'
import { hashToken, normalizeEmail } from '@/lib/apiSecurity'

/** A login failure the client may know the reason of (signIn() returns it as `code`). */
class LoginError extends CredentialsSignin {
  constructor(code: 'TOO_MANY_ATTEMPTS' | 'EMAIL_NOT_VERIFIED') {
    super(code)
    this.code = code
  }
}

/** bcrypt hash (cost 12) of discarded random bytes: nothing matches it. */
const DUMMY_HASH = '$2b$12$ucgCdBLQWoSLeSV.TLKqDuPDnCia8AWf8vZN88Xi8C6OfvgGWNZjW'

/**
 * Use up an emailed one-time token: marks its account verified and returns the
 * user, or null if the token is unknown, used or expired. Deleting comes first
 * so two simultaneous requests can't both succeed. Expired tokens are left for
 * lib/cleanup.ts, which needs them to find abandoned sign-ups.
 */
export async function consumeVerificationToken(rawToken: string) {
  const token = hashToken(rawToken)
  const vt = await prisma.verificationToken.findUnique({ where: { token } })
  if (!vt || vt.expires < new Date()) return null

  const { count } = await prisma.verificationToken.deleteMany({ where: { token } })
  if (count === 0) return null

  const user = await prisma.user.findUnique({ where: { email: vt.identifier } })
  if (!user) return null

  if (!user.emailVerified) {
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: new Date() },
    })
  }

  return { id: user.id, name: user.name, email: user.email, image: user.image }
}

/**
 * Google proved who owns this address. If the account was still unverified, any
 * password on it was set by someone who never proved that, possibly an attacker
 * who registered the address in advance, so drop it along with pending links.
 */
async function claimEmailFromGoogle(email: string): Promise<void> {
  const { count } = await prisma.user.updateMany({
    where: { email, emailVerified: null },
    data: { emailVerified: new Date(), passwordHash: null },
  })
  if (count > 0) await prisma.verificationToken.deleteMany({ where: { identifier: email } })
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  adapter: PrismaAdapter(prisma) as Adapter,
  session: { strategy: 'jwt' },
  pages: {
    signIn: '/login',
  },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      // If a user already signed up with this email (e.g. via email/password),
      // link this Google sign-in to that existing account instead of failing
      // with OAuthAccountNotLinked. Safe because the signIn callback below
      // requires a Google-verified email and first drops any password that was
      // set without verifying — only enable this for providers that verify emails.
      allowDangerousEmailAccountLinking: true,
    }),
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const { password } = credentials
        const email = normalizeEmail(credentials.email)
        if (!email || typeof password !== 'string' || !password) {
          return null
        }

        // Brute-force protection per 15 minutes. The tight limit is per email AND
        // client, so a stranger can't lock you out of your own account; the wider
        // ones stop guessing spread over many clients or many accounts.
        const ip = clientIpFrom(request)
        const windowMs = 15 * 60 * 1000
        if (
          (ip !== UNKNOWN_CLIENT && !rateLimit(`login-ip:${ip}`, 50, windowMs).allowed) ||
          !rateLimit(`login:${email}|${ip}`, 10, windowMs).allowed ||
          !rateLimit(`login:${email}`, 50, windowMs).allowed
        ) {
          throw new LoginError('TOO_MANY_ATTEMPTS')
        }

        const user = await prisma.user.findUnique({
          where: { email },
        })

        // Always do the bcrypt work, so response time doesn't reveal accounts
        const isValid = await compare(password, user?.passwordHash ?? DUMMY_HASH)
        if (!user?.passwordHash || !isValid) {
          return null
        }

        // Only reached with the correct password, so this leaks nothing
        if (!user.emailVerified) {
          throw new LoginError('EMAIL_NOT_VERIFIED')
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
        }
      },
    }),
    // Email-verification link sign-in. Clicking the link in the verification
    // email opens a fresh tab with no saved password, so we log the user in
    // using the one-time verification token itself: validate it, mark the
    // account verified, consume the token, and return the user (creates a
    // session). This lets the link land directly on the home page.
    Credentials({
      id: 'verify-token',
      name: 'verify-token',
      credentials: {
        token: { label: 'Token', type: 'text' },
      },
      async authorize(credentials) {
        const { token } = credentials
        if (typeof token !== 'string' || !token) return null
        return consumeVerificationToken(token)
      },
    }),
  ],
  events: {
    // First Google sign-in: the row was created just now, after the signIn
    // callback, and Auth.js leaves emailVerified empty for OAuth users.
    async linkAccount({ account, profile }) {
      const email = profile.email?.toLowerCase()
      if (account.provider === 'google' && email) await claimEmailFromGoogle(email)
    },
  },
  callbacks: {
    // Runs before Auth.js links the Google login to an existing account
    async signIn({ account, profile }) {
      if (account?.provider !== 'google') return true
      const email = profile?.email?.toLowerCase()
      if (!email || profile?.email_verified !== true) return false
      await claimEmailFromGoogle(email)
      return true
    },
    authorized({ auth: session, request: { nextUrl } }) {
      const isLoggedIn = !!session?.user
      const isProtected = nextUrl.pathname.startsWith('/game')

      if (isProtected && !isLoggedIn) {
        return Response.redirect(new URL('/login', nextUrl))
      }

      return true
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id
      }
      return token
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string
      }
      return session
    },
  },
})
