'use client'

import { Flame, Target, Gauge, Zap, Lightbulb, Hourglass, MessageSquare, Plus, ArrowRight, PenTool, FileText, CalendarDays } from 'lucide-react'
import { krProgress, quarterElapsed, quarterLabel, STATUSES } from '@/lib/strategy/shared'
import { useStrategy, type Initiative } from './store'
import { Progress, todayIso, fmtDate, Avatar, daysBetween } from './ui'
import { KpiTile } from './Kpi'
import { paceColor } from './Okr'
import { useCreateInitiative } from './Initiatives'
import { Upcoming } from './Calendar'

function Row({ it, note, tone }: { it: Initiative; note?: string; tone?: 'red' | 'amber' }) {
  const { openInitiative, person } = useStrategy()
  return (
    <button onClick={() => openInitiative(it.id)} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-gray-50 text-left">
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: STATUSES.find(s => s.key === it.status)!.color }} />
      <span className="text-sm text-gray-900 flex-1 truncate">{it.title}</span>
      {note && <span className={`text-xs whitespace-nowrap ${tone === 'red' ? 'text-red-600 font-medium' : tone === 'amber' ? 'text-amber-600' : 'text-gray-400'}`}>{note}</span>}
      {person(it.owner) && <Avatar person={person(it.owner)} size={18} />}
    </button>
  )
}

function Card({ icon, title, count, children, action }: { icon: React.ReactNode; title: string; count?: number; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 flex flex-col">
      <div className="flex items-center gap-2 mb-2">
        <span className="text-gray-500">{icon}</span>
        <span className="text-sm font-semibold text-gray-900">{title}</span>
        {count != null && <span className="text-xs text-gray-400">{count}</span>}
        <span className="ml-auto">{action}</span>
      </div>
      <div className="flex-1 -mx-1">{children}</div>
    </div>
  )
}

