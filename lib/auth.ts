import NextAuth, { CredentialsSignin } from 'next-auth'
import type { Adapter } from 'next-auth/adapters'
import Credentials from 'next-auth/providers/credentials'
import Google from 'next-auth/providers/google'
import { PrismaAdapter } from '@auth/prisma-adapter'
import { compare } from 'bcryptjs'
import { prisma } from '@/lib/db'
import { rateLimit, clientIpFrom, UNKNOWN_CLIENT } from '@/lib/rateLimit'
import { hashToken, normalizeEmail, passwordProof, readPasswordProof, safeEqual, VERIFY_WAIT_COOKIE } from '@/lib/apiSecurity'
import { newPlayerJoined } from '@/lib/ownerAlerts'
import { isSessionRevoked, sessionStart, SESSION_MAX_AGE_SEC } from '@/lib/sessions'

class LoginError extends CredentialsSignin {
  constructor(code: 'TOO_MANY_ATTEMPTS' | 'EMAIL_NOT_VERIFIED' | 'PASSWORD_NEEDED' | 'WRONG_PASSWORD') {
    super(code)
    this.code = code
  }
}

const DUMMY_HASH = '$2b$12$ucgCdBLQWoSLeSV.TLKqDuPDnCia8AWf8vZN88Xi8C6OfvgGWNZjW'

async function consumeVerificationToken(rawToken: string, cookies: string, password: string) {
  const token = hashToken(rawToken)
  const vt = await prisma.verificationToken.findUnique({ where: { token } })
  if (!vt || vt.expires < new Date()) return null

  const user = await prisma.user.findUnique({ where: { email: vt.identifier } })
  if (!user) return null

  if (!user.emailVerified && user.passwordHash) {
    const cookie = cookies.split(/;\s*/).find(c => c.startsWith(`${VERIFY_WAIT_COOKIE}=`))?.slice(VERIFY_WAIT_COOKIE.length + 1)
    const sameBrowser = safeEqual(readPasswordProof(cookie, vt.identifier), passwordProof(vt.identifier, user.passwordHash))
    if (!sameBrowser) {
      if (!password) throw new LoginError('PASSWORD_NEEDED')
      if (!await compare(password, user.passwordHash)) throw new LoginError('WRONG_PASSWORD')
    }
  }

  const { count } = await prisma.verificationToken.deleteMany({ where: { token } })
  if (count === 0) return null

  if (!user.emailVerified) {
    const verified = await prisma.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash },
      data: { emailVerified: new Date() },
    })
    if (verified.count === 0) return null
    void newPlayerJoined(user, 'Email')
  }

  return { id: user.id, name: user.name, email: user.email, image: user.image }
}

async function claimEmailFromGoogle(email: string, name?: string | null): Promise<void> {
  const { count } = await prisma.user.updateMany({
    where: { email, emailVerified: null },
    data: { emailVerified: new Date(), passwordHash: null },
  })
  if (count === 0) return
  void newPlayerJoined({ email, name }, 'Google')
  await prisma.verificationToken.deleteMany({ where: { identifier: email } })
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  adapter: PrismaAdapter(prisma) as Adapter,
  session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SEC },
  pages: {
    signIn: '/login',
  },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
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

        const ip = clientIpFrom(request)
        const windowMs = 15 * 60 * 1000
        if (
          (ip !== UNKNOWN_CLIENT && !rateLimit(`login-ip:${ip}`, 50, windowMs).allowed) ||
          !rateLimit(`login:${email}|${ip}`, 10, windowMs).allowed ||
          !rateLimit(`login:${email}`, 50, windowMs).allowed
        ) {
          throw new LoginError('TOO_MANY_ATTEMPTS')
        }

        const startedAt = Date.now()
        const user = await prisma.user.findUnique({
          where: { email },
        })

        const isValid = await compare(password, user?.passwordHash ?? DUMMY_HASH)
        if (!user?.passwordHash || !isValid) {
          return null
        }

        if (!user.emailVerified) {
          throw new LoginError('EMAIL_NOT_VERIFIED')
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          authAt: startedAt,
        }
      },
    }),
    Credentials({
      id: 'verify-token',
      name: 'verify-token',
      credentials: {
        token: { label: 'Token', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const { token, password } = credentials
        if (typeof token !== 'string' || !token) return null
        const ip = clientIpFrom(request)
        const limit = ip === UNKNOWN_CLIENT ? 200 : 20
        if (!rateLimit(`verify:${ip}`, limit, 10 * 60 * 1000).allowed) throw new LoginError('TOO_MANY_ATTEMPTS')
        return consumeVerificationToken(token, request.headers.get('cookie') ?? '', typeof password === 'string' ? password : '')
      },
    }),
  ],
  events: {
    createUser({ user }) {
      void newPlayerJoined(user, 'Google')
    },
    async linkAccount({ account, profile }) {
      const email = profile.email?.toLowerCase()
      if (account.provider === 'google' && email) await claimEmailFromGoogle(email)
    },
  },
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.provider !== 'google') return true
      const email = profile?.email?.toLowerCase()
      if (!email || profile?.email_verified !== true) return false
      await claimEmailFromGoogle(email, profile.name)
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
        token.authAt = (user as { authAt?: number }).authAt ?? Date.now()
        return token
      }
      const userId = (token.id ?? token.sub) as string | undefined
      return userId && await isSessionRevoked(userId, sessionStart(token)) ? null : token
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string
      }
      return session
    },
  },
})
