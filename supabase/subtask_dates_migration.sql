-- Subtasks on the project's Gantt chart: their own start and end dates
alter table pm_subtasks add column if not exists start_date date;
alter table pm_subtasks add column if not exists due_date date;
notify pgrst, 'reload schema';
