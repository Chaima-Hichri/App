-- ============================================================================
-- Anti-Cheat / Academic Integrity module
-- Tables, relations, indexes and Row Level Security policies.
-- Run with: supabase db push  (or paste into the Supabase SQL editor)
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin create type public.user_role as enum ('student', 'teacher');
exception when duplicate_object then null; end $$;

do $$ begin create type public.assignment_type as enum ('exam', 'td');
exception when duplicate_object then null; end $$;

do $$ begin create type public.session_status as enum ('in_progress', 'submitted', 'terminated');
exception when duplicate_object then null; end $$;

do $$ begin create type public.camera_permission_status as enum ('granted', 'denied', 'unavailable', 'not_requested');
exception when duplicate_object then null; end $$;

do $$ begin create type public.cheat_event_type as enum (
  'tab_hidden', 'tab_visible', 'window_blur', 'window_focus',
  'camera_on', 'camera_off', 'camera_permission_denied',
  'face_missing', 'face_returned', 'multiple_faces',
  'gaze_off_screen', 'gaze_returned', 'fullscreen_exit',
  'code_paste', 'code_version', 'compilation', 'submission'
);
exception when duplicate_object then null; end $$;

do $$ begin create type public.event_severity as enum ('info', 'warning', 'suspicious', 'critical');
exception when duplicate_object then null; end $$;

do $$ begin create type public.risk_level as enum ('low', 'medium', 'high');
exception when duplicate_object then null; end $$;

do $$ begin create type public.review_status as enum ('pending', 'reviewed', 'cleared', 'needs_followup');
exception when duplicate_object then null; end $$;

do $$ begin create type public.code_language as enum ('java', 'c', 'cpp', 'python', 'javascript');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Supporting tables (people, classes, assignments, code)
-- ---------------------------------------------------------------------------
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  teacher_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'student',
  full_name text not null default '',
  class_id uuid references public.classes (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.classes
  drop constraint if exists classes_teacher_id_fkey;
alter table public.classes
  add constraint classes_teacher_id_fkey
  foreign key (teacher_id) references public.profiles (id) on delete cascade;

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  type public.assignment_type not null default 'exam',
  class_id uuid references public.classes (id) on delete set null,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  language public.code_language not null default 'java',
  starts_at timestamptz,
  ends_at timestamptz,
  duration_minutes int not null default 60,
  created_at timestamptz not null default now()
);

create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  title text not null,
  description text not null default '',
  starter_code text not null default '',
  points int not null default 0,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  language public.code_language not null default 'java',
  code text not null default '',
  status text not null default 'in_progress',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.code_versions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  version_number int not null,
  code text not null,
  source text not null default 'autosave',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Spec tables
-- ---------------------------------------------------------------------------
create table if not exists public.exam_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status public.session_status not null default 'in_progress',
  camera_permission public.camera_permission_status not null default 'not_requested',
  created_at timestamptz not null default now()
);

create table if not exists public.cheat_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  event_type public.cheat_event_type not null,
  severity public.event_severity not null default 'info',
  event_description text not null default '',
  event_timestamp timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  confidence numeric(4, 3) not null default 0.5 check (confidence >= 0 and confidence <= 1),
  created_at timestamptz not null default now()
);

create table if not exists public.code_similarity_reports (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  compared_submission_id uuid not null references public.submissions (id) on delete cascade,
  similarity_score numeric(5, 4) not null default 0 check (similarity_score >= 0 and similarity_score <= 1),
  analysis_details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint no_self_compare check (submission_id <> compared_submission_id)
);

