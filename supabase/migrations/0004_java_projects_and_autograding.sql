-- ============================================================================
-- Projets Java importés en ZIP + correction automatique
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
-- ============================================================================

alter table public.assignments
  add column if not exists project_files jsonb not null default '[]'::jsonb,
  add column if not exists test_cases jsonb not null default '[]'::jsonb;

alter table public.submissions
  add column if not exists files jsonb not null default '{}'::jsonb,
  add column if not exists grade_score numeric(6, 2),
  add column if not exists grade_max numeric(6, 2),
  add column if not exists grade_report jsonb;

