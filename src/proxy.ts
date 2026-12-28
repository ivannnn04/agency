import { withAuth } from 'next-auth/middleware'
import { NextResponse } from 'next/server'

export default withAuth(
  function middleware(req) {
    const { token } = req.nextauth
    const { pathname } = req.nextUrl

    if (!token) return NextResponse.next()

    // Lead managers can only see their own leads area
    if (token.role === 'manager' && !pathname.startsWith('/my-leads')) {
      return NextResponse.redirect(new URL('/my-leads', req.url))
    }

    // Admins never land on the manager area
    if (token.role === 'admin' && pathname.startsWith('/my-leads')) {
      return NextResponse.redirect(new URL('/', req.url))
    }

    return NextResponse.next()
  },
  {
    callbacks: { authorized: ({ token }) => !!token },
    pages: { signIn: '/login' },
  },
)

export const config = {
  // Everything is NextAuth-protected EXCEPT:
  // - /login (admin + manager sign-in)
  // - /team/* (designer area — its own Supabase auth); the trailing slash
  //   matters: a bare "team"/"client" prefix also let /team-admin and
  //   /clients through without the admin login
  // - /portal/* (client portal — its own Supabase auth)
  // - /client/* (public read-only project link)
  // - /r/* + /api/recordings/* (public screen-recording share links)
  // - /api/team/*, /api/portal/*, /api/clients/accept-invite, /api/cron/*
  //   (called by designers, clients and scheduled jobs — no admin cookie there)
  // - /api/push/* (subscribe from team dashboard; dispatch from Supabase webhook)
  // - /start (public PWA launcher — routes to the right sign-in)
  // - /api/outreach (browser Claude agents post proposals with an API key)
  // - /api/strategy/* (the admin and team members with access; every route
  //   checks the admin cookie or the member's Supabase token itself)
  // - /api/passport/* (project passport: the admin and the team members on the
  //   project; every route checks the caller itself)
  // - /photo-demo + /api/photo-card (public AI postcard demo for a client)
  // - /privacy + /terms (public legal pages, linked from Google sign-in)
  // - /onboarding/* (the workspace tour video, watched by signed-in clients)
  matcher: ['/((?!login|start|team/|team$|portal|client/|r/|api/recordings|api/auth|api/team|api/portal|api/clients/accept-invite|api/cron|api/push|api/outreach|api/strategy|api/passport|api/fellow/webhook|photo-demo|api/photo-card|privacy|terms|onboarding/|api/seed-olga|_next/static|_next/image|favicon.ico|sw.js|icons/|manifest.webmanifest).*)'],
}
