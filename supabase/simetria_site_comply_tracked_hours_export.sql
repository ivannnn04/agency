-- Every hour tracked in the CRM on "Simetria - Site compliance app"
-- (team timers + Ivan's own time), except the 19 Jul – 22 Nov hours card.
-- Run, then Results → Export → CSV, and send the file.
with p as (
  select id from projects
  where name ilike '%simetria%' and name ilike '%site%compl%'
  order by created_at limit 1
), e as (
  select te.task_id, te.subtask_id, te.started_at, te.ended_at, te.duration_seconds,
         coalesce(m.name, 'Team') as who, 'team' as source
  from time_entries te
  left join team_members m on m.id = te.team_member_id
  union all
  select a.task_id, a.subtask_id, a.started_at, a.ended_at, a.duration_seconds,
         'Ivan' as who, 'admin' as source
  from admin_time_entries a
)
select
  to_char(e.started_at at time zone 'Europe/Kyiv', 'YYYY-MM-DD') as day,
  to_char(e.started_at at time zone 'Europe/Kyiv', 'HH24:MI')    as start,
  to_char(e.ended_at   at time zone 'Europe/Kyiv', 'HH24:MI')    as finish,
  round(coalesce(e.duration_seconds, extract(epoch from (e.ended_at - e.started_at)))::numeric / 3600, 2) as hours,
  e.who,
  e.source,
  t.admin_time_billable as ivan_time_billable,
  c.name  as board_column,
  t.title as task,
  s.title as subtask,
  left(coalesce(t.description, ''), 400) as task_description
from e
join pm_tasks t on t.id = e.task_id
left join pm_subtasks s on s.id = e.subtask_id
left join pm_columns c on c.id = t.column_id
where t.finance_project_id = (select id from p)
  and t.title not like 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026%'
  and e.ended_at is not null
order by e.started_at;
