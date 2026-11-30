-- Simetria Site Comply: one card in "Internal review" with 54 subtasks
-- (one per work session, 19 Jul – 22 Nov 2026) and 130 h of Ivan's time
-- on them, marked "invoice my time". Replaces the earlier 136.5 h card
-- (client calls are not billed). Safe to run more than once.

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

  -- the earlier version of this card (136.5 h, with the client calls) goes away with its subtasks and time
  delete from pm_tasks where finance_project_id = v_project and title = 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (136.5 h)';

  if exists (select 1 from pm_tasks where finance_project_id = v_project and title = 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (130 h)') then
    raise notice 'The card already exists — nothing done';
    return;
  end if;

  insert into pm_tasks (finance_project_id, column_id, title, description, description_html, status, priority,
                        start_date, due_date, admin_assignee, admin_time_billable)
  values (v_project, v_column, 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (130 h)', 'Hours for the Simetria Site mobile app (iOS and Android), the integration with the Site Comply platform on Replit and the client portal, 19 July – 22 November 2026: 130 hours over 29 working days.

Each subtask is one work session from the log, with its date and the hours tracked on it.

Hours by area:
• Product requirements and change scoping — 2.5 h
• UI design — 11 h
• Mobile app development (Flutter, iOS and Android) — 51 h
• Backend specification and Replit integration — 18.5 h
• AI and integrations — 7.5 h
• Client web portal (prototype) — 5 h
• Releases and store listings — 11.5 h
• Quality assurance and bug fixing — 12.5 h
• PDF documents with screenshots — 3.5 h
• Student Roost 2026 tender presentation — 7 h

Not included: the AI chat assistant for the Simetria website, Fire Door Manager (separate projects), work from 23 November onwards, and third-party subscriptions and fees (Replit, Apple Developer, Google Play, OpenAI, Firebase).', '<p>Hours for the <strong>Simetria Site</strong> mobile app (iOS and Android), the integration with the Site Comply platform on Replit and the client portal, <strong>19 July – 22 November 2026: 130 hours</strong> over 29 working days.</p><p>Each subtask is one work session from the log, with its date and the hours tracked on it.</p><h2>Hours by area</h2><ul><li><p>Product requirements and change scoping — <strong>2.5 h</strong></p></li><li><p>UI design — <strong>11 h</strong></p></li><li><p>Mobile app development (Flutter, iOS and Android) — <strong>51 h</strong></p></li><li><p>Backend specification and Replit integration — <strong>18.5 h</strong></p></li><li><p>AI and integrations — <strong>7.5 h</strong></p></li><li><p>Client web portal (prototype) — <strong>5 h</strong></p></li><li><p>Releases and store listings — <strong>11.5 h</strong></p></li><li><p>Quality assurance and bug fixing — <strong>12.5 h</strong></p></li><li><p>PDF documents with screenshots — <strong>3.5 h</strong></p></li><li><p>Student Roost 2026 tender presentation — <strong>7 h</strong></p></li></ul><h2>Work log</h2><ul><li><p><strong>Jul 19, 07:15</strong> · 2.5 h · <strong>Project takeover: codebase and release audit</strong> — Took over the existing app codebase from the previous developer. Set up the Flutter, Xcode and dependency toolchain for iOS and Android builds. Audited the app against App Store release requirements and produced the list of gaps to close before publishing.</p></li><li><p><strong>Jul 19, 09:45</strong> · 2.5 h · <strong>First iOS build and report-history defect</strong> — Built and ran the app on iPhone with the two updated code versions received from the previous developer. Traced the defect where a submitted report was not saved to the report history.</p></li><li><p><strong>Jul 22, 15:30</strong> · 1.5 h · <strong>Google Play release setup</strong> — Prepared and uploaded the first Android build to Google Play Console. Completed the mandatory store declarations and pre-launch checks.</p></li><li><p><strong>Jul 23, 09:00</strong> · 2 h · <strong>Android internal testing track</strong> — Configured the internal testing track in Google Play. Added the tester group and published the download link.</p></li><li><p><strong>Jul 23, 19:00</strong> · 0.5 h · <strong>Release distribution to the team</strong> — Rolled the Android build out to the team&#x27;s devices and set up release naming.</p></li><li><p><strong>Oct 7, 16:00</strong> · 2 h · <strong>Integration plan with the Site Comply admin (Replit)</strong> — Defined which data the workers&#x27; app pulls from Super Admin on Replit. Moved the build pipeline to local builds without Vercel and brought up the first local build.</p></li><li><p><strong>Oct 7, 18:00</strong> · 2.5 h · <strong>Site manager dashboard and app navigation</strong> — Built the site manager dashboard in place of the plain project list. Implemented the Home / Projects / Account tab bar with a blue &quot;+&quot; action for progress updates.</p></li><li><p><strong>Oct 7, 20:45</strong> · 3 h · <strong>Sign-up, roles and onboarding</strong> — Sign-up for all users, with the role assigned by Super Admin. Worker profile: name, address, date of birth, ID, right to work. Intro onboarding screens. Connector that sends every new sign-up to Super Admin for approval, plus the matching prompt file for Replit.</p></li><li><p><strong>Oct 8, 00:00</strong> · 1 h · <strong>Backend hosting and Apple Developer setup</strong> — Backend hosting on Replit. Access to the client&#x27;s Apple Developer workspace and team roles.</p></li><li><p><strong>Oct 8, 10:00</strong> · 4 h · <strong>Procurement module: design and product catalogue</strong> — Designed the Procurement section: a worker orders through head office from Screwfix, Toolstation, Wickes, Selco and TLC. Built the one-off product catalogue collection and the product pages.</p></li><li><p><strong>Oct 8, 15:00</strong> · 3 h · <strong>Procurement module: cart and orders</strong> — Cart, order checkout to head office and order statuses. End-to-end pass of the ordering flow and fixes.</p></li><li><p><strong>Oct 9, 19:00</strong> · 4.5 h · <strong>New UI style, inductions and toolbox talks</strong> — Applied the new visual style across the app. Inductions module: received from head office, read, signed with a finger, &quot;signed&quot; status. The same flow for toolbox talks. Fixed the finger-signature capture.</p></li><li><p><strong>Oct 10, 00:00</strong> · 3 h · <strong>Incident log</strong> — Incident reporting with video, photos and text, modelled on the Dashpivot reference. Prepared the build for a closed TestFlight.</p></li><li><p><strong>Oct 11, 16:00</strong> · 3 h · <strong>QA and fixes: new modules</strong> — End-to-end QA of sign-up, procurement, inductions and incidents. Logged the defects found and fixed them.</p></li><li><p><strong>Oct 12, 10:30</strong> · 3 h · <strong>Client web portal (prototype)</strong> — Client portal prototype: documents, site progress, updates, the status of every task and delivery dates.</p></li><li><p><strong>Oct 12, 22:00</strong> · 1 h · <strong>Pill tabs and &quot;plan for today&quot;</strong> — Pill tabs inside a project. &quot;Plan for today&quot; on the home screen: tasks, signatures, deliveries. Layout fixes.</p></li><li><p><strong>Oct 12, 23:00</strong> · 1.5 h · <strong>TestFlight release: builds 4 and 5</strong> — Code signing under the Simetria Limited team. Built and uploaded builds 4 and 5 to TestFlight and verified them on a device.</p></li><li><p><strong>Oct 13, 21:00</strong> · 2.5 h · <strong>App ↔ Replit database integration</strong> — Specified what Replit needs for the shared database and API. Prepared the sync package and validated the server responses.</p></li><li><p><strong>Oct 14, 00:00</strong> · 2 h · <strong>Production sign-up, build 6</strong> — Replaced open access with authenticated sign-up. Added the &quot;application under review at head office&quot; state. Released build 6 against the live server.</p></li><li><p><strong>Oct 14, 10:00</strong> · 3 h · <strong>Sign-up approval flow with the backend</strong> — Verified sign-up and approval through Super Admin end to end. Redesigned the pending-approval state.</p></li><li><p><strong>Oct 15, 10:00</strong> · 3.5 h · <strong>Build 6: regression QA and fix list</strong> — Full regression pass of build 6 on devices. Reviewed every change and compiled the fix list.</p></li><li><p><strong>Oct 19, 09:15</strong> · 3 h · <strong>Site check-ins (shifts)</strong> — Up to three shifts a day with a timer. Date and exact check-in and check-out time. Shift history in the account.</p></li><li><p><strong>Oct 19, 12:30</strong> · 2 h · <strong>Head office messages</strong> — Messages to individuals or to everyone, with &quot;read and understood&quot; confirmation. Soft blue and red message styles.</p></li><li><p><strong>Oct 19, 14:30</strong> · 3 h · <strong>Delivery schedule and build 7</strong> — Delivery schedule from Project Works, with the person responsible for receiving. Sync package for Replit. Build 7 for Apple.</p></li><li><p><strong>Oct 20, 10:00</strong> · 3 h · <strong>Build 7: QA and fixes</strong> — Verified shifts, deliveries and messages on device. Fixed the defects found.</p></li><li><p><strong>Oct 20, 19:00</strong> · 1.5 h · <strong>AI incident videos</strong> — Incident video with an automatic transcript and an AI summary for head office (OpenAI). Checked the requirements for missed items and implemented them.</p></li><li><p><strong>Oct 20, 20:30</strong> · 2 h · <strong>Push notifications</strong> — Firebase set up from scratch, APNs key, production configuration. Service account in Replit, build 8.</p></li><li><p><strong>Oct 20, 22:30</strong> · 1 h · <strong>Fix: tasks submitted with photos</strong> — A task submitted with photos was not marked as done and the photos did not arrive. Built the &quot;submit → return → accept&quot; review cycle.</p></li><li><p><strong>Oct 20, 23:30</strong> · 1 h · <strong>Toolbox talks and inductions with several topics</strong> — Topics shown as pills, a signature for each topic. Assigning workers, with a notification. Template for Replit.</p></li><li><p><strong>Oct 21, 00:30</strong> · 2 h · <strong>App Store submission</strong> — iPad screenshots, App Privacy declarations. Privacy policy text for the website and as a PDF. Category and contact details.</p></li><li><p><strong>Oct 21, 09:30</strong> · 2.5 h · <strong>App Review: approval state and account deletion</strong> — &quot;Awaiting approval&quot; state after sign-up. In-app account deletion. Video and notes for App Review, reply to Apple.</p></li><li><p><strong>Oct 21, 18:00</strong> · 3 h · <strong>Backend API specification</strong> — Full API specification for Replit covering sign-up, documents, inductions, procurement, toolbox talks, messages, incidents and the client portal.</p></li><li><p><strong>Oct 22, 10:00</strong> · 4 h · <strong>Implementing the release change list</strong> — Implemented the agreed changes in the app. Produced test builds.</p></li><li><p><strong>Oct 22, 15:00</strong> · 3 h · <strong>Build 16: App Store release</strong> — Build 16 for the App Store, verified on devices.</p></li><li><p><strong>Oct 22, 22:30</strong> · 1.5 h · <strong>Google Play release package</strong> — AAB of build 16, store texts and graphics for Google Play.</p></li><li><p><strong>Oct 23, 10:00</strong> · 1.5 h · <strong>App Review correspondence</strong> — Replies to App Review requests and status follow-up.</p></li><li><p><strong>Nov 1, 13:30</strong> · 1.5 h · <strong>Android build and package setup</strong> — Android build run in the emulator, package name. Verified on a phone.</p></li><li><p><strong>Nov 1, 15:00</strong> · 1.5 h · <strong>Google Play store listing</strong> — Closed the remaining submission requirements and completed the store listing.</p></li><li><p><strong>Nov 2, 12:00</strong> · 1.5 h · <strong>Client dashboard build</strong> — Built and verified the client dashboard.</p></li><li><p><strong>Nov 3, 19:00</strong> · 2.5 h · <strong>Screenshot pack (PDF)</strong> — PDF with every app and client dashboard screen. Instructions for installing the app on reviewers&#x27; devices.</p></li><li><p><strong>Nov 4, 08:00</strong> · 4 h · <strong>Change set: Site Comply requests → implemented</strong> — Site Comply change list and implementation of all of it: roles, home, projects, safety, orders and deliveries, profile, updates.</p></li><li><p><strong>Nov 4, 12:00</strong> · 3 h · <strong>Site manager AI video report</strong> — The site manager records a video and talks it through. The app transcribes it and prepares a report on progress, issues and actions for head office.</p></li><li><p><strong>Nov 4, 15:00</strong> · 2 h · <strong>Backend prompt and build 17</strong> — Prompt for Replit for build 17. Builds for the App Store and Google Play.</p></li><li><p><strong>Nov 5, 12:00</strong> · 2 h · <strong>Build 17: QA and fixes</strong> — Verified build 17 and fixed the issues found.</p></li><li><p><strong>Nov 6, 13:00</strong> · 2.5 h · <strong>App icon, logo and real data</strong> — New app icon and the real Simetria logo. Fix: the phone showed demo access instead of real data.</p></li><li><p><strong>Nov 6, 15:30</strong> · 3 h · <strong>Head office and client access in the app</strong> — Super Admin access for Mike from the phone. Client access (head office registers the client). Removed the avatar; a notification now closes after &quot;Read and understood&quot;.</p></li><li><p><strong>Nov 7, 10:00</strong> · 2 h · <strong>Build 19: App Store and Google Play</strong> — Build 19 for both stores, uploaded.</p></li><li><p><strong>Nov 12, 17:00</strong> · 2 h · <strong>App and dashboard presentation</strong> — Structure, screenshots and tone for Simetria&#x27;s clients.</p></li><li><p><strong>Nov 12, 22:30</strong> · 1.5 h · <strong>Student Roost tender: edits</strong> — Edits per comments for the Student Roost Framework 2026 tender.</p></li><li><p><strong>Nov 13, 00:00</strong> · 3 h · <strong>Tender: app and portal section</strong> — Description of the app and the client portal. Screenshots with personal data blurred.</p></li><li><p><strong>Nov 13, 10:00</strong> · 3.5 h · <strong>Tender: final version and PDF</strong> — Final edits, PDF &quot;Simetria Site — app and client dashboard&quot;.</p></li><li><p><strong>Nov 16, 15:30</strong> · 3.5 h · <strong>Role-based environments and client UI</strong> — Four separate environments: worker, site manager, head office (Mike), client. Client access and UI.</p></li><li><p><strong>Nov 17, 06:00</strong> · 2.5 h · <strong>Role-based QA</strong> — Scenarios for each role, fix list.</p></li><li><p><strong>Nov 20, 17:00</strong> · 3 h · <strong>Client side: fixes</strong> — Fixes to the client side of the app and a re-check.</p></li></ul><h2>Not included</h2><ul><li><p>AI chat assistant for the Simetria website and Fire Door Manager — separate projects.</p></li><li><p>Work from 23 November onwards (client-side redesign from Figma, build 20, language choice, deliveries, notifications, Gantt and more).</p></li><li><p>Third-party subscriptions and fees: Replit, Apple Developer, Google Play, OpenAI, Firebase.</p></li></ul>', 'internal_review', 'medium',
          date '2026-07-19', date '2026-11-22', 'Ivan', true)
  returning id into v_task;

  for r in select * from (values
    (0, 'Jul 19 · Project takeover: codebase and release audit', date '2026-07-19', timestamp '2026-07-19 07:15', 2.5),
    (1, 'Jul 19 · First iOS build and report-history defect', date '2026-07-19', timestamp '2026-07-19 09:45', 2.5),
    (2, 'Jul 22 · Google Play release setup', date '2026-07-22', timestamp '2026-07-22 15:30', 1.5),
    (3, 'Jul 23 · Android internal testing track', date '2026-07-23', timestamp '2026-07-23 09:00', 2),
    (4, 'Jul 23 · Release distribution to the team', date '2026-07-23', timestamp '2026-07-23 19:00', 0.5),
    (5, 'Oct 7 · Integration plan with the Site Comply admin (Replit)', date '2026-10-07', timestamp '2026-10-07 16:00', 2),
    (6, 'Oct 7 · Site manager dashboard and app navigation', date '2026-10-07', timestamp '2026-10-07 18:00', 2.5),
    (7, 'Oct 7 · Sign-up, roles and onboarding', date '2026-10-07', timestamp '2026-10-07 20:45', 3),
    (8, 'Oct 8 · Backend hosting and Apple Developer setup', date '2026-10-08', timestamp '2026-10-08 00:00', 1),
    (9, 'Oct 8 · Procurement module: design and product catalogue', date '2026-10-08', timestamp '2026-10-08 10:00', 4),
    (10, 'Oct 8 · Procurement module: cart and orders', date '2026-10-08', timestamp '2026-10-08 15:00', 3),
    (11, 'Oct 9 · New UI style, inductions and toolbox talks', date '2026-10-09', timestamp '2026-10-09 19:00', 4.5),
    (12, 'Oct 10 · Incident log', date '2026-10-10', timestamp '2026-10-10 00:00', 3),
    (13, 'Oct 11 · QA and fixes: new modules', date '2026-10-11', timestamp '2026-10-11 16:00', 3),
    (14, 'Oct 12 · Client web portal (prototype)', date '2026-10-12', timestamp '2026-10-12 10:30', 3),
    (15, 'Oct 12 · Pill tabs and "plan for today"', date '2026-10-12', timestamp '2026-10-12 22:00', 1),
    (16, 'Oct 12 · TestFlight release: builds 4 and 5', date '2026-10-12', timestamp '2026-10-12 23:00', 1.5),
    (17, 'Oct 13 · App ↔ Replit database integration', date '2026-10-13', timestamp '2026-10-13 21:00', 2.5),
    (18, 'Oct 14 · Production sign-up, build 6', date '2026-10-14', timestamp '2026-10-14 00:00', 2),
    (19, 'Oct 14 · Sign-up approval flow with the backend', date '2026-10-14', timestamp '2026-10-14 10:00', 3),
    (20, 'Oct 15 · Build 6: regression QA and fix list', date '2026-10-15', timestamp '2026-10-15 10:00', 3.5),
    (21, 'Oct 19 · Site check-ins (shifts)', date '2026-10-19', timestamp '2026-10-19 09:15', 3),
    (22, 'Oct 19 · Head office messages', date '2026-10-19', timestamp '2026-10-19 12:30', 2),
    (23, 'Oct 19 · Delivery schedule and build 7', date '2026-10-19', timestamp '2026-10-19 14:30', 3),
    (24, 'Oct 20 · Build 7: QA and fixes', date '2026-10-20', timestamp '2026-10-20 10:00', 3),
    (25, 'Oct 20 · AI incident videos', date '2026-10-20', timestamp '2026-10-20 19:00', 1.5),
    (26, 'Oct 20 · Push notifications', date '2026-10-20', timestamp '2026-10-20 20:30', 2),
    (27, 'Oct 20 · Fix: tasks submitted with photos', date '2026-10-20', timestamp '2026-10-20 22:30', 1),
    (28, 'Oct 20 · Toolbox talks and inductions with several topics', date '2026-10-20', timestamp '2026-10-20 23:30', 1),
    (29, 'Oct 21 · App Store submission', date '2026-10-21', timestamp '2026-10-21 00:30', 2),
    (30, 'Oct 21 · App Review: approval state and account deletion', date '2026-10-21', timestamp '2026-10-21 09:30', 2.5),
    (31, 'Oct 21 · Backend API specification', date '2026-10-21', timestamp '2026-10-21 18:00', 3),
    (32, 'Oct 22 · Implementing the release change list', date '2026-10-22', timestamp '2026-10-22 10:00', 4),
    (33, 'Oct 22 · Build 16: App Store release', date '2026-10-22', timestamp '2026-10-22 15:00', 3),
    (34, 'Oct 22 · Google Play release package', date '2026-10-22', timestamp '2026-10-22 22:30', 1.5),
    (35, 'Oct 23 · App Review correspondence', date '2026-10-23', timestamp '2026-10-23 10:00', 1.5),
    (36, 'Nov 1 · Android build and package setup', date '2026-11-01', timestamp '2026-11-01 13:30', 1.5),
    (37, 'Nov 1 · Google Play store listing', date '2026-11-01', timestamp '2026-11-01 15:00', 1.5),
    (38, 'Nov 2 · Client dashboard build', date '2026-11-02', timestamp '2026-11-02 12:00', 1.5),
    (39, 'Nov 3 · Screenshot pack (PDF)', date '2026-11-03', timestamp '2026-11-03 19:00', 2.5),
    (40, 'Nov 4 · Change set: Site Comply requests → implemented', date '2026-11-04', timestamp '2026-11-04 08:00', 4),
    (41, 'Nov 4 · Site manager AI video report', date '2026-11-04', timestamp '2026-11-04 12:00', 3),
    (42, 'Nov 4 · Backend prompt and build 17', date '2026-11-04', timestamp '2026-11-04 15:00', 2),
    (43, 'Nov 5 · Build 17: QA and fixes', date '2026-11-05', timestamp '2026-11-05 12:00', 2),
    (44, 'Nov 6 · App icon, logo and real data', date '2026-11-06', timestamp '2026-11-06 13:00', 2.5),
    (45, 'Nov 6 · Head office and client access in the app', date '2026-11-06', timestamp '2026-11-06 15:30', 3),
    (46, 'Nov 7 · Build 19: App Store and Google Play', date '2026-11-07', timestamp '2026-11-07 10:00', 2),
    (47, 'Nov 12 · App and dashboard presentation', date '2026-11-12', timestamp '2026-11-12 17:00', 2),
    (48, 'Nov 12 · Student Roost tender: edits', date '2026-11-12', timestamp '2026-11-12 22:30', 1.5),
    (49, 'Nov 13 · Tender: app and portal section', date '2026-11-13', timestamp '2026-11-13 00:00', 3),
    (50, 'Nov 13 · Tender: final version and PDF', date '2026-11-13', timestamp '2026-11-13 10:00', 3.5),
    (51, 'Nov 16 · Role-based environments and client UI', date '2026-11-16', timestamp '2026-11-16 15:30', 3.5),
    (52, 'Nov 17 · Role-based QA', date '2026-11-17', timestamp '2026-11-17 06:00', 2.5),
    (53, 'Nov 20 · Client side: fixes', date '2026-11-20', timestamp '2026-11-20 17:00', 3)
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

  raise notice 'Created card % with 54 subtasks and 130 h', v_task;
end $$;

-- Check: 54 subtasks, 130 h
select t.title, count(distinct s.id) as subtasks, round(sum(a.duration_seconds) / 3600.0, 1) as hours
from pm_tasks t
join pm_subtasks s on s.task_id = t.id
join admin_time_entries a on a.subtask_id = s.id
where t.title = 'Simetria Site Comply — app development, 19 Jul – 22 Nov 2026 (130 h)'
group by t.title;
