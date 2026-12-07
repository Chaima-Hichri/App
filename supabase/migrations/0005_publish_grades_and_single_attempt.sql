-- ============================================================================
-- Publication des notes par l'enseignant + passage unique + note enseignant
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
-- ============================================================================

alter table public.assignments
  add column if not exists grades_published boolean not null default false,
  add column if not exists grades_published_at timestamptz;

create or replace function public.student_has_finished_assignment(p_assignment uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1
    from public.exam_sessions s
    where s.assignment_id = p_assignment
      and s.student_id = auth.uid()
      and s.status in ('submitted', 'terminated')
  );
$$;

-- Un étudiant ne peut pas ouvrir une nouvelle session ni modifier une session déjà terminée/soumise.
drop policy if exists sessions_insert on public.exam_sessions;
create policy sessions_insert on public.exam_sessions for insert to authenticated
with check (
  student_id = auth.uid()
  and public.student_can_access_assignment(assignment_id)
  and not public.student_has_finished_assignment(assignment_id)
);

drop policy if exists sessions_update_own on public.exam_sessions;
create policy sessions_update_own on public.exam_sessions for update to authenticated
using (student_id = auth.uid() and status = 'in_progress')
with check (student_id = auth.uid());

-- Un étudiant ne peut pas créer ou modifier de soumission après soumission/interruption.
drop policy if exists submissions_insert on public.submissions;
create policy submissions_insert on public.submissions for insert to authenticated
with check (
  student_id = auth.uid()
  and public.student_can_access_assignment(assignment_id)
  and not public.student_has_finished_assignment(assignment_id)
);

drop policy if exists submissions_update_own on public.submissions;
create policy submissions_update_own on public.submissions for update to authenticated
using (student_id = auth.uid() and not public.student_has_finished_assignment(assignment_id))
with check (student_id = auth.uid() and not public.student_has_finished_assignment(assignment_id));

-- L'enseignant peut noter ou ajuster la note sur 20 d'une soumission de son évaluation.
drop policy if exists submissions_teacher_update on public.submissions;
create policy submissions_teacher_update on public.submissions for update to authenticated
using (public.is_teacher_of_assignment(assignment_id))
with check (public.is_teacher_of_assignment(assignment_id));