create table if not exists public.ai_detection_reports (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  suspicion_score numeric(5, 2) not null default 0 check (suspicion_score >= 0 and suspicion_score <= 100),
  indicators jsonb not null default '[]'::jsonb,
  analysis_details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.exam_integrity_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  risk_level public.risk_level not null default 'low',
  risk_score numeric(5, 2) not null default 0 check (risk_score >= 0 and risk_score <= 100),
  total_tab_switches int not null default 0,
  total_away_seconds int not null default 0,
  total_camera_alerts int not null default 0,
  total_similarity_alerts int not null default 0,
  total_ai_alerts int not null default 0,
  teacher_review_status public.review_status not null default 'pending',
  teacher_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.exam_monitoring_settings (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references public.assignments (id) on delete cascade,
  tab_monitoring_enabled boolean not null default true,
  camera_monitoring_enabled boolean not null default true,
  gaze_detection_enabled boolean not null default true,
  ai_analysis_enabled boolean not null default true,
  similarity_detection_enabled boolean not null default true,
  max_tab_switches int not null default 5,
  tab_warning_threshold int not null default 1,
  tab_suspicious_threshold int not null default 3,
  tab_critical_threshold int not null default 5,
  gaze_alert_duration int not null default 8,
  face_missing_tolerance_seconds int not null default 5,
  camera_alert_threshold int not null default 5,
  similarity_alert_threshold numeric(5, 4) not null default 0.8000,
  ai_suspicion_threshold numeric(5, 2) not null default 70,
  retention_days int not null default 180,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index if not exists idx_profiles_class on public.profiles (class_id);
create index if not exists idx_assignments_teacher on public.assignments (teacher_id);
create index if not exists idx_assignments_class on public.assignments (class_id);
create index if not exists idx_exercises_assignment on public.exercises (assignment_id, position);
create index if not exists idx_submissions_assignment on public.submissions (assignment_id);
create index if not exists idx_submissions_student on public.submissions (student_id);
create index if not exists idx_code_versions_submission on public.code_versions (submission_id, version_number);
create index if not exists idx_exam_sessions_student on public.exam_sessions (student_id);
create index if not exists idx_exam_sessions_assignment on public.exam_sessions (assignment_id);
create index if not exists idx_exam_sessions_status on public.exam_sessions (status);
create index if not exists idx_cheat_events_session on public.cheat_events (session_id, event_timestamp);
create index if not exists idx_cheat_events_student on public.cheat_events (student_id);
create index if not exists idx_cheat_events_type on public.cheat_events (event_type);
create index if not exists idx_similarity_submission on public.code_similarity_reports (submission_id);
create index if not exists idx_similarity_compared on public.code_similarity_reports (compared_submission_id);
create unique index if not exists uq_similarity_pair on public.code_similarity_reports (submission_id, compared_submission_id);
create index if not exists idx_ai_reports_submission on public.ai_detection_reports (submission_id);
create index if not exists idx_integrity_student on public.exam_integrity_reports (student_id);
create index if not exists idx_integrity_risk on public.exam_integrity_reports (risk_level);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer avoids recursive RLS lookups)
-- ---------------------------------------------------------------------------
create or replace function public.current_role_name()
returns public.user_role
language sql stable security definer set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_teacher_of_assignment(p_assignment uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.assignments a
    where a.id = p_assignment and a.teacher_id = auth.uid()
  );
$$;

create or replace function public.is_teacher_of_session(p_session uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.exam_sessions s
    join public.assignments a on a.id = s.assignment_id
    where s.id = p_session and a.teacher_id = auth.uid()
  );
$$;

create or replace function public.is_teacher_of_submission(p_submission uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.submissions s
    join public.assignments a on a.id = s.assignment_id
    where s.id = p_submission and a.teacher_id = auth.uid()
  );
$$;

create or replace function public.student_can_access_assignment(p_assignment uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.assignments a
    join public.profiles p on p.class_id = a.class_id
    where a.id = p_assignment and p.id = auth.uid()
  );
$$;

-- Keep profile rows in sync with auth.users
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case
      when new.raw_user_meta_data ->> 'role' = 'teacher' then 'teacher'::public.user_role
      else 'student'::public.user_role
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Backfill profiles for accounts created before this migration.
insert into public.profiles (id, full_name, role)
select
  u.id,
  coalesce(u.raw_user_meta_data ->> 'full_name', ''),
  case
    when u.raw_user_meta_data ->> 'role' = 'teacher' then 'teacher'::public.user_role
    else 'student'::public.user_role
  end
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.classes enable row level security;
alter table public.profiles enable row level security;
alter table public.assignments enable row level security;
alter table public.exercises enable row level security;
alter table public.submissions enable row level security;
alter table public.code_versions enable row level security;
alter table public.exam_sessions enable row level security;
alter table public.cheat_events enable row level security;
alter table public.code_similarity_reports enable row level security;
alter table public.ai_detection_reports enable row level security;
alter table public.exam_integrity_reports enable row level security;
alter table public.exam_monitoring_settings enable row level security;

-- classes
drop policy if exists classes_select on public.classes;
create policy classes_select on public.classes for select to authenticated
using (teacher_id = auth.uid() or id in (select class_id from public.profiles where id = auth.uid()));
drop policy if exists classes_manage on public.classes;
create policy classes_manage on public.classes for all to authenticated
using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- profiles
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated
using (
  id = auth.uid()
  or public.current_role_name() = 'teacher'
);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

-- assignments
drop policy if exists assignments_select on public.assignments;
create policy assignments_select on public.assignments for select to authenticated
using (teacher_id = auth.uid() or public.student_can_access_assignment(id));
drop policy if exists assignments_manage on public.assignments;
create policy assignments_manage on public.assignments for all to authenticated
using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- exercises: students read exercises of accessible assignments, teachers manage theirs
drop policy if exists exercises_select on public.exercises;
create policy exercises_select on public.exercises for select to authenticated
using (public.student_can_access_assignment(assignment_id) or public.is_teacher_of_assignment(assignment_id));
drop policy if exists exercises_manage on public.exercises;
create policy exercises_manage on public.exercises for all to authenticated
using (public.is_teacher_of_assignment(assignment_id))
with check (public.is_teacher_of_assignment(assignment_id));

-- submissions: students read/write their own, teachers read their assignments
drop policy if exists submissions_select on public.submissions;
create policy submissions_select on public.submissions for select to authenticated
using (student_id = auth.uid() or public.is_teacher_of_assignment(assignment_id));
drop policy if exists submissions_insert on public.submissions;
create policy submissions_insert on public.submissions for insert to authenticated
with check (student_id = auth.uid() and public.student_can_access_assignment(assignment_id));
drop policy if exists submissions_update_own on public.submissions;
create policy submissions_update_own on public.submissions for update to authenticated
using (student_id = auth.uid()) with check (student_id = auth.uid());

-- code_versions: append-only for students
drop policy if exists code_versions_select on public.code_versions;
create policy code_versions_select on public.code_versions for select to authenticated
using (
  exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = auth.uid())
  or public.is_teacher_of_submission(submission_id)
);
drop policy if exists code_versions_insert on public.code_versions;
create policy code_versions_insert on public.code_versions for insert to authenticated
with check (
  exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = auth.uid())
);

