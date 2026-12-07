-- ============================================================================
-- Suppression du mailing group de classe : l'import des étudiants se fait
-- désormais depuis un fichier CSV.
-- À exécuter dans le SQL Editor de Supabase (ou supabase db push).
-- ============================================================================

alter table public.classes drop column if exists mailing_group;
