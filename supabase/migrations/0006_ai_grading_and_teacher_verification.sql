-- ============================================================================
-- Attribution de la note par l'IA + double vérification par l'enseignant
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
-- ============================================================================

alter table public.submissions
  add column if not exists ai_grade_score numeric(6, 2),
  add column if not exists ai_grade_feedback text,
  add column if not exists ai_graded_at timestamptz,
  add column if not exists teacher_grade_status text not null default 'pending',
  add column if not exists teacher_grade_comment text,
  add column if not exists teacher_verified_at timestamptz;

do $$
begin
  alter table public.submissions
    add constraint submissions_teacher_grade_status_check
    check (teacher_grade_status in ('pending', 'accepted', 'modified'));
exception
  when duplicate_object then null;
end $$;

-- Rétrocompatibilité : si une note existait déjà, la conserver comme note IA initiale.
update public.submissions
set ai_grade_score = grade_score,
    ai_graded_at = coalesce(ai_graded_at, updated_at)
where grade_score is not null
  and ai_grade_score is null;

