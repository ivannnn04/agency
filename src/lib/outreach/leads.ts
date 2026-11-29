import supabaseAdmin from '@/lib/supabaseAdmin'

export const SOURCE_LABEL: Record<string, string> = { dribbble: 'Dribbble', behance: 'Behance' }

// A replied proposal becomes a CRM lead on the /leads kanban (status "new").
// Idempotent: a proposal that already has a lead keeps it.
export async function ensureLead(proposal: {
  id: string
  source: string
  job_title: string
  job_url: string | null
  client_name: string | null
  budget: string | null
  lead_id: string | null
}, clientReply?: string): Promise<string | null> {
  if (proposal.lead_id) return proposal.lead_id
  const notesParts = [
    clientReply && `Відповідь клієнта:\n${clientReply}`,
    proposal.job_url,
    proposal.budget && `Бюджет: ${proposal.budget}`,
  ]
  const { data: lead, error } = await supabaseAdmin
    .from('crm_leads')
    .insert({
      name: proposal.client_name || proposal.job_title,
      channel: SOURCE_LABEL[proposal.source] ?? proposal.source,
      status: 'new',
      notes: notesParts.filter(Boolean).join('\n\n'),
    })
    .select('id')
    .single()
  if (error || !lead) return null
  await supabaseAdmin.from('outreach_proposals').update({ lead_id: lead.id }).eq('id', proposal.id)
  return lead.id
}