export default function Overview({ quarter }: { quarter: string }) {
  const { me, initiatives, okr, kpis, unreadChat, goto } = useStrategy()
  const create = useCreateInitiative()
  const today = todayIso()
  const open = initiatives.filter(i => i.status !== 'done')
  const overdue = open.filter(i => i.due_date && i.due_date < today).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const soon = open.filter(i => i.due_date && i.due_date >= today && daysBetween(today, i.due_date) <= 7).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const doing = initiatives.filter(i => i.status === 'doing')
  const stale = doing.filter(i => daysBetween(i.updated_at.slice(0, 10), today) >= 10)
  const ideas = initiatives.filter(i => i.status === 'idea')
  const objectives = okr.objectives.filter(o => o.quarter === quarter)
  const expected = quarterElapsed(quarter)
  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Доброго ранку' : hour < 18 ? 'Добрий день' : 'Добрий вечір'
  const doneQ = initiatives.filter(i => i.status === 'done').length

  return (
    <div className="space-y-5">
      <div className="flex items-end gap-4 flex-wrap">
        <div>
          <div className="text-2xl font-bold text-gray-900">{hello}{me ? `, ${me.name.split(' ')[0]}` : ''}</div>
          <div className="text-sm text-gray-500 mt-0.5">
            {quarterLabel(quarter)} · пройшло {Math.round(expected * 100)}% кварталу · {doing.length} в роботі · {doneQ} готово
          </div>
        </div>
        <div className="flex gap-2 ml-auto flex-wrap">
          <button onClick={() => create({ title: 'Нова ініціатива', status: 'plan' })} className="inline-flex items-center gap-1.5 text-sm bg-gray-900 text-white rounded-lg px-3 py-2"><Plus size={14} />Ініціатива</button>
          <button onClick={() => goto('boards', { boardId: 'new' })} className="inline-flex items-center gap-1.5 text-sm border border-gray-200 bg-white rounded-lg px-3 py-2 hover:border-gray-400"><PenTool size={14} />Дошка</button>
          <button onClick={() => goto('docs', { docId: 'new' })} className="inline-flex items-center gap-1.5 text-sm border border-gray-200 bg-white rounded-lg px-3 py-2 hover:border-gray-400"><FileText size={14} />Документ</button>
          <button onClick={() => goto('chat')} className="relative inline-flex items-center gap-1.5 text-sm border border-gray-200 bg-white rounded-lg px-3 py-2 hover:border-gray-400">
            <MessageSquare size={14} />Чат{unreadChat > 0 && <span className="ml-1 text-[11px] font-semibold bg-red-500 text-white rounded-full px-1.5">{unreadChat}</span>}
          </button>
        </div>
      </div>

      {/* OKR */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4">
        <div className="flex items-center gap-2 mb-3">
          <Target size={16} className="text-gray-500" /><span className="text-sm font-semibold text-gray-900">Цілі кварталу</span>
          <button onClick={() => goto('okr')} className="ml-auto text-xs text-gray-500 hover:text-gray-900 inline-flex items-center gap-1">OKR<ArrowRight size={12} /></button>
        </div>
        {!objectives.length ? (
          <button onClick={() => goto('okr')} className="w-full text-sm text-gray-500 border border-dashed border-gray-300 rounded-xl py-6 hover:border-gray-500">Постав 2–3 цілі на {quarterLabel(quarter)} →</button>
        ) : (
          <div className="grid md:grid-cols-3 gap-3">
            {objectives.map(o => {
              const krs = okr.key_results.filter(k => k.objective_id === o.id)
              const p = krs.length ? krs.reduce((s, k) => s + krProgress(k), 0) / krs.length : 0
              return (
                <button key={o.id} onClick={() => goto('okr')} className="text-left rounded-xl bg-gray-50 p-3 hover:bg-gray-100">
                  <div className="flex items-start gap-2">
                    <span className="text-sm font-medium text-gray-900 flex-1 line-clamp-2">{o.title}</span>
                    <span className="text-sm font-bold" style={{ color: paceColor(p, expected) }}>{Math.round(p * 100)}%</span>
                  </div>
                  <div className="mt-2"><Progress value={p} color={paceColor(p, expected)} expected={expected} /></div>
                  <div className="text-[11px] text-gray-400 mt-1.5">{krs.length} ключових результатів</div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* KPI */}
      {kpis.kpis.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Gauge size={16} className="text-gray-500" /><span className="text-sm font-semibold text-gray-900">KPI</span>
            <button onClick={() => goto('kpi')} className="ml-auto text-xs text-gray-500 hover:text-gray-900 inline-flex items-center gap-1">Усі<ArrowRight size={12} /></button>
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{kpis.kpis.slice(0, 4).map(k => <KpiTile key={k.id} k={k} onOpen={() => goto('kpi')} />)}</div>
        </div>
      )}

      <Card icon={<CalendarDays size={16} />} title="Найближчі 7 днів" action={<button onClick={() => goto('calendar')} className="text-xs text-gray-500 hover:text-gray-900 inline-flex items-center gap-1">Календар<ArrowRight size={12} /></button>}>
        <Upcoming />
      </Card>

      <div className="grid lg:grid-cols-3 gap-3">
        <Card icon={<Flame size={16} />} title="Горить" count={overdue.length + soon.length}>
          {!overdue.length && !soon.length && <div className="text-sm text-gray-400 px-3 py-4">Дедлайнів на найближчий тиждень немає</div>}
          {overdue.map(i => <Row key={i.id} it={i} note={`прострочено ${fmtDate(i.due_date)}`} tone="red" />)}
          {soon.map(i => <Row key={i.id} it={i} note={fmtDate(i.due_date)} tone="amber" />)}
        </Card>
        <Card icon={<Zap size={16} />} title="В роботі" count={doing.length} action={<button onClick={() => goto('initiatives')} className="text-xs text-gray-500 hover:text-gray-900">Канбан</button>}>
          {!doing.length && <div className="text-sm text-gray-400 px-3 py-4">Нічого не в роботі. Перетягни ініціативу в «В роботі».</div>}
          {doing.slice(0, 8).map(i => <Row key={i.id} it={i} note={i.checklist_total ? `${i.checklist_done}/${i.checklist_total}` : undefined} />)}
        </Card>
        <Card icon={stale.length ? <Hourglass size={16} /> : <Lightbulb size={16} />} title={stale.length ? 'Застрягли (10+ днів без руху)' : 'Ідеї, що чекають'} count={stale.length || ideas.length}>
          {(stale.length ? stale : ideas).slice(0, 8).map(i => <Row key={i.id} it={i} note={stale.length ? `${daysBetween(i.updated_at.slice(0, 10), today)} дн` : undefined} />)}
          {!stale.length && !ideas.length && <div className="text-sm text-gray-400 px-3 py-4">Кидай ідеї в чат — одним кліком вони стають завданнями</div>}
        </Card>
      </div>
    </div>
  )
}
