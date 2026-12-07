-- ============================================================================
-- Classes : mailing group + affectations de type "projet"
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
-- ============================================================================

-- Adresse / liste du mailing group de la classe (référence saisie par l'enseignant)
alter table public.classes
  add column if not exists mailing_group text not null default '';

-- Nouveau type d'affectation : projet
alter type public.assignment_type add value if not exists 'project';
