'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getAuthedUser } from '@/lib/supabase'
import StrategySpace from '@/components/strategy/StrategySpace'

// «Стратегія» for a team member the admin let in. The API checks access on
// every request; without it the page shows "no access".
export default function TeamStrategyPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)

  useEffect(() => {
    getAuthedUser().then(u => {
      if (!u) router.replace('/team/login')
      else setReady(true)
    })
  }, [router])

  if (!ready) return <div className="p-8 text-sm text-gray-500">Завантаження…</div>
  return (
    <div className="h-dvh">
      <StrategySpace backHref="/team/dashboard" />
    </div>
  )
}