-- exam_sessions
drop policy if exists sessions_select on public.exam_sessions;
create policy sessions_select on public.exam_sessions for select to authenticated
using (student_id = auth.uid() or public.is_teacher_of_assignment(assignment_id));
drop policy if exists sessions_insert on public.exam_sessions;
create policy sessions_insert on public.exam_sessions for insert to authenticated
with check (student_id = auth.uid() and public.student_can_access_assignment(assignment_id));
drop policy if exists sessions_update_own on public.exam_sessions;
create policy sessions_update_own on public.exam_sessions for update to authenticated
using (student_id = auth.uid()) with check (student_id = auth.uid());

-- cheat_events: append-only, never update/delete for students
drop policy if exists cheat_events_select on public.cheat_events;
create policy cheat_events_select on public.cheat_events for select to authenticated
using (student_id = auth.uid() or public.is_teacher_of_session(session_id));
drop policy if exists cheat_events_insert on public.cheat_events;
create policy cheat_events_insert on public.cheat_events for insert to authenticated
with check (
  student_id = auth.uid()
  and exists (
    select 1 from public.exam_sessions s
    where s.id = session_id and s.student_id = auth.uid()
  )
);
-- Deliberately no UPDATE / DELETE policies for students or teachers.

-- code_similarity_reports: read-only for clients
drop policy if exists similarity_select on public.code_similarity_reports;
create policy similarity_select on public.code_similarity_reports for select to authenticated
using (
  public.is_teacher_of_submission(submission_id)
  or exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = auth.uid())
);
-- No client INSERT / UPDATE / DELETE: only service role / edge functions.

-- ai_detection_reports: read-only for clients
drop policy if exists ai_reports_select on public.ai_detection_reports;
create policy ai_reports_select on public.ai_detection_reports for select to authenticated
using (
  public.is_teacher_of_submission(submission_id)
  or exists (select 1 from public.submissions s where s.id = submission_id and s.student_id = auth.uid())
);

-- exam_integrity_reports: students read own, teachers read their assignments and review
drop policy if exists integrity_select on public.exam_integrity_reports;
create policy integrity_select on public.exam_integrity_reports for select to authenticated
using (student_id = auth.uid() or public.is_teacher_of_session(session_id));
drop policy if exists integrity_teacher_review on public.exam_integrity_reports;
create policy integrity_teacher_review on public.exam_integrity_reports for update to authenticated
using (public.is_teacher_of_session(session_id))
with check (public.is_teacher_of_session(session_id));
-- No client INSERT / DELETE: computed server-side.

-- exam_monitoring_settings
drop policy if exists settings_select on public.exam_monitoring_settings;
create policy settings_select on public.exam_monitoring_settings for select to authenticated
using (
  public.is_teacher_of_assignment(assignment_id)
  or public.student_can_access_assignment(assignment_id)
);
drop policy if exists settings_manage on public.exam_monitoring_settings;
create policy settings_manage on public.exam_monitoring_settings for all to authenticated
using (public.is_teacher_of_assignment(assignment_id))
with check (public.is_teacher_of_assignment(assignment_id));

-- ---------------------------------------------------------------------------
-- Grants (RLS still applies)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Prevent privilege escalation: authenticated users may only edit their name.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Retention helper (call from a scheduled job / edge function)
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_monitoring_data()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  removed integer := 0;
begin
  with expired as (
    delete from public.exam_sessions s
    using public.assignments a, public.exam_monitoring_settings m
    where s.assignment_id = a.id
      and m.assignment_id = a.id
      and s.created_at < now() - make_interval(days => m.retention_days)
    returning 1
  )
  select count(*) into removed from expired;
  return removed;
end;
$$;
