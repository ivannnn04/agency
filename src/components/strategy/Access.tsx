'use client'

import { useCallback, useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { sFetch } from '@/lib/strategy/client'
import { useStrategy } from './store'
import { Avatar } from './ui'

interface M { id: string; name: string; role: string; color: string; avatar_url: string | null; allowed: boolean }

export default function Access() {
  const { reload } = useStrategy()
  const [list, setList] = useState<M[]>([])
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    try { setList((await sFetch<{ members: M[] }>('members')).members) } catch (e) { setErr((e as Error).message) }
  }, [])
  useEffect(() => { load() }, [load])

  return (
    <div className="max-w-xl space-y-4">
      <div className="flex items-start gap-3 rounded-2xl bg-gray-50 p-4">
        <ShieldCheck size={20} className="text-gray-700 mt-0.5 flex-shrink-0" />
        <div className="text-sm text-gray-600">
          «Стратегію» бачиш ти і ті, кому тут поставиш галочку. Вони заходять через свій кабінет команди (<b>/team</b>) — там зʼявиться кнопка «Стратегія». Решта команди розділ не бачить і дані з нього отримати не може.
        </div>
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100">
        {list.map(m => (
          <label key={m.id} className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50">
            <Avatar person={{ key: m.id, name: m.name, color: m.color, avatar_url: m.avatar_url }} size={32} />
            <div className="flex-1">
              <div className="text-sm font-medium text-gray-900">{m.name}</div>
              <div className="text-xs text-gray-400">{m.role}</div>
            </div>
            <input
              type="checkbox" checked={m.allowed} className="w-5 h-5 accent-gray-900"
              onChange={async e => {
                const allowed = e.target.checked
                setList(l => l.map(x => x.id === m.id ? { ...x, allowed } : x))
                try { await sFetch('members', { body: { team_member_id: m.id, allowed } }); reload(['me']) } catch (x) { setErr((x as Error).message); load() }
              }}
            />
          </label>
        ))}
        {!list.length && !err && <div className="px-4 py-6 text-sm text-gray-400">У команді ще нікого немає</div>}
      </div>
    </div>
  )
}
