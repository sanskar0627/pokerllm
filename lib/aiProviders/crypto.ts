import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto'

const VERSION = 'v1'

let cachedKey: Buffer | null = null

function masterKey(): Buffer {
  if (cachedKey) return cachedKey

  const explicit = process.env.AI_KEY_ENCRYPTION_SECRET
  if (explicit) {
    const buf = Buffer.from(explicit, 'base64')
    if (buf.length !== 32) {
      throw new Error('AI_KEY_ENCRYPTION_SECRET must be 32 bytes of base64 (openssl rand -base64 32)')
    }
    cachedKey = buf
    return buf
  }

  const authSecret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!authSecret) {
    throw new Error('No AI_KEY_ENCRYPTION_SECRET or AUTH_SECRET configured — cannot encrypt API keys')
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn('[aiProviders] ⚠ Deriving vault key from AUTH_SECRET. Set a dedicated AI_KEY_ENCRYPTION_SECRET in production.')
  }
  cachedKey = Buffer.from(hkdfSync('sha256', authSecret, 'pokerllm-ai-key-vault', 'ai-provider-keys-v1', 32))
  return cachedKey
}

const b64u = {
  enc: (b: Buffer) => b.toString('base64url'),
  dec: (s: string) => Buffer.from(s, 'base64url'),
}

export function encryptApiKey(plaintext: string, ownerUserId: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv)
  cipher.setAAD(Buffer.from(ownerUserId, 'utf8'))
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${VERSION}.${b64u.enc(iv)}.${b64u.enc(ct)}.${b64u.enc(tag)}`
}

export function decryptApiKey(stored: string, ownerUserId: string): string {
  const [version, ivB64, ctB64, tagB64] = stored.split('.')
  if (version !== VERSION || !ivB64 || !ctB64 || !tagB64) {
    throw new Error('Unrecognized encrypted key format')
  }
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), b64u.dec(ivB64), { authTagLength: 16 })
  decipher.setAAD(Buffer.from(ownerUserId, 'utf8'))
  decipher.setAuthTag(b64u.dec(tagB64))
  return Buffer.concat([decipher.update(b64u.dec(ctB64)), decipher.final()]).toString('utf8')
}

export function keyLast4(plaintext: string): string {
  return plaintext.slice(-4)
}

export function fingerprint(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex').slice(0, 16)
}
