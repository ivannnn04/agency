import { supabase } from '@/lib/supabase'

const PAGE = 1000   // Supabase never returns more rows than this at once

// Finished time entries of a period, all of them, in time order
export async function finishedEntries<T>(columns: string, from: string, to: string, memberId?: string): Promise<T[]> {
  const out: T[] = []
  for (let page = 0; ; page++) {
    let q = supabase.from('time_entries').select(columns)
      .not('ended_at', 'is', null).gte('started_at', from).lt('started_at', to)
    if (memberId) q = q.eq('team_member_id', memberId)
    const { data, error } = await q.order('started_at').order('id').range(page * PAGE, (page + 1) * PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < PAGE) return out
  }
}
