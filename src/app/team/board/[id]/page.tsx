'use client'

import { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { supabase, getAuthedUser, signOutHere } from '@/lib/supabase'
import { fetchAssigneesByTask } from '@/lib/assignees'
import { TeamMember } from '@/types'
import { PMColumn, PMTask } from '@/types/pm'
import {
  ArrowLeft, LogOut, Plus, Flag, Calendar, User, Play, Square, Timer,
  BarChart2, X, Trash2, Clock, MessageSquare, Pencil, Check, NotebookPen,
} from 'lucide-react'
import TeamNotificationBell from '@/components/TeamNotificationBell'
import ProjectProgram from '@/components/ProjectProgram'
import ProjectPassport from '@/components/passport/ProjectPassport'
import ProjectChat from '@/components/ProjectChat'
import { ChatResizeHandle, usePanelWidth } from '@/components/chat/shared'
import ProjectNotepad from '@/components/ProjectNotepad'
import { useChatUnread } from '@/lib/chatUnread'
import { DEFAULT_COLUMNS } from '@/lib/defaultColumns'
import MoveTaskProject from '@/components/MoveTaskProject'
import RichDescription from '@/components/RichDescription'
import TaskSubtasks, { SubtaskChip, SubtaskTimer, useSubtaskCounts } from '@/components/TaskSubtasks'
import { isClientReviewColumn } from '@/lib/reviewColumn'
import EstimateColumn from '@/components/EstimateColumn'
import { TaskEstimateBlock, TaskEstimateChip } from '@/components/TaskEstimate'
import TaskFiles from '@/components/TaskFiles'

interface Project {
  id: string
  name: string
  color?: string | null
  contract_currency?: string | null
  start_date?: string | null
  deadline?: string | null
}

interface ActiveTimer {
  entryId: string
  taskId: string
  // Set when the time goes on one subtask of the task
  subtaskId?: string | null
  startedAt: Date
}

const PRIORITY_COLOR: Record<string, string> = {
  low: '#9CA3AF',
  medium: '#F59E0B',
  high: '#EF4444',
}

function formatElapsed(seconds: number): string {
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatHours(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h === 0 && m === 0) return `${seconds}с`
  if (h === 0) return `${m}хв`
  return m > 0 ? `${h}г ${m}хв` : `${h}г`
}

export default function TeamBoardPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()

  const [member, setMember] = useState<TeamMember | null>(null)
  const [project, setProject] = useState<Project | null>(null)
  const [columns, setColumns] = useState<PMColumn[]>([])
  const [seedingColumns, setSeedingColumns] = useState(false)
  const [seedError, setSeedError] = useState('')
  const [tasks, setTasks] = useState<PMTask[]>([])
  const [assigneesByTask, setAssigneesByTask] = useState<Record<string, string[]>>({})
  const [allMembers, setAllMembers] = useState<Pick<TeamMember, 'id' | 'name' | 'color'>[]>([])
  const [timeByTask, setTimeByTask] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'board' | 'gantt' | 'passport'>('board')

  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null)
  useSubtaskCounts(tasks.map(t => t.id))
  const [elapsed, setElapsed] = useState(0)
  // Bumped when a timer stops, so subtask totals reload
  const [timeNonce, setTimeNonce] = useState(0)

  const [selectedTask, setSelectedTask] = useState<PMTask | null>(null)
  const [deepLinkDone, setDeepLinkDone] = useState(false)

  // ?task=<id> deep link (from the global timer chip) opens that task's panel
  useEffect(() => {
    if (deepLinkDone || tasks.length === 0) return
    const taskId = new URLSearchParams(window.location.search).get('task')
    if (taskId) {
      const t = tasks.find(x => x.id === taskId)
      if (t) setSelectedTask(t)
    }
    setDeepLinkDone(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, deepLinkDone])
  const [addingInColumn, setAddingInColumn] = useState<string | null>(null)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [saving, setSaving] = useState(false)
  const [dragOverCol, setDragOverCol] = useState<string | null>(null)
  const [chatOpen, setChatOpen] = useState(false)
  const [notepadOpen, setNotepadOpen] = useState(false)
  // Team portal has no global sidebar — this hook also plays the ping sound
  const chatUnread = useChatUnread({ self: 'team', memberId: member?.id, projectId: id, sound: true, intervalMs: 8000 })

  useEffect(() => {
    if (id) fetchAll()
  }, [id])

  // Elapsed timer counter
  useEffect(() => {
    if (!activeTimer) return
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - activeTimer.startedAt.getTime()) / 1000))
    }, 1000)
    return () => clearInterval(interval)
  }, [activeTimer])

  async function fetchAll() {
    setLoading(true)

    const user = await getAuthedUser()
    if (!user) { router.replace('/team/login'); return }

    const { data: mem } = await supabase
      .from('team_members').select('*').eq('supabase_user_id', user.id).single()
    if (!mem) { router.replace('/team/login'); return }
    setMember(mem)

    const [{ data: proj }, { data: cols }, { data: tx }, { data: mems }] = await Promise.all([
      supabase.from('projects').select('id, name, color, contract_currency').eq('id', id).single(),
      supabase.from('pm_columns').select('*').eq('project_id', id).order('position'),
      supabase.from('pm_tasks').select('*').eq('finance_project_id', id).order('created_at'),
      supabase.from('team_members').select('id, name, color'),
    ])

    if (proj) {
      setProject(proj)
      // Asked for separately: these columns arrive with a later migration,
      // and the board must still open without them
      supabase.from('projects').select('start_date, deadline').eq('id', id).maybeSingle()
        .then(({ data: dates }) => { if (dates) setProject(prev => prev ? { ...prev, ...dates } : prev) })
    }
    if (cols) setColumns(cols)
    if (mems) setAllMembers(mems)
    if (tx) {
      setTasks(tx)
      setAssigneesByTask(await fetchAssigneesByTask(tx.map(t => t.id)))
      // Total tracked time per task
      const taskIds = tx.map(t => t.id)
      if (taskIds.length > 0) {
        const { data: entries } = await supabase
          .from('time_entries')
          .select('task_id, duration_seconds')
          .in('task_id', taskIds)
          .not('ended_at', 'is', null)
        const sums: Record<string, number> = {}
        for (const e of entries ?? []) {
          sums[e.task_id] = (sums[e.task_id] ?? 0) + (e.duration_seconds ?? 0)
        }
        setTimeByTask(sums)
      }
    }

    // Restore any open timer for this member
    const { data: openEntry } = await supabase
      .from('time_entries')
      .select('*')
      .eq('team_member_id', mem.id)
      .is('ended_at', null)
      .order('started_at', { ascending: false })
      .limit(1)
      .single()

    if (openEntry) {
      setActiveTimer({
        entryId: openEntry.id,
        taskId: openEntry.task_id,
        subtaskId: (openEntry as { subtask_id?: string | null }).subtask_id ?? null,
        startedAt: new Date(openEntry.started_at),
      })
      setElapsed(Math.floor((Date.now() - new Date(openEntry.started_at).getTime()) / 1000))
    }

    setLoading(false)
  }

  // Move a task to another project: it lands in the column with the same
  // name (or the leftmost one), assignees follow as project members.
  async function moveTaskToProject(taskId: string, targetProjectId: string) {
    if (targetProjectId === id) return
    const task = tasks.find(t => t.id === taskId)
    const currentCol = columns.find(c => c.id === task?.column_id)
    const { data: cols } = await supabase
      .from('pm_columns')
      .select('id, name, position')
      .eq('project_id', targetProjectId)
      .order('position')
    const target =
      (cols ?? []).find(c => currentCol && c.name.toLowerCase() === currentCol.name.toLowerCase())
      ?? (cols ?? [])[0]
      ?? null
    const { error } = await supabase
      .from('pm_tasks')
      .update({ finance_project_id: targetProjectId, column_id: target?.id ?? null })
      .eq('id', taskId)
    if (error) return
    const mids = assigneesByTask[taskId] ?? []
    if (mids.length > 0) {
      await supabase.from('project_members').upsert(
        mids.map(m => ({ project_id: targetProjectId, team_member_id: m })),
        { onConflict: 'project_id,team_member_id' }
      )
    }
    setTasks(prev => prev.filter(t => t.id !== taskId))
    setSelectedTask(null)
  }

  // Rescue for projects that ended up without columns (created before the
  // auto-seed, or the seed insert failed): empowered members can seed them here.
  async function seedDefaultColumns() {
    if (seedingColumns) return
    setSeedingColumns(true)
    setSeedError('')
    const { data, error } = await supabase
      .from('pm_columns')
      .insert(DEFAULT_COLUMNS.map(c => ({ ...c, project_id: id })))
      .select('*')
    setSeedingColumns(false)
    if (error) { setSeedError('Не вдалося створити колонки: ' + error.message); return }
    if (data) setColumns((data as PMColumn[]).sort((a, b) => a.position - b.position))
  }

  // Re-sum a task's tracked time after manual edits in the entries editor
  async function refreshTaskTime(taskId: string) {
    const { data: entries } = await supabase
      .from('time_entries')
      .select('duration_seconds')
      .eq('task_id', taskId)
      .not('ended_at', 'is', null)
    const sum = (entries ?? []).reduce((a, e) => a + (e.duration_seconds ?? 0), 0)
    setTimeByTask(prev => ({ ...prev, [taskId]: sum }))
  }

  async function startTimer(taskId: string, subtaskId?: string) {
    // Hard rule: tracking requires an estimate on the task
    const target = tasks.find(t => t.id === taskId)
    if (target && target.estimate_hours == null) {
      window.alert('⛔ Без естімейту таймер не стартує. Постав оцінку годин у картці задачі — і трекай.')
      return
    }
    if (activeTimer) await stopTimer()

    const { data, error } = await supabase
      .from('time_entries')
      .insert({
        task_id: taskId,
        team_member_id: member!.id,
        started_at: new Date().toISOString(),
        // Time on a subtask stays on the task, marked with the subtask
        ...(subtaskId ? { subtask_id: subtaskId } : {}),
      })
      .select()
      .single()
    if (error && subtaskId && /subtask/i.test(error.message)) {
      window.alert('Трекінг на сабтасках запрацює після міграції supabase/subtasks_migration.sql')
      return
    }

    if (data) {
      setActiveTimer({ entryId: data.id, taskId, subtaskId: subtaskId ?? null, startedAt: new Date(data.started_at) })
    }
    setElapsed(0)
  }

  async function stopTimer() {
    if (!activeTimer) return
    const endedAt = new Date()
    const duration = Math.floor((endedAt.getTime() - activeTimer.startedAt.getTime()) / 1000)
    await supabase
      .from('time_entries')
      .update({ ended_at: endedAt.toISOString(), duration_seconds: duration })
      .eq('id', activeTimer.entryId)
    setTimeByTask(prev => ({
      ...prev,
      [activeTimer.taskId]: (prev[activeTimer.taskId] ?? 0) + duration,
    }))
    setActiveTimer(null)
    setElapsed(0)
    setTimeNonce(n => n + 1)
  }

  async function createTask(columnId: string) {
    if (!newTaskTitle.trim() || !member) return
    setSaving(true)

    const res = await fetch('/api/team/create-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: newTaskTitle.trim(),
        finance_project_id: id,
        column_id: columnId,
        team_member_id: member.id,
        created_by: member.name,
        project_name: project?.name ?? '',
      }),
    })
    const json = await res.json()
    setSaving(false)
    if (!res.ok) return

    setTasks(prev => [...prev, json.task])
    // Designer creating a task auto-assigns themselves in task_assignees too
    await supabase.from('task_assignees').insert({ task_id: json.task.id, team_member_id: member.id })
    setAssigneesByTask(prev => ({ ...prev, [json.task.id]: [member.id] }))
    setNewTaskTitle('')
    setAddingInColumn(null)
  }

  // Designer can only add/remove THEMSELVES as an assignee
  async function addSelfAssignee(taskId: string) {
    if (!member) return
    const current = assigneesByTask[taskId] ?? []
    if (current.includes(member.id)) return
    await supabase.from('task_assignees').insert({ task_id: taskId, team_member_id: member.id })
    const next = [...current, member.id]
    setAssigneesByTask(prev => ({ ...prev, [taskId]: next }))
    const primary = next[0] ?? null
    await supabase.from('pm_tasks').update({ team_member_id: primary }).eq('id', taskId)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, team_member_id: primary } : t))
    setSelectedTask(prev => prev?.id === taskId ? { ...prev, team_member_id: primary } : prev)
    const task = tasks.find(t => t.id === taskId)
    await supabase.from('notifications').insert({
      type: 'task_assigned',
      message: `Вам призначено задачу «${task?.title ?? ''}» у проєкті «${project?.name ?? ''}»`,
      project_id: id,
      task_id: taskId,
      team_member_id: member.id,
      recipient_team_member_id: member.id,
    })
  }

  async function removeSelfAssignee(taskId: string) {
    if (!member) return
    await removeMemberFromTask(taskId, member.id)
  }

  // Members with can_create_projects may assign anyone (like the admin does)
  async function assignMemberToTask(taskId: string, memberId: string) {
    const current = assigneesByTask[taskId] ?? []
    if (current.includes(memberId)) return
    await supabase.from('task_assignees').insert({ task_id: taskId, team_member_id: memberId })
    // Assignment makes them part of the project so it shows in their dashboard
    await supabase.from('project_members').upsert(
      { project_id: id, team_member_id: memberId },
      { onConflict: 'project_id,team_member_id', ignoreDuplicates: true }
    )
    const next = [...current, memberId]
    setAssigneesByTask(prev => ({ ...prev, [taskId]: next }))
    const primary = next[0] ?? null
    await supabase.from('pm_tasks').update({ team_member_id: primary }).eq('id', taskId)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, team_member_id: primary } : t))
    setSelectedTask(prev => prev?.id === taskId ? { ...prev, team_member_id: primary } : prev)
    if (memberId !== member?.id) {
      const task = tasks.find(t => t.id === taskId)
      await supabase.from('notifications').insert({
        type: 'task_assigned',
        message: `Вам призначено задачу «${task?.title ?? ''}» у проєкті «${project?.name ?? ''}»`,
        project_id: id,
        task_id: taskId,
        team_member_id: memberId,
        recipient_team_member_id: memberId,
      })
    }
  }

  async function removeMemberFromTask(taskId: string, memberId: string) {
    await supabase.from('task_assignees').delete().eq('task_id', taskId).eq('team_member_id', memberId)
    const next = (assigneesByTask[taskId] ?? []).filter(mid => mid !== memberId)
    setAssigneesByTask(prev => ({ ...prev, [taskId]: next }))
    const primary = next[0] ?? null
    await supabase.from('pm_tasks').update({ team_member_id: primary }).eq('id', taskId)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, team_member_id: primary } : t))
    setSelectedTask(prev => prev?.id === taskId ? { ...prev, team_member_id: primary } : prev)
  }

  async function moveTask(taskId: string, toColumnId: string) {
    await supabase.from('pm_tasks').update({ column_id: toColumnId }).eq('id', taskId)
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, column_id: toColumnId } : t))
    setSelectedTask(prev => prev?.id === taskId ? { ...prev, column_id: toColumnId } : prev)
    // Work that reaches a client-review column is announced to the client by email
    if (isClientReviewColumn(columns.find(c => c.id === toColumnId)?.name)) {
      fetch('/api/team/task-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taskId }) }).catch(() => {})
    }
  }

  async function updateTask(taskId: string, patch: Partial<PMTask>) {
    // Hard estimate rule: remember WHO set/changed the estimate
    if ('estimate_hours' in patch && member) patch = { ...patch, estimate_by: member.name }
    let { error } = await supabase.from('pm_tasks').update(patch).eq('id', taskId)
    // Formatting is stored once the subtasks migration is in; until then the plain text is
    if (error && 'description_html' in patch && /description_html/.test(error.message)) {
      const { description_html: _html, ...plain } = patch
      void _html
      patch = plain
      ;({ error } = await supabase.from('pm_tasks').update(patch).eq('id', taskId))
      window.alert('Форматування опису збережеться після міграції supabase/subtasks_migration.sql — поки збережено як простий текст.')
    }
    if (error && error.message.includes('estimate_by')) {
      const { estimate_by: _skip, ...rest } = patch
      void _skip
      ;({ error } = await supabase.from('pm_tasks').update(rest).eq('id', taskId))
    }
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, ...patch } : t))
    setSelectedTask(prev => prev?.id === taskId ? { ...prev, ...patch } : prev)
  }

  async function updateTaskDates(taskId: string, patch: { start_date?: string | null; due_date?: string | null }) {
    await updateTask(taskId, patch)
  }

  async function updateProjectDates(patch: { start_date?: string | null; deadline?: string | null }) {
    setProject(prev => prev ? { ...prev, ...patch } : prev)
    const { error } = await supabase.from('projects').update(patch).eq('id', id)
    if (error) alert(`Дати проєкту не збережено: ${error.message}`)
  }

  async function handleLogout() {
    if (activeTimer) await stopTimer()
    await signOutHere()
    router.replace('/team/login')
  }

  if (loading) return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <p className="text-gray-400 text-sm">Завантаження...</p>
    </div>
  )

  // The last board column is where finished work lands
  const lastColumnId = columns.length > 0 ? columns[columns.length - 1].id : null
  const doneIds = new Set(tasks.filter(t => t.column_id === lastColumnId).map(t => t.id))

  return (
    <div className="h-screen bg-gray-50 flex flex-col overflow-hidden">
      {/* Header */}
      <header className="bg-[#00140c] text-white px-3 sm:px-6 py-3 flex items-center gap-2 sm:gap-3 flex-shrink-0 flex-wrap">
        <button
          onClick={() => router.push('/team/dashboard')}
          className="flex items-center gap-1.5 text-gray-400 hover:text-white transition-colors text-sm"
        >
          <ArrowLeft size={15} /> Назад
        </button>

        <div className="w-px h-5 bg-gray-700 mx-1" />

        <h1 className="text-sm font-semibold truncate">{project?.name}</h1>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 bg-gray-800 rounded-lg p-0.5 ml-2">
          <button
            onClick={() => setView('board')}
            className={`text-xs px-3 py-1 rounded-md font-medium transition-colors ${view === 'board' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
          >
            Борда
          </button>
          <button
            onClick={() => setView('gantt')}
            className={`text-xs px-3 py-1 rounded-md font-medium transition-colors ${view === 'gantt' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
          >
            Програма
          </button>
          <button
            onClick={() => setView('passport')}
            title="Паспорт проєкту: бриф, обсяг, матеріали, посилання, файли"
            className={`text-xs px-3 py-1 rounded-md font-medium transition-colors ${view === 'passport' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-200'}`}
          >
            Паспорт
          </button>
        </div>

        <div className="ml-auto flex items-center gap-3">
          {/* Running timer — always visible in the header */}
          {activeTimer && (
            <div className="flex items-center gap-2 bg-white/10 rounded-lg pl-2.5 pr-1.5 py-1">
              <Timer size={13} className="text-teal-400 flex-shrink-0" />
              <span className="text-[11px] text-gray-300 max-w-[120px] truncate hidden sm:inline">
                {tasks.find(t => t.id === activeTimer.taskId)?.title ?? 'Задача'}
              </span>
              <span className="font-mono text-xs text-teal-400">{formatElapsed(elapsed)}</span>
              <button
                onClick={stopTimer}
                className="text-red-400 hover:text-red-300 transition-colors p-1"
                title="Зупинити таймер"
              >
                <Square size={11} className="fill-red-400" />
              </button>
            </div>
          )}
          <button
            onClick={() => { setChatOpen(false); setNotepadOpen(v => !v) }}
            className={`flex items-center gap-1.5 transition-colors text-xs px-2.5 py-1 rounded-lg ${
              notepadOpen ? 'bg-amber-500 text-white' : 'text-gray-400 hover:text-white'
            }`}
            title="Нотатки проєкту"
          >
            <NotebookPen size={14} /> Нотатки
          </button>
          <button
            onClick={() => { setNotepadOpen(false); setChatOpen(v => !v) }}
            className={`relative flex items-center gap-1.5 transition-colors text-xs px-2.5 py-1 rounded-lg ${
              chatOpen ? 'bg-teal-500 text-white' : 'text-gray-400 hover:text-white'
            }`}
            title="Чат проєкту"
          >
            <MessageSquare size={14} /> Чат
            {!chatOpen && (chatUnread[id]?.team || chatUnread[id]?.client) && (
              <span className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#00140c] animate-pulse ${
                chatUnread[id]?.clientNew ? 'bg-amber-400' : 'bg-teal-400'
              }`} />
            )}
          </button>
          <button
            onClick={() => router.push('/team/reports')}
            className="flex items-center gap-1.5 text-gray-400 hover:text-white transition-colors text-xs"
            title="Звіт по годинах"
          >
            <BarChart2 size={14} /> Звіт
          </button>
          {member && <TeamNotificationBell memberId={member.id} />}
          <button
            onClick={handleLogout}
            className="text-gray-400 hover:text-white transition-colors p-1.5 rounded"
            title="Вийти"
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {/* Content */}
      <div className="flex-1 flex overflow-hidden">
        {view === 'board' ? (
          <div className="flex gap-4 p-5 overflow-x-auto flex-1 items-start">
            {/* Client-requested tasks waiting for an estimate; hidden when empty */}
            <EstimateColumn
              tasks={tasks}
              columns={columns}
              byName={member?.name ?? 'команда'}
              currency={project?.contract_currency}
              canApprove={false}
              onTaskChange={u => setTasks(prev => prev.map(t => t.id === u.id ? u : t))}
              onTaskRemoved={tid => setTasks(prev => prev.filter(t => t.id !== tid))}
            />
            {columns.map(col => {
              const colTasks = tasks.filter(t => t.column_id === col.id)
              return (
                <div
                  key={col.id}
                  className={`flex-shrink-0 w-[280px] flex flex-col rounded-xl transition-colors ${dragOverCol === col.id ? 'bg-teal-50/70 ring-2 ring-teal-300' : ''}`}
                  onDragOver={e => { e.preventDefault(); setDragOverCol(col.id) }}
                  onDragLeave={() => setDragOverCol(prev => prev === col.id ? null : prev)}
                  onDrop={e => {
                    e.preventDefault()
                    setDragOverCol(null)
                    const taskId = e.dataTransfer.getData('text/plain')
                    if (taskId) moveTask(taskId, col.id)
                  }}
                >
                  {/* Column header */}
                  <div className="flex items-center justify-between px-1 mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full" style={{ backgroundColor: col.color }} />
                      <span className="text-xs font-bold tracking-wide uppercase" style={{ color: col.color }}>
                        {col.name}
                      </span>
                      <span className="text-xs text-gray-400 font-medium">{colTasks.length}</span>
                    </div>
                    <button
                      onClick={() => { setAddingInColumn(col.id); setNewTaskTitle('') }}
                      className="text-gray-400 hover:text-gray-600 p-1 rounded"
                      title="Додати задачу"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  {/* Tasks */}
                  <div className="flex flex-col gap-2 overflow-y-auto max-h-[calc(100vh-200px)] min-h-[40px]">
                    {colTasks.map(task => {
                      const isThisTaskActive = activeTimer?.taskId === task.id
                      const otherTaskActive = activeTimer && activeTimer.taskId !== task.id
                      const isOverdue = task.due_date && new Date(task.due_date) < new Date()
                      const tracked = (timeByTask[task.id] ?? 0) + (isThisTaskActive ? elapsed : 0)
                      const taskAssignees = assigneesByTask[task.id] ?? []
                      const isMine = !!member && taskAssignees.includes(member.id)

                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={e => {
                            e.dataTransfer.setData('text/plain', task.id)
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onClick={() => setSelectedTask(task)}
                          className={`bg-white rounded-xl border p-3.5 hover:shadow-sm transition-all cursor-pointer active:cursor-grabbing select-none ${
                            isMine ? 'border-teal-300 ring-1 ring-teal-200' : 'border-gray-100 hover:border-gray-300'
                          }`}
                        >
                          {/* "Assigned to you" badge */}
                          {isMine && (
                            <div className="flex items-center gap-1.5 mb-2">
                              <div
                                className="w-4 h-4 rounded-full flex items-center justify-center text-white text-[9px] font-bold flex-shrink-0"
                                style={{ backgroundColor: member?.color ?? '#14b8a6' }}
                              >
                                {member?.name.charAt(0)}
                              </div>
                              <span className="text-[10px] font-semibold text-teal-600 uppercase tracking-wide">
                                Призначено вам
                              </span>
                            </div>
                          )}

                          <p className="text-sm text-gray-800 leading-snug mb-3">{task.title}</p>

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                              {/* Assignee avatars */}
                              <AssigneeStack
                                memberIds={taskAssignees}
                                allMembers={allMembers}
                                currentMemberId={member?.id}
                                admin={task.admin_assignee}
                              />

                              {/* Due date */}
                              {task.due_date && (
                                <span className={`flex items-center gap-1 text-[11px] ${isOverdue ? 'text-red-500' : 'text-gray-400'}`}>
                                  <Calendar size={11} />
                                  {task.start_date ? `${new Date(task.start_date).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })} → ` : ''}
                                  {new Date(task.due_date).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })}
                                </span>
                              )}

                              {/* Priority */}
                              {task.priority && (
                                <Flag size={11} style={{ color: PRIORITY_COLOR[task.priority] ?? '#9CA3AF' }} />
                              )}

                              <TaskEstimateChip task={task} currency={project?.contract_currency} />
                              <SubtaskChip taskId={task.id} />

                              {/* Tracked time */}
                              {tracked > 0 && (
                                <span className="flex items-center gap-0.5 text-[10px] text-gray-400">
                                  <Clock size={10} />
                                  {formatHours(tracked)}
                                </span>
                              )}
                            </div>

                            {/* Timer button */}
                            {isThisTaskActive ? (
                              <button
                                onClick={e => { e.stopPropagation(); stopTimer() }}
                                className="flex items-center gap-1 text-[11px] font-mono text-red-500 hover:text-red-600 transition-colors"
                                title="Зупинити таймер"
                              >
                                <Square size={11} className="fill-red-500" />
                                {formatElapsed(elapsed)}
                              </button>
                            ) : otherTaskActive ? (
                              <button
                                onClick={e => e.stopPropagation()}
                                className="p-1 text-gray-200 cursor-not-allowed"
                                disabled
                                title="Інший таймер активний"
                              >
                                <Play size={12} />
                              </button>
                            ) : (
                              <button
                                onClick={e => { e.stopPropagation(); startTimer(task.id) }}
                                className="p-1 text-gray-300 hover:text-teal-500 transition-colors"
                                title="Почати таймер"
                              >
                                <Play size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}

                    {/* Inline add task form */}
                    {addingInColumn === col.id ? (
                      <div className="bg-white rounded-xl border-2 border-gray-200 p-3 shadow-sm">
                        <input
                          autoFocus
                          value={newTaskTitle}
                          onChange={e => setNewTaskTitle(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') createTask(col.id)
                            if (e.key === 'Escape') { setAddingInColumn(null); setNewTaskTitle('') }
                          }}
                          placeholder="Назва задачі..."
                          className="w-full text-sm focus:outline-none mb-2"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => createTask(col.id)}
                            disabled={!newTaskTitle.trim() || saving}
                            className="text-xs bg-teal-500 hover:bg-teal-600 disabled:opacity-40 text-white px-3 py-1 rounded-lg transition-colors"
                          >
                            {saving ? 'Збереження...' : 'Зберегти'}
                          </button>
                          <button
                            onClick={() => { setAddingInColumn(null); setNewTaskTitle('') }}
                            className="text-xs text-gray-400 hover:text-gray-600"
                          >
                            Скасувати
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => { setAddingInColumn(col.id); setNewTaskTitle('') }}
                        className="w-full flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700 py-2 px-2 rounded-lg hover:bg-gray-50 transition-colors"
                      >
                        <Plus size={14} style={{ color: col.color }} />
                        <span>Додати задачу</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {columns.length === 0 && (
              <div className="flex-1 flex flex-col items-center justify-center py-20 text-gray-400 gap-3">
                <p className="text-sm">Немає колонок у цьому проєкті</p>
                {member?.can_create_projects && (
                  <button
                    onClick={seedDefaultColumns}
                    disabled={seedingColumns}
                    className="bg-teal-500 hover:bg-teal-600 disabled:opacity-40 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors"
                  >
                    {seedingColumns ? 'Створюємо...' : 'Створити стандартні колонки'}
                  </button>
                )}
                {seedError && <p className="text-xs text-red-500">{seedError}</p>}
              </div>
            )}
          </div>
        ) : view === 'passport' ? (
          <div className="flex-1 overflow-y-auto">
            <ProjectPassport key={id} projectId={id} mode="team" />
          </div>
        ) : (
          <div className="flex-1 overflow-hidden">
            <ProjectProgram
              projectId={id}
              startDate={project?.start_date ?? null}
              deadline={project?.deadline ?? null}
              tasks={tasks}
              doneIds={doneIds}
              onProjectDates={updateProjectDates}
              onTaskDates={updateTaskDates}
              onOpenTask={taskId => setSelectedTask(tasks.find(t => t.id === taskId) ?? null)}
            />
          </div>
        )}

        {/* Task detail side panel */}
        {selectedTask && (
          <TaskPanel
            task={selectedTask}
            currency={project?.contract_currency}
            columns={columns}
            member={member}
            allMembers={allMembers}
            assigneeIds={assigneesByTask[selectedTask.id] ?? []}
            onAddSelf={() => addSelfAssignee(selectedTask.id)}
            onRemoveSelf={() => removeSelfAssignee(selectedTask.id)}
            canAssignOthers={!!member?.can_create_projects}
            onAssignMember={mid => assignMemberToTask(selectedTask.id, mid)}
            onRemoveMember={mid => removeMemberFromTask(selectedTask.id, mid)}
            trackedSeconds={(timeByTask[selectedTask.id] ?? 0) + (activeTimer?.taskId === selectedTask.id ? elapsed : 0)}
            isTimerActive={activeTimer?.taskId === selectedTask.id}
            otherTimerActive={!!activeTimer && activeTimer.taskId !== selectedTask.id}
            elapsed={elapsed}
            onStartTimer={() => startTimer(selectedTask.id)}
            onStopTimer={stopTimer}
            onTimeChanged={() => { refreshTaskTime(selectedTask.id); setTimeNonce(n => n + 1) }}
            subtaskTimer={{
              activeSubtaskId: activeTimer?.taskId === selectedTask.id ? activeTimer.subtaskId ?? null : null,
              elapsed,
              start: subId => startTimer(selectedTask.id, subId),
              stop: stopTimer,
            }}
            timeNonce={timeNonce}
            onClose={() => setSelectedTask(null)}
            onUpdate={patch => updateTask(selectedTask.id, patch)}
            onMove={colId => moveTask(selectedTask.id, colId)}
            onMoveProject={pid => moveTaskToProject(selectedTask.id, pid)}
          />
        )}
      </div>

      {/* Project chat drawer */}
      {chatOpen && member && (
        <ProjectChat
          projectId={id}
          projectName={project?.name}
          sender={{ type: 'team', name: member.name, teamMemberId: member.id }}
          onClose={() => setChatOpen(false)}
        />
      )}

      {/* Project notepad drawer */}
      {notepadOpen && member && (
        <ProjectNotepad
          projectId={id}
          viewer={{ type: 'team', name: member.name, id: member.id }}
          onClose={() => setNotepadOpen(false)}
        />
      )}


    </div>
  )
}

// ── Overlapping stack of assignee avatars (highlights current member) ────────────

function AssigneeStack({ memberIds, allMembers, currentMemberId, admin, max = 3 }: {
  memberIds: string[]
  allMembers: Pick<TeamMember, 'id' | 'name' | 'color'>[]
  currentMemberId?: string
  admin?: string | null
  max?: number
}) {
  const assigned = memberIds
    .map(mid => allMembers.find(m => m.id === mid))
    .filter((m): m is Pick<TeamMember, 'id' | 'name' | 'color'> => !!m)
  // The admin took this task themselves
  if (admin) assigned.unshift({ id: 'admin', name: admin, color: '#09090b' })
  if (assigned.length === 0) {
    return (
      <div className="w-5 h-5 rounded-full bg-gray-200 flex items-center justify-center" title="Не призначено">
        <User size={10} className="text-gray-400" />
      </div>
    )
  }
  const shown = assigned.slice(0, max)
  const extra = assigned.length - shown.length
  return (
    <div className="flex items-center">
      {shown.map(m => (
        <div
          key={m.id}
          title={m.id === currentMemberId ? `${m.name} (ви)` : m.name}
          className={`w-5 h-5 rounded-full ring-2 -ml-1.5 first:ml-0 flex items-center justify-center text-white text-[10px] font-semibold flex-shrink-0 ${
            m.id === currentMemberId ? 'ring-teal-400' : 'ring-white'
          }`}
          style={{ backgroundColor: m.color }}
        >
          {m.name.charAt(0)}
        </div>
      ))}
      {extra > 0 && (
        <div className="w-5 h-5 rounded-full ring-2 ring-white -ml-1.5 bg-gray-400 flex items-center justify-center text-white text-[9px] font-semibold flex-shrink-0">
          +{extra}
        </div>
      )}
    </div>
  )
}

// ── Task detail side panel ──────────────────────────────────────────────────────

function TaskPanel({
  task, columns, member, allMembers, assigneeIds, onAddSelf, onRemoveSelf,
  canAssignOthers, onAssignMember, onRemoveMember,
  trackedSeconds, isTimerActive, otherTimerActive, elapsed,
  onStartTimer, onStopTimer, onTimeChanged, onClose, onUpdate, onMove, onMoveProject, currency, subtaskTimer, timeNonce,
}: {
  subtaskTimer: SubtaskTimer
  timeNonce: number
  currency?: string | null
  task: PMTask
  columns: PMColumn[]
  member: TeamMember | null
  allMembers: Pick<TeamMember, 'id' | 'name' | 'color'>[]
  assigneeIds: string[]
  onAddSelf: () => void
  onRemoveSelf: () => void
  canAssignOthers: boolean
  onAssignMember: (memberId: string) => void
  onRemoveMember: (memberId: string) => void
  trackedSeconds: number
  isTimerActive: boolean
  otherTimerActive: boolean
  elapsed: number
  onStartTimer: () => void
  onStopTimer: () => void
  onTimeChanged: () => void
  onClose: () => void
  onUpdate: (patch: Partial<PMTask>) => void
  onMove: (colId: string) => void
  onMoveProject: (projectId: string) => void
}) {
  const { width: panelWidth, startResize } = usePanelWidth('taskPanelWidth', 400, 340)
  const isMine = !!member && assigneeIds.includes(member.id)
  const assignedMembers = assigneeIds
    .map(mid => allMembers.find(m => m.id === mid))
    .filter((m): m is Pick<TeamMember, 'id' | 'name' | 'color'> => !!m)
  const [title, setTitle] = useState(task.title)

  useEffect(() => {
    setTitle(task.title)
  }, [task.id])

  function saveTitle() {
    const t = title.trim()
    if (t && t !== task.title) onUpdate({ title: t })
  }

  const currentCol = columns.find(c => c.id === task.column_id)
  const estimateSec = task.estimate_hours != null ? task.estimate_hours * 3600 : null
  const overEstimate = estimateSec !== null && trackedSeconds > estimateSec

  return (
    <div
      className="fixed inset-0 z-40 md:relative md:inset-auto md:z-auto w-full md:w-[var(--pw)] md:min-w-[var(--pw)] border-l border-gray-200 bg-white flex flex-col h-full overflow-hidden shadow-xl"
      style={{ '--pw': `${panelWidth}px` } as React.CSSProperties}
    >
      <ChatResizeHandle onMouseDown={startResize} className="hidden md:block" />
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 flex-shrink-0">
        {currentCol && (
          <span
            style={{ backgroundColor: currentCol.color + '22', color: currentCol.color }}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold tracking-wide"
          >
            <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: currentCol.color }} />
            {currentCol.name}
          </span>
        )}
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1.5 rounded transition-colors">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Title */}
        <div className="px-5 pt-4 pb-2">
          <textarea
            value={title}
            onChange={e => setTitle(e.target.value)}
            onBlur={saveTitle}
            rows={2}
            className="w-full text-lg font-semibold text-gray-900 resize-none focus:outline-none leading-snug placeholder-gray-300"
            placeholder="Назва задачі"
          />
        </div>

        {/* Estimate — the same block everyone on the task sees */}
        <div className="px-5 pb-3">
          <TaskEstimateBlock key={task.id} task={task} currency={currency} onUpdate={onUpdate} />
        </div>

        {/* Timer block */}
        <div className="mx-5 mb-4 p-4 bg-gray-50 rounded-xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Затрекано</p>
              <p className={`text-xl font-bold font-mono ${overEstimate ? 'text-red-500' : 'text-gray-900'}`}>
                {formatHours(trackedSeconds)}
              </p>
              {estimateSec !== null && (
                <p className="text-[11px] text-gray-400 mt-0.5">
                  з {formatHours(estimateSec)} за естімейтом
                </p>
              )}
            </div>
            {isTimerActive ? (
              <button
                onClick={onStopTimer}
                className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors"
              >
                <Square size={13} className="fill-white" />
                {formatElapsed(elapsed)}
              </button>
            ) : (
              <button
                onClick={onStartTimer}
                disabled={otherTimerActive}
                className="flex items-center gap-2 bg-teal-500 hover:bg-teal-600 disabled:opacity-40 disabled:cursor-not-allowed text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors"
                title={otherTimerActive ? 'Спочатку зупиніть інший таймер' : 'Почати трекати час'}
              >
                <Play size={13} className="fill-white" />
                Старт
              </button>
            )}
          </div>
          {/* Progress bar vs estimate */}
          {estimateSec !== null && estimateSec > 0 && (
            <div className="mt-3 h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${overEstimate ? 'bg-red-400' : 'bg-teal-400'}`}
                style={{ width: `${Math.min(100, (trackedSeconds / estimateSec) * 100)}%` }}
              />
            </div>
          )}

          {/* My time entries: edit / delete / add manually */}
          {member && (
            <TimeEntriesEditor taskId={task.id} memberId={member.id} onChanged={onTimeChanged} />
          )}
        </div>

        {/* Fields */}
        <div className="px-5 pb-4 flex flex-col gap-0.5">
          {/* Assignees */}
          <div className="flex items-start gap-3 py-2 px-2 -mx-2">
            <span className="text-sm text-gray-400 w-28 flex-shrink-0 pt-1">Виконавці</span>
            <div className="flex-1 flex flex-col gap-1.5">
              {task.admin_assignee && (
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0 bg-[#09090b] on-dark">
                    {task.admin_assignee.charAt(0)}
                  </div>
                  <span className="text-sm text-gray-600">{task.admin_assignee} <span className="text-gray-400">· адмін</span></span>
                </div>
              )}
              {assignedMembers.length > 0 ? (
                assignedMembers.map(m => (
                  <div key={m.id} className="flex items-center gap-2 group/assignee">
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0"
                      style={{ backgroundColor: m.color }}
                    >
                      {m.name.charAt(0)}
                    </div>
                    <span className={`text-sm ${m.id === member?.id ? 'font-medium text-teal-600' : 'text-gray-600'}`}>
                      {m.name}{m.id === member?.id ? ' (ви)' : ''}
                    </span>
                    {canAssignOthers && (
                      <button
                        onClick={() => onRemoveMember(m.id)}
                        className="opacity-0 group-hover/assignee:opacity-100 text-gray-300 hover:text-red-400 transition-all"
                        title="Зняти виконавця"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))
              ) : !task.admin_assignee ? (
                <span className="text-sm text-gray-400 pt-1">Не призначено</span>
              ) : null}
              <button
                onClick={isMine ? onRemoveSelf : onAddSelf}
                className={`mt-1 self-start text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  isMine
                    ? 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    : 'bg-teal-500 text-white hover:bg-teal-600'
                }`}
              >
                {isMine ? 'Зняти з себе' : 'Взяти задачу'}
              </button>
              {canAssignOthers && allMembers.some(m => !assigneeIds.includes(m.id)) && (
                <select
                  value=""
                  onChange={e => { if (e.target.value) onAssignMember(e.target.value) }}
                  className="mt-1 self-start text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-teal-400"
                >
                  <option value="">+ Призначити виконавця...</option>
                  {allMembers.filter(m => !assigneeIds.includes(m.id)).map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Status */}
          <div className="flex items-center gap-3 py-2 hover:bg-gray-50 rounded-lg px-2 -mx-2">
            <span className="text-sm text-gray-400 w-28 flex-shrink-0">Статус</span>
            <select
              value={task.column_id ?? ''}
              onChange={e => onMove(e.target.value)}
              className="flex-1 text-sm font-medium focus:outline-none bg-transparent cursor-pointer"
              style={{ color: currentCol?.color ?? '#374151' }}
            >
              {columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>

          {/* Priority */}
          <div className="flex items-center gap-3 py-2 hover:bg-gray-50 rounded-lg px-2 -mx-2">
            <span className="text-sm text-gray-400 w-28 flex-shrink-0">Пріоритет</span>
            <select
              value={task.priority ?? 'medium'}
              onChange={e => onUpdate({ priority: e.target.value as PMTask['priority'] })}
              className="text-sm text-gray-600 focus:outline-none bg-transparent cursor-pointer"
            >
              <option value="low">Низький</option>
              <option value="medium">Середній</option>
              <option value="high">Високий</option>
            </select>
          </div>

          {/* Start date */}
          <div className="flex items-center gap-3 py-2 hover:bg-gray-50 rounded-lg px-2 -mx-2">
            <span className="text-sm text-gray-400 w-28 flex-shrink-0">Початок</span>
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <Calendar size={13} />
              <input
                type="date"
                value={task.start_date ? task.start_date.split('T')[0] : ''}
                onChange={e => onUpdate({ start_date: e.target.value || null })}
                className="text-sm text-gray-600 focus:outline-none bg-transparent cursor-pointer"
              />
            </div>
          </div>

          {/* Due date */}
          <div className="flex items-center gap-3 py-2 hover:bg-gray-50 rounded-lg px-2 -mx-2">
            <span className="text-sm text-gray-400 w-28 flex-shrink-0">Дедлайн</span>
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <Calendar size={13} />
              <input
                type="date"
                value={task.due_date ? task.due_date.split('T')[0] : ''}
                onChange={e => onUpdate({ due_date: e.target.value || null })}
                className="text-sm text-gray-600 focus:outline-none bg-transparent cursor-pointer"
              />
            </div>
          </div>

          {/* Rarely needed: move the task to another project */}
          {task.finance_project_id && (
            <MoveTaskProject currentProjectId={task.finance_project_id} onMove={onMoveProject} />
          )}
        </div>

        {/* Description with formatting: lists, checklists, highlights */}
        <div className="px-5 pb-6">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Опис</p>
          <RichDescription
            key={task.id}
            html={task.description_html}
            text={task.description}
            placeholder="Опис задачі: текст, списки, чекліст…"
            onSave={v => onUpdate({ description: v.text, description_html: v.html })}
          />
        </div>

        {/* Subtasks, each with its own timer */}
        <div className="px-5 pb-6">
          <TaskSubtasks key={task.id} taskId={task.id} mode="team" timer={subtaskTimer} reloadKey={timeNonce} />
        </div>

        {/* Files: any type, many at once */}
        <div className="px-5 pb-6">
          <TaskFiles key={task.id} taskId={task.id} projectId={task.finance_project_id} uploadedBy={member?.name ?? 'команда'} />
        </div>
      </div>
    </div>
  )
}

// ── My time entries editor: fix a runaway timer, delete, or add time by hand ────

interface TimeEntryRow {
  id: string
  started_at: string
  duration_seconds: number | null
}

function TimeEntriesEditor({ taskId, memberId, onChanged }: {
  taskId: string
  memberId: string
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [entries, setEntries] = useState<TimeEntryRow[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editH, setEditH] = useState('')
  const [editM, setEditM] = useState('')
  const [addH, setAddH] = useState('')
  const [addM, setAddM] = useState('')
  const [busy, setBusy] = useState(false)

  async function loadEntries() {
    const { data } = await supabase
      .from('time_entries')
      .select('id, started_at, duration_seconds')
      .eq('task_id', taskId)
      .eq('team_member_id', memberId)
      .not('ended_at', 'is', null)
      .order('started_at', { ascending: false })
    setEntries((data ?? []) as TimeEntryRow[])
  }

  useEffect(() => {
    if (open) loadEntries()
    setEditingId(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId])

  function startEdit(e: TimeEntryRow) {
    const secs = e.duration_seconds ?? 0
    setEditingId(e.id)
    setEditH(String(Math.floor(secs / 3600)))
    setEditM(String(Math.floor((secs % 3600) / 60)))
  }

  async function saveEdit(entryId: string) {
    const secs = (parseInt(editH) || 0) * 3600 + (parseInt(editM) || 0) * 60
    setBusy(true)
    await supabase.from('time_entries').update({ duration_seconds: secs }).eq('id', entryId)
    setEditingId(null)
    setBusy(false)
    await loadEntries()
    onChanged()
  }

  async function deleteEntry(entryId: string) {
    setBusy(true)
    await supabase.from('time_entries').delete().eq('id', entryId)
    setBusy(false)
    await loadEntries()
    onChanged()
  }

  async function addManual() {
    const secs = (parseInt(addH) || 0) * 3600 + (parseInt(addM) || 0) * 60
    if (secs <= 0) return
    setBusy(true)
    const now = new Date().toISOString()
    await supabase.from('time_entries').insert({
      task_id: taskId,
      team_member_id: memberId,
      started_at: now,
      ended_at: now,
      duration_seconds: secs,
    })
    setAddH(''); setAddM('')
    setBusy(false)
    await loadEntries()
    onChanged()
  }

  const numInput =
    'w-12 text-xs border border-gray-200 rounded-md px-1.5 py-1 text-right focus:outline-none focus:ring-2 focus:ring-teal-400 bg-white'

  return (
    <div className="mt-3 border-t border-gray-200 pt-2.5">
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800 transition-colors"
      >
        <Pencil size={11} />
        {open ? 'Сховати мій час' : 'Редагувати мій час'}
      </button>

      {open && (
        <div className="mt-2.5 flex flex-col gap-1.5">
          {entries.length === 0 && (
            <p className="text-[11px] text-gray-400">У вас ще немає записів часу на цій задачі</p>
          )}
          {entries.map(e => (
            <div key={e.id} className="flex items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-gray-100">
              <span className="text-[11px] text-gray-400 flex-shrink-0">
                {new Date(e.started_at).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
              {editingId === e.id ? (
                <span className="flex items-center gap-1">
                  <input value={editH} onChange={ev => setEditH(ev.target.value)} type="number" min={0} className={numInput} />
                  <span className="text-[10px] text-gray-400">г</span>
                  <input value={editM} onChange={ev => setEditM(ev.target.value)} type="number" min={0} max={59} className={numInput} />
                  <span className="text-[10px] text-gray-400">хв</span>
                  <button onClick={() => saveEdit(e.id)} disabled={busy} className="text-teal-600 hover:text-teal-800 p-1">
                    <Check size={13} />
                  </button>
                  <button onClick={() => setEditingId(null)} className="text-gray-300 hover:text-gray-500 p-1">
                    <X size={12} />
                  </button>
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <span className="text-xs font-medium text-gray-700">{formatHours(e.duration_seconds ?? 0)}</span>
                  <button onClick={() => startEdit(e)} title="Змінити тривалість" className="text-gray-300 hover:text-teal-600 p-1">
                    <Pencil size={11} />
                  </button>
                  <button onClick={() => deleteEntry(e.id)} disabled={busy} title="Видалити запис" className="text-gray-300 hover:text-red-400 p-1">
                    <Trash2 size={11} />
                  </button>
                </span>
              )}
            </div>
          ))}

          {/* Manual add */}
          <div className="flex items-center gap-1.5 mt-1">
            <input value={addH} onChange={e => setAddH(e.target.value)} type="number" min={0} placeholder="0" className={numInput} />
            <span className="text-[10px] text-gray-400">г</span>
            <input value={addM} onChange={e => setAddM(e.target.value)} type="number" min={0} max={59} placeholder="00" className={numInput} />
            <span className="text-[10px] text-gray-400">хв</span>
            <button
              onClick={addManual}
              disabled={busy || ((parseInt(addH) || 0) === 0 && (parseInt(addM) || 0) === 0)}
              className="text-xs bg-gray-900 hover:bg-gray-700 disabled:opacity-40 text-white rounded-lg px-2.5 py-1 ml-1 transition-colors"
            >
              + Додати час
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
