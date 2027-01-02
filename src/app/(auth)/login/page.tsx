'use client'

import { useState } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'

// The page the admin was opening when asked to sign in; the dashboard otherwise
function wanted(): string {
  const raw = new URLSearchParams(window.location.search).get('callbackUrl')
  if (!raw) return '/overview'
  const url = new URL(raw, window.location.origin)
  const own = url.origin === window.location.origin && !['/', '/login'].includes(url.pathname)
  return own ? url.pathname + url.search : '/overview'
}

export default function LoginPage() {
  const [tab, setTab]           = useState<'admin' | 'manager'>('admin')
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const router = useRouter()

  async function handleManagerLogin(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    const res = await signIn('credentials', {
      email, password, redirect: false, callbackUrl: '/my-leads',
    })
    setLoading(false)
    if (res?.error) {
      setError('Невірний email або пароль')
    } else {
      router.push('/my-leads')
    }
  }

  return (
    <div className="min-h-screen bg-[#00140c] flex items-center justify-center">
      <div className="bg-[#0a2a1c] rounded-2xl p-10 w-full max-w-md text-center shadow-2xl">
        <div className="mb-8">
          <div className="w-16 h-16 bg-teal-500 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <span className="text-2xl font-bold text-white">G</span>
          </div>
          <h1 className="text-2xl font-bold text-white">Gudrix Cowork Space</h1>
          <p className="text-gray-400 mt-2 text-sm">Управління бізнесом</p>
        </div>

        {/* Tabs */}
        <div className="flex bg-[#00140c] rounded-xl p-1 mb-6">
          {([
            ['admin', 'Адмін'],
            ['manager', 'Менеджер'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => { setTab(key); setError('') }}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === key ? 'bg-teal-500 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'admin' ? (
          <button
            onClick={() => signIn('google', { callbackUrl: wanted() })}
            className="w-full flex items-center justify-center gap-3 bg-white text-gray-800 font-medium py-3 px-6 rounded-xl hover:bg-gray-100 transition-colors"
          >
            <svg width="20" height="20" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
            </svg>
            Увійти через Google
          </button>
        ) : (
          <form onSubmit={handleManagerLogin} className="flex flex-col gap-3 text-left">
            <div>
              <label className="block text-xs text-gray-400 mb-1">Email</label>
              <input
                type="email" required
                value={email} onChange={e => setEmail(e.target.value)}
                placeholder="manager@example.com"
                className="w-full bg-[#00140c] border border-white/10 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-teal-500 placeholder-gray-600"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1">Пароль</label>
              <input
                type="password" required
                value={password} onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-[#00140c] border border-white/10 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-teal-500 placeholder-gray-600"
              />
            </div>
            {error && <p className="text-red-400 text-xs">{error}</p>}
            <button
              type="submit" disabled={loading}
              className="w-full bg-teal-500 hover:bg-teal-600 disabled:opacity-50 text-white font-medium py-3 rounded-xl text-sm transition-colors mt-1"
            >
              {loading ? 'Вхід...' : 'Увійти'}
            </button>
          </form>
        )}

        <a href="/team/login" className="block text-center text-xs text-gray-500 hover:text-[#2affaa] mt-6 transition-colors">
          Я в команді — вхід для учасників →
        </a>
      </div>
    </div>
  )
}
