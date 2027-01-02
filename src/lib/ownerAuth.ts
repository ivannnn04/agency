import { cookies } from 'next/headers'
import { decode } from 'next-auth/jwt'

// The owner is one person; an admin is anyone whose Google email is allowed in.
// OWNER_EMAIL names the owner. Without it the owner is the only allowed email;
// when several are allowed nobody is the owner until OWNER_EMAIL is set, so a
// private page never opens for the wrong admin.

const list = (v?: string) => (v ?? '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)

function ownerEmail(): string | null {
  const [set] = list(process.env.OWNER_EMAIL)
  if (set) return set
  const allowed = [...new Set(list(process.env.ALLOWED_EMAIL))]
  return allowed.length === 1 ? allowed[0] : null
}

// 'setup' = an admin is asking and the owner is not named yet
export async function ownerAccess(): Promise<'owner' | 'setup' | 'no'> {
  const jar = await cookies()
  const sessionToken =
    jar.get('__Secure-next-auth.session-token')?.value ??
    jar.get('next-auth.session-token')?.value
  if (!sessionToken) return 'no'
  const token = await decode({ token: sessionToken, secret: process.env.NEXTAUTH_SECRET! }).catch(() => null)
  if (token?.role !== 'admin') return 'no'
  const owner = ownerEmail()
  if (!owner) return 'setup'
  return token.email?.toLowerCase() === owner ? 'owner' : 'no'
}
