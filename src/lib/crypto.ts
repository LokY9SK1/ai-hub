import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

let cachedKey: Buffer | null = null

function getSecret(): Buffer {
  if (cachedKey) return cachedKey
  const fromEnv = process.env.AIHUB_SECRET
  if (fromEnv && fromEnv.length >= 16) {
    cachedKey = crypto.createHash('sha256').update(fromEnv).digest()
    return cachedKey
  }
  const secretFile = path.join(process.cwd(), 'prisma', 'db', '.secret')
  if (fs.existsSync(secretFile)) {
    cachedKey = crypto.createHash('sha256').update(fs.readFileSync(secretFile, 'utf8').trim()).digest()
    return cachedKey
  }
  const generated = crypto.randomBytes(32).toString('hex')
  fs.mkdirSync(path.dirname(secretFile), { recursive: true })
  fs.writeFileSync(secretFile, generated, { mode: 0o600 })
  cachedKey = crypto.createHash('sha256').update(generated).digest()
  return cachedKey
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecret(), iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, enc]).toString('base64')
}

export function decryptSecret(stored: string): string {
  const raw = Buffer.from(stored, 'base64')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const enc = raw.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', getSecret(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
}

export function keyHint(plain: string): string {
  return plain.length <= 8 ? '••••' : `••••${plain.slice(-4)}`
}
