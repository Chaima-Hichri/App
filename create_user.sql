-- Création d'un compte enseignant/admin
-- À exécuter dans le SQL Editor de Supabase.
-- Changez l'email, le mot de passe et le nom avant d'exécuter.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values (
  '00000000-0000-0000-0000-000000000000',
  gen_random_uuid(),
  'authenticated',
  'authenticated',
  'admin@esprit.tn',
  crypt('ChangezMoi123!', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"role":"teacher","full_name":"Admin"}'::jsonb,
  now(), now(),
  '', '', '', ''
);

-- Identité email (nécessaire pour la connexion)
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email),
       'email', now(), now(), now()
from auth.users u
where u.email = 'admin@esprit.tn'
  and not exists (select 1 from auth.identities i where i.user_id = u.id);
