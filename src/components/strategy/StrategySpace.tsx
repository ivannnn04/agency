'use client'

import { useCallback, useEffect, useState } from 'react'
import { LayoutDashboard, Target, Gauge, Columns3, MessageSquare, FileText, PenTool, ShieldCheck, Compass, ArrowLeft, AlertTriangle, CalendarDays } from 'lucide-react'
import { quarterOf } from '@/lib/strategy/shared'
import { StrategyProvider, useStrategy, type Tab } from './store'
import { Avatar } from './ui'
import Overview from './Overview'
import Okr from './Okr'
import Kpi from './Kpi'
import Initiatives from './Initiatives'
import Chat from './Chat'
import Docs from './Docs'
import Boards from './Boards'
import Access from './Access'
import Calendar from './Calendar'
import InitiativeDrawer from './InitiativeDrawer'

// «Стратегія»: the shared planning space of the admin and the people he lets
// in. Overview, OKR, KPI, strategic initiatives (kanban / timeline / list),
// chat with threads, docs and whiteboards — all linked to each other.

const TABS: { key: Tab; label: string; icon: typeof Target; admin?: boolean }[] = [
  { key: 'overview', label: 'Огляд', icon: LayoutDashboard },
  { key: 'initiatives', label: 'Ініціативи', icon: Columns3 },
  { key: 'calendar', label: 'Календар', icon: CalendarDays },
  { key: 'okr', label: 'OKR', icon: Target },
  { key: 'kpi', label: 'KPI', icon: Gauge },
  { key: 'chat', label: 'Чат', icon: MessageSquare },
  { key: 'docs', label: 'Документи', icon: FileText },
  { key: 'boards', label: 'Дошки', icon: PenTool },
  { key: 'access', label: 'Доступ', icon: ShieldCheck, admin: true },
]

function Shell({ tab, setTab, open, clearOpen, backHref }: {
  tab: Tab; setTab: (t: Tab) => void; open: { docId?: string; boardId?: string }; clearOpen: () => void; backHref?: string
}) {
  const { me, people, error, loading, openedInitiative, openInitiative, unreadChat } = useStrategy()
  const [quarter, setQuarter] = useState(quarterOf())

  if (loading) return <div className="p-8 text-sm text-gray-500">Відкриваю «Стратегію»…</div>
  if (error && !me) {
    return (
      <div className="p-8 max-w-lg">
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">{error}</div>
            {/міграц/i.test(error) && <div className="mt-1">Supabase → SQL Editor → встав <code>supabase/strategy_migration.sql</code> → Run.</div>}
          </div>
        </div>
      </div>
    )
  }
  const full = tab === 'chat' || tab === 'docs' || tab === 'boards' || tab === 'initiatives' || tab === 'calendar'

  return (
    <div className="flex flex-col h-full min-h-0 bg-gray-50">
      <header className="flex items-center gap-3 px-4 sm:px-6 h-14 border-b border-gray-200 bg-white flex-shrink-0">
        {backHref && <a href={backHref} className="p-1.5 -ml-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100"><ArrowLeft size={18} /></a>}
        <div className="w-8 h-8 rounded-xl bg-gray-900 text-white flex items-center justify-center"><Compass size={17} /></div>
        <div>
          <div className="text-base font-bold text-gray-900 leading-tight">Стратегія</div>
          <div className="text-[11px] text-gray-400 leading-tight hidden sm:block">Плани, OKR, KPI, ідеї — тільки для вас</div>
        </div>
        <div className="flex -space-x-1.5 ml-auto">{people.map(p => <Avatar key={p.key} person={p} size={28} ring />)}</div>
      </header>
      <nav className="flex gap-1 px-3 sm:px-5 border-b border-gray-200 bg-white overflow-x-auto flex-shrink-0">
        {TABS.filter(t => !t.admin || me?.isAdmin).map(t => (
          <button
            key={t.key} onClick={() => setTab(t.key)}
            className={`relative flex items-center gap-1.5 text-sm px-3 py-2.5 -mb-px border-b-2 whitespace-nowrap ${tab === t.key ? 'border-gray-900 text-gray-900 font-medium' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
          >
            <t.icon size={15} />{t.label}
            {t.key === 'chat' && unreadChat > 0 && tab !== 'chat' && <span className="text-[10px] font-semibold bg-red-500 text-white rounded-full px-1.5">{unreadChat}</span>}
          </button>
        ))}
      </nav>
      <main className={`flex-1 min-h-0 ${full ? 'flex flex-col' : 'overflow-y-auto'} p-3 sm:p-5`}>
        <div className={full ? 'flex-1 min-h-0 flex flex-col' : 'max-w-6xl mx-auto'}>
          {tab === 'overview' && <Overview quarter={quarter} />}
          {tab === 'okr' && <Okr quarter={quarter} setQuarter={setQuarter} />}
          {tab === 'kpi' && <Kpi />}
          {tab === 'initiatives' && <Initiatives />}
          {tab === 'calendar' && <Calendar />}
          {tab === 'chat' && <Chat />}
          {tab === 'docs' && <Docs openId={open.docId} onOpened={clearOpen} />}
          {tab === 'boards' && <Boards openId={open.boardId} onOpened={clearOpen} />}
          {tab === 'access' && me?.isAdmin && <Access />}
        </div>
      </main>
      {openedInitiative && <InitiativeDrawer key={openedInitiative} id={openedInitiative} onClose={() => openInitiative(null)} />}
    </div>
  )
}

export default function StrategySpace({ backHref }: { backHref?: string }) {
  const [tab, setTabState] = useState<Tab>('overview')
  const [open, setOpen] = useState<{ docId?: string; boardId?: string }>({})

  // The tab lives in the address (#okr, #boards…) so a reload keeps it
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab
    if (TABS.some(t => t.key === h)) setTabState(h)
  }, [])
  const setTab = useCallback((t: Tab) => {
    setTabState(t)
    history.replaceState(null, '', `#${t}`)
  }, [])
  const goto = useCallback((t: Tab, opts?: { docId?: string; boardId?: string }) => {
    setOpen(opts ?? {})
    setTab(t)
  }, [setTab])
  const clearOpen = useCallback(() => setOpen({}), [])

  return (
    <StrategyProvider goto={goto}>
      <Shell tab={tab} setTab={setTab} open={open} clearOpen={clearOpen} backHref={backHref} />
    </StrategyProvider>
  )
}
