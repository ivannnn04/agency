-- Simetria Site Comply: one card in "Internal review" with 56 subtasks
-- (one per work session, 19 Jul – 22 Nov 2026) and 136.5 h of Ivan's time
-- on them, marked "invoice my time". Run once; a second run does nothing.

-- Subtask dates (safe if already added)
alter table pm_subtasks add column if not exists start_date date;
alter table pm_subtasks add column if not exists due_date date;

do $$
declare
  v_project uuid;
  v_column uuid;
  v_task uuid;
  v_sub uuid;
  r record;
begin
  select id into v_project from projects
   where name ilike '%simetria%' and name ilike '%site%compl%'
   order by created_at limit 1;
  if v_project is null then raise exception 'Project "Simetria - Site compliance app" not found'; end if;

  select id into v_column from pm_columns
   where project_id = v_project and name ilike '%internal%review%'
   order by position limit 1;
  if v_column is null then raise exception 'Column "Internal review" not found on this board'; end if;

  if exists (select 1 from pm_tasks where finance_project_id = v_project and title = 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (136.5 h)') then
    raise notice 'The card already exists — nothing done';
    return;
  end if;

  insert into pm_tasks (finance_project_id, column_id, title, description, description_html, status, priority,
                        start_date, due_date, admin_assignee, admin_time_billable)
  values (v_project, v_column, 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (136.5 h)', 'Hours for the Simetria Site mobile app (iOS and Android), the integration with the Site Comply platform on Replit and the client portal, 19 July – 22 November 2026: 136.5 hours over 29 working days.

Each subtask is one work session from the log, with its date and the hours tracked on it.

Hours by area:
• Requirements, meetings, product decisions — 9 h
• UI design — 11 h
• Mobile app development (Flutter, iOS and Android) — 51 h
• Backend specification and Replit integration — 18.5 h
• AI and integrations — 7.5 h
• Client web portal (prototype) — 5 h
• Releases and store listings — 11.5 h
• Testing and fixes — 12.5 h
• PDF documents with screenshots — 3.5 h
• Student Roost 2026 tender presentation — 7 h

Not included: the AI chat assistant for the Simetria website, Fire Door Manager (separate projects), work from 23 November onwards, and third-party subscriptions and fees (Replit, Apple Developer, Google Play, OpenAI, Firebase).', '<p>Hours for the <strong>Simetria Site</strong> mobile app (iOS and Android), the integration with the Site Comply platform on Replit and the client portal, <strong>19 July – 22 November 2026: 136.5 hours</strong> over 29 working days.</p><p>Each subtask is one work session from the log, with its date and the hours tracked on it.</p><h2>Hours by area</h2><ul><li><p>Requirements, meetings, product decisions — <strong>9 h</strong></p></li><li><p>UI design — <strong>11 h</strong></p></li><li><p>Mobile app development (Flutter, iOS and Android) — <strong>51 h</strong></p></li><li><p>Backend specification and Replit integration — <strong>18.5 h</strong></p></li><li><p>AI and integrations — <strong>7.5 h</strong></p></li><li><p>Client web portal (prototype) — <strong>5 h</strong></p></li><li><p>Releases and store listings — <strong>11.5 h</strong></p></li><li><p>Testing and fixes — <strong>12.5 h</strong></p></li><li><p>PDF documents with screenshots — <strong>3.5 h</strong></p></li><li><p>Student Roost 2026 tender presentation — <strong>7 h</strong></p></li></ul><h2>Work log</h2><ul><li><p><strong>Jul 19, 07:15</strong> · 2.5 h · <strong>Kickoff: environment and audit</strong> — Received the app code archive. Installed Flutter, Xcode and dependencies. Listed what was missing for the App Store release.</p></li><li><p><strong>Jul 19, 09:45</strong> · 2.5 h · <strong>Simulator run and new code versions</strong> — Ran the app in the iPhone simulator with two updated code versions from the developer. Investigated the &quot;submitted report is not saved to history&quot; bug.</p></li><li><p><strong>Jul 22, 15:30</strong> · 1.5 h · <strong>First Google Play build</strong> — Uploaded the build to Google Play Console, filled in the required forms and checks.</p></li><li><p><strong>Jul 23, 09:00</strong> · 2 h · <strong>Android internal testing</strong> — Set up internal testing, added testers, shared the download link.</p></li><li><p><strong>Jul 23, 19:00</strong> · 0.5 h · <strong>Install on the team&#x27;s phones</strong> — Installed the app on the team&#x27;s phones, named the release.</p></li><li><p><strong>Oct 7, 16:00</strong> · 2 h · <strong>Back on the project: sync with the admin panel</strong> — What to pull from Super Admin in Replit into the workers&#x27; app. Decided to build everything locally without Vercel; first local run.</p></li><li><p><strong>Oct 7, 18:00</strong> · 2.5 h · <strong>Site manager dashboard and tab bar</strong> — Site manager dashboard instead of the project list. Home / Projects / Account tab bar with a blue &quot;+&quot; button for updates.</p></li><li><p><strong>Oct 7, 20:45</strong> · 3 h · <strong>Sign-up with roles and onboarding</strong> — Sign-up for everyone, role assigned by Super Admin. Worker details: name, address, date of birth, ID, right to work. Intro onboarding. Connector that sends sign-ups to Super Admin for approval. Prompt file for Replit.</p></li><li><p><strong>Oct 8, 00:00</strong> · 1 h · <strong>Hosting and Apple Developer</strong> — Backend hosting on Replit, access to the client&#x27;s Apple Developer workspace, team setup.</p></li><li><p><strong>Oct 8, 10:00</strong> · 4 h · <strong>Procurement: design and catalogue</strong> — Procurement section: a worker orders through head office from Screwfix, Toolstation, Wickes, Selco and TLC. One-off product catalogue collection, page design.</p></li><li><p><strong>Oct 8, 15:00</strong> · 3 h · <strong>Procurement: cart and orders</strong> — Cart, order checkout to head office, order statuses. Review and fixes in the simulator.</p></li><li><p><strong>Oct 9, 19:00</strong> · 4.5 h · <strong>New UI style, inductions and toolbox talks</strong> — New visual style. Inductions: received from head office, read, signed with a finger, &quot;signed&quot; status. The same for toolbox talks. Fixed the finger signature.</p></li><li><p><strong>Oct 10, 00:00</strong> · 3 h · <strong>Incident log</strong> — Incidents with video, photos and text, based on the Dashpivot reference. Preparation for a closed TestFlight.</p></li><li><p><strong>Oct 11, 16:00</strong> · 3 h · <strong>Testing the new modules</strong> — Walkthrough of all new modules in the simulator: sign-up, procurement, inductions, incidents. List of fixes and the fixes themselves.</p></li><li><p><strong>Oct 12, 10:30</strong> · 3 h · <strong>Client web portal (prototype)</strong> — Client portal prototype: documents, site progress, updates, the status of each task, delivery dates.</p></li><li><p><strong>Oct 12, 19:30</strong> · 2.5 h · <strong>Client meeting review</strong> — Long meeting with Mike and Catherine. Wrote down only the Site Comply changes and added them to the app.</p></li><li><p><strong>Oct 12, 22:00</strong> · 1 h · <strong>Pill tabs and &quot;plan for today&quot;</strong> — Pill tabs inside a project. &quot;Plan for today&quot; on the home screen: tasks, signatures, deliveries. Layout fixes.</p></li><li><p><strong>Oct 12, 23:00</strong> · 1.5 h · <strong>TestFlight: builds 4 and 5</strong> — Signing in the Simetria Limited team, uploading builds 4 and 5 to TestFlight, installing on a phone.</p></li><li><p><strong>Oct 13, 21:00</strong> · 2.5 h · <strong>Connecting the app to the Replit database</strong> — What to hand over to Replit for a shared database and API. Sync package, checking server responses.</p></li><li><p><strong>Oct 14, 00:00</strong> · 2 h · <strong>Real sign-up, build 6</strong> — Sign-up instead of entry without authorisation. &quot;Application under review at head office&quot; state. Build 6 on the live server.</p></li><li><p><strong>Oct 14, 10:00</strong> · 3 h · <strong>Testing sign-up with the backend</strong> — Checked sign-up and approval through Super Admin. Design fixes for the pending state.</p></li><li><p><strong>Oct 15, 10:00</strong> · 3.5 h · <strong>Review and regression testing of build 6</strong> — Build 6 on phones, review of the changes, list of fixes.</p></li><li><p><strong>Oct 19, 09:15</strong> · 3 h · <strong>Site check-ins (shifts)</strong> — Up to three shifts a day: timer, date and exact check-in and check-out time, shift history in the account.</p></li><li><p><strong>Oct 19, 12:30</strong> · 2 h · <strong>Head office messages</strong> — Messages to individuals or to everyone, with &quot;read and understood&quot; confirmation. Soft blue and red colours.</p></li><li><p><strong>Oct 19, 14:30</strong> · 3 h · <strong>Delivery schedule and build 7</strong> — Delivery schedule from Project Works, person responsible for receiving. Package for Replit, build 7 for Apple.</p></li><li><p><strong>Oct 20, 10:00</strong> · 3 h · <strong>Testing build 7</strong> — Checked shifts, deliveries and messages on the phone; fixes.</p></li><li><p><strong>Oct 20, 19:00</strong> · 1.5 h · <strong>AI incident videos and meeting items</strong> — Incident video with an automatic transcript and an AI summary for head office (OpenAI). Checked the meeting recording for missed items and implemented them.</p></li><li><p><strong>Oct 20, 20:30</strong> · 2 h · <strong>Push notifications</strong> — Firebase from scratch, APNs key, production setup, service account in Replit, build 8.</p></li><li><p><strong>Oct 20, 22:30</strong> · 1 h · <strong>Fix: submitting a task with photos</strong> — A task with photos was not marked as done and the photos did not arrive. &quot;Submit → return → accept&quot; cycle.</p></li><li><p><strong>Oct 20, 23:30</strong> · 1 h · <strong>Toolbox talks and inductions with several topics</strong> — Topics as pills, a signature for each topic, assigning workers with a notification. Template for Replit.</p></li><li><p><strong>Oct 21, 00:30</strong> · 2 h · <strong>App Store submission</strong> — iPad screenshots, App Privacy, privacy policy text (for the website and as a PDF), category, contacts.</p></li><li><p><strong>Oct 21, 09:30</strong> · 2.5 h · <strong>App Review: approval and account deletion</strong> — &quot;Awaiting approval&quot; state after sign-up, account deletion. Video and notes for App Review, reply to Apple.</p></li><li><p><strong>Oct 21, 13:00</strong> · 4 h · <strong>Meeting on 21 October</strong> — Meeting with Mike and Catherine, list of app changes.</p></li><li><p><strong>Oct 21, 18:00</strong> · 3 h · <strong>Backend specification</strong> — Full API specification for Replit: sign-up, documents, inductions, procurement, toolbox talks, messages, incidents, client portal.</p></li><li><p><strong>Oct 22, 10:00</strong> · 4 h · <strong>Implementing the meeting changes</strong> — Changes from the 21 October meeting in the app, test builds.</p></li><li><p><strong>Oct 22, 15:00</strong> · 3 h · <strong>Build 16 and testing</strong> — Build 16 for the App Store, checks on phones.</p></li><li><p><strong>Oct 22, 22:30</strong> · 1.5 h · <strong>Google Play package</strong> — AAB of build 16, texts and graphics for Google Play.</p></li><li><p><strong>Oct 23, 10:00</strong> · 1.5 h · <strong>App Review status</strong> — Replies to App Review requests, status check.</p></li><li><p><strong>Nov 1, 13:30</strong> · 1.5 h · <strong>Android version in the emulator</strong> — Ran the app in the Android emulator, package name, check on a phone.</p></li><li><p><strong>Nov 1, 15:00</strong> · 1.5 h · <strong>Pre-submission check for Google Play</strong> — What was missing for the submission, filling in the store listing.</p></li><li><p><strong>Nov 2, 12:00</strong> · 1.5 h · <strong>Client dashboard locally</strong> — Ran and checked the client dashboard.</p></li><li><p><strong>Nov 3, 19:00</strong> · 2.5 h · <strong>PDF with screenshots</strong> — PDF with all app and client dashboard screenshots, plus how to download the app for testing.</p></li><li><p><strong>Nov 4, 08:00</strong> · 4 h · <strong>Meeting review with Mike and changes</strong> — Site Comply change list and implementing all of it: roles, home, projects, safety, orders and deliveries, profile, updates.</p></li><li><p><strong>Nov 4, 12:00</strong> · 3 h · <strong>Site manager AI video report</strong> — The site manager records a video and talks it through. The app transcribes it and prepares a report on progress, issues and actions for head office.</p></li><li><p><strong>Nov 4, 15:00</strong> · 2 h · <strong>Backend prompt and build 17</strong> — Prompt for Replit for build 17, builds for the App Store and Google Play.</p></li><li><p><strong>Nov 5, 12:00</strong> · 2 h · <strong>Testing build 17</strong> — Build 17 in the simulator, fixes.</p></li><li><p><strong>Nov 6, 13:00</strong> · 2.5 h · <strong>App icon, logo and real data</strong> — New app icon and the real Simetria logo. Fix: the phone showed demo access instead of real data.</p></li><li><p><strong>Nov 6, 15:30</strong> · 3 h · <strong>Head office and client in the app</strong> — Super Admin access for Mike from the phone, client access (head office registers the client). Removed the avatar; a notification closes after &quot;Read and understood&quot;.</p></li><li><p><strong>Nov 7, 10:00</strong> · 2 h · <strong>Build 19</strong> — Build 19 for the App Store and Google Play, upload.</p></li><li><p><strong>Nov 12, 17:00</strong> · 2 h · <strong>App and dashboard presentation</strong> — Structure, screenshots and tone for Simetria&#x27;s clients.</p></li><li><p><strong>Nov 12, 22:30</strong> · 1.5 h · <strong>Student Roost tender edits</strong> — Edits per comments for the Student Roost Framework 2026 tender.</p></li><li><p><strong>Nov 13, 00:00</strong> · 3 h · <strong>App and portal section</strong> — Description of the app and the client portal, screenshots with personal data blurred.</p></li><li><p><strong>Nov 13, 10:00</strong> · 3.5 h · <strong>Final version and PDF</strong> — Final edits, PDF &quot;Simetria Site — app and client dashboard&quot;.</p></li><li><p><strong>Nov 16, 15:30</strong> · 3.5 h · <strong>Simulators for each role</strong> — Four simulators: worker, site manager, head office (Mike), client. Client access and UI.</p></li><li><p><strong>Nov 17, 06:00</strong> · 2.5 h · <strong>Role testing</strong> — Scenarios for each role, list of fixes.</p></li><li><p><strong>Nov 20, 17:00</strong> · 3 h · <strong>Client side: fixes</strong> — Fixes to the client side of the app and retesting.</p></li></ul><h2>Not included</h2><ul><li><p>AI chat assistant for the Simetria website and Fire Door Manager — separate projects.</p></li><li><p>Work from 23 November onwards (client-side redesign from Figma, build 20, language choice, deliveries, notifications, Gantt and more).</p></li><li><p>Third-party subscriptions and fees: Replit, Apple Developer, Google Play, OpenAI, Firebase.</p></li></ul>', 'internal_review', 'medium',
          date '2026-07-19', date '2026-11-22', 'Ivan', true)
  returning id into v_task;

  for r in select * from (values
    (0, 'Jul 19 · Kickoff: environment and audit', date '2026-07-19', timestamp '2026-07-19 07:15', 2.5),
    (1, 'Jul 19 · Simulator run and new code versions', date '2026-07-19', timestamp '2026-07-19 09:45', 2.5),
    (2, 'Jul 22 · First Google Play build', date '2026-07-22', timestamp '2026-07-22 15:30', 1.5),
    (3, 'Jul 23 · Android internal testing', date '2026-07-23', timestamp '2026-07-23 09:00', 2),
    (4, 'Jul 23 · Install on the team''s phones', date '2026-07-23', timestamp '2026-07-23 19:00', 0.5),
    (5, 'Oct 7 · Back on the project: sync with the admin panel', date '2026-10-07', timestamp '2026-10-07 16:00', 2),
    (6, 'Oct 7 · Site manager dashboard and tab bar', date '2026-10-07', timestamp '2026-10-07 18:00', 2.5),
    (7, 'Oct 7 · Sign-up with roles and onboarding', date '2026-10-07', timestamp '2026-10-07 20:45', 3),
    (8, 'Oct 8 · Hosting and Apple Developer', date '2026-10-08', timestamp '2026-10-08 00:00', 1),
    (9, 'Oct 8 · Procurement: design and catalogue', date '2026-10-08', timestamp '2026-10-08 10:00', 4),
    (10, 'Oct 8 · Procurement: cart and orders', date '2026-10-08', timestamp '2026-10-08 15:00', 3),
    (11, 'Oct 9 · New UI style, inductions and toolbox talks', date '2026-10-09', timestamp '2026-10-09 19:00', 4.5),
    (12, 'Oct 10 · Incident log', date '2026-10-10', timestamp '2026-10-10 00:00', 3),
    (13, 'Oct 11 · Testing the new modules', date '2026-10-11', timestamp '2026-10-11 16:00', 3),
    (14, 'Oct 12 · Client web portal (prototype)', date '2026-10-12', timestamp '2026-10-12 10:30', 3),
    (15, 'Oct 12 · Client meeting review', date '2026-10-12', timestamp '2026-10-12 19:30', 2.5),
    (16, 'Oct 12 · Pill tabs and "plan for today"', date '2026-10-12', timestamp '2026-10-12 22:00', 1),
    (17, 'Oct 12 · TestFlight: builds 4 and 5', date '2026-10-12', timestamp '2026-10-12 23:00', 1.5),
    (18, 'Oct 13 · Connecting the app to the Replit database', date '2026-10-13', timestamp '2026-10-13 21:00', 2.5),
    (19, 'Oct 14 · Real sign-up, build 6', date '2026-10-14', timestamp '2026-10-14 00:00', 2),
    (20, 'Oct 14 · Testing sign-up with the backend', date '2026-10-14', timestamp '2026-10-14 10:00', 3),
    (21, 'Oct 15 · Review and regression testing of build 6', date '2026-10-15', timestamp '2026-10-15 10:00', 3.5),
    (22, 'Oct 19 · Site check-ins (shifts)', date '2026-10-19', timestamp '2026-10-19 09:15', 3),
    (23, 'Oct 19 · Head office messages', date '2026-10-19', timestamp '2026-10-19 12:30', 2),
    (24, 'Oct 19 · Delivery schedule and build 7', date '2026-10-19', timestamp '2026-10-19 14:30', 3),
    (25, 'Oct 20 · Testing build 7', date '2026-10-20', timestamp '2026-10-20 10:00', 3),
    (26, 'Oct 20 · AI incident videos and meeting items', date '2026-10-20', timestamp '2026-10-20 19:00', 1.5),
    (27, 'Oct 20 · Push notifications', date '2026-10-20', timestamp '2026-10-20 20:30', 2),
    (28, 'Oct 20 · Fix: submitting a task with photos', date '2026-10-20', timestamp '2026-10-20 22:30', 1),
    (29, 'Oct 20 · Toolbox talks and inductions with several topics', date '2026-10-20', timestamp '2026-10-20 23:30', 1),
    (30, 'Oct 21 · App Store submission', date '2026-10-21', timestamp '2026-10-21 00:30', 2),
    (31, 'Oct 21 · App Review: approval and account deletion', date '2026-10-21', timestamp '2026-10-21 09:30', 2.5),
    (32, 'Oct 21 · Meeting on 21 October', date '2026-10-21', timestamp '2026-10-21 13:00', 4),
    (33, 'Oct 21 · Backend specification', date '2026-10-21', timestamp '2026-10-21 18:00', 3),
    (34, 'Oct 22 · Implementing the meeting changes', date '2026-10-22', timestamp '2026-10-22 10:00', 4),
    (35, 'Oct 22 · Build 16 and testing', date '2026-10-22', timestamp '2026-10-22 15:00', 3),
    (36, 'Oct 22 · Google Play package', date '2026-10-22', timestamp '2026-10-22 22:30', 1.5),
    (37, 'Oct 23 · App Review status', date '2026-10-23', timestamp '2026-10-23 10:00', 1.5),
    (38, 'Nov 1 · Android version in the emulator', date '2026-11-01', timestamp '2026-11-01 13:30', 1.5),
    (39, 'Nov 1 · Pre-submission check for Google Play', date '2026-11-01', timestamp '2026-11-01 15:00', 1.5),
    (40, 'Nov 2 · Client dashboard locally', date '2026-11-02', timestamp '2026-11-02 12:00', 1.5),
    (41, 'Nov 3 · PDF with screenshots', date '2026-11-03', timestamp '2026-11-03 19:00', 2.5),
    (42, 'Nov 4 · Meeting review with Mike and changes', date '2026-11-04', timestamp '2026-11-04 08:00', 4),
    (43, 'Nov 4 · Site manager AI video report', date '2026-11-04', timestamp '2026-11-04 12:00', 3),
    (44, 'Nov 4 · Backend prompt and build 17', date '2026-11-04', timestamp '2026-11-04 15:00', 2),
    (45, 'Nov 5 · Testing build 17', date '2026-11-05', timestamp '2026-11-05 12:00', 2),
    (46, 'Nov 6 · App icon, logo and real data', date '2026-11-06', timestamp '2026-11-06 13:00', 2.5),
    (47, 'Nov 6 · Head office and client in the app', date '2026-11-06', timestamp '2026-11-06 15:30', 3),
    (48, 'Nov 7 · Build 19', date '2026-11-07', timestamp '2026-11-07 10:00', 2),
    (49, 'Nov 12 · App and dashboard presentation', date '2026-11-12', timestamp '2026-11-12 17:00', 2),
    (50, 'Nov 12 · Student Roost tender edits', date '2026-11-12', timestamp '2026-11-12 22:30', 1.5),
    (51, 'Nov 13 · App and portal section', date '2026-11-13', timestamp '2026-11-13 00:00', 3),
    (52, 'Nov 13 · Final version and PDF', date '2026-11-13', timestamp '2026-11-13 10:00', 3.5),
    (53, 'Nov 16 · Simulators for each role', date '2026-11-16', timestamp '2026-11-16 15:30', 3.5),
    (54, 'Nov 17 · Role testing', date '2026-11-17', timestamp '2026-11-17 06:00', 2.5),
    (55, 'Nov 20 · Client side: fixes', date '2026-11-20', timestamp '2026-11-20 17:00', 3)
  ) as t(pos, title, day, started, hours) order by pos loop
    insert into pm_subtasks (task_id, title, done, position, start_date, due_date)
    values (v_task, r.title, true, r.pos, r.day, r.day)
    returning id into v_sub;

    insert into admin_time_entries (task_id, project_id, subtask_id, started_at, ended_at, duration_seconds)
    values (v_task, v_project, v_sub,
            r.started at time zone 'Europe/Kyiv',
            (r.started + make_interval(mins => (r.hours * 60)::int)) at time zone 'Europe/Kyiv',
            (r.hours * 3600)::int);
  end loop;

  raise notice 'Created card % with 56 subtasks and 136.5 h', v_task;
end $$;

-- Check: 56 subtasks, 136.5 h
select t.title, count(distinct s.id) as subtasks, round(sum(a.duration_seconds) / 3600.0, 1) as hours
from pm_tasks t
join pm_subtasks s on s.task_id = t.id
join admin_time_entries a on a.subtask_id = s.id
where t.title = 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (136.5 h)'
group by t.title;
