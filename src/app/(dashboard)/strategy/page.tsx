'use client'

import StrategySpace from '@/components/strategy/StrategySpace'

// «Стратегія» for the admin. The same space opens for team members with access
// at /team/strategy.
export default function StrategyPage() {
  return (
    <div className="h-full">
      <StrategySpace />
    </div>
  )
}
