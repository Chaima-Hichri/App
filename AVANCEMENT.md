# Avancement du projet App-Esprit

> Module 9 · Anti-Cheat / Intégrité académique
> Dernière mise à jour : 05/12/2026

## Vue d'ensemble

Application web Next.js (App Router) permettant de surveiller des examens de programmation :
suivi des onglets, caméra, comportement, similarité de code et détection d'usage d'IA.
Les alertes sont **indicatives** : aucune sanction automatique, chaque cas est revu par un enseignant.

## Stack technique

| Élément | Choix |
| --- | --- |
| Framework | Next.js 15 · React 19 · TypeScript |
| Styles | Tailwind CSS 3 |
| Base de données / Auth | Supabase (PostgreSQL + RLS + Edge Functions) |
| Éditeur de code | Monaco Editor |
| Détection caméra | MediaPipe Tasks Vision |
| Analyse de code | acorn / acorn-walk |
| Icônes | lucide-react |

## Fait

### 1. Infrastructure & authentification
- [x] Client Supabase navigateur (`src/lib/supabase/client.ts`)
- [x] Contexte d'authentification + garde d'accès (`AuthProvider`, `AuthGuard`)
- [x] Page de connexion avec redirection selon le rôle (enseignant / étudiant)
- [x] Réinitialisation de mot de passe par email
- [x] Coquille d'application et composants UI communs (`AppShell`, `ui.tsx`)

### 2. Base de données (`supabase/migrations/0001_integrity_module.sql`)
- [x] Enums métier (rôles, types d'événements, sévérité, niveau de risque, statut de revue…)
- [x] Tables : `profiles`, `classes`, `assignments`, `exercises`, `submissions`, `code_versions`,
      `exam_sessions`, `cheat_events`, `code_similarity_reports`, `ai_detection_reports`,
      `exam_integrity_reports`, `exam_monitoring_settings`
- [x] Index sur les clés étrangères et colonnes de filtrage fréquentes
- [x] Row Level Security complète (enseignant / étudiant), `cheat_events` en append-only
- [x] Trigger de création automatique des profils à l'inscription
- [x] Fonction de purge des données de surveillance selon la rétention

### 3. Espace enseignant
- [x] Tableau de bord des sessions surveillées avec filtres (classe, affectation, étudiant, risque) — `src/app/teacher/page.tsx`
- [x] Détail d'une session : chronologie des événements, rapport de similarité, rapport IA, niveau de risque
- [x] Revue d'une session avec statut et commentaire enseignant
- [x] Paramétrage de la surveillance par affectation (seuils, rétention, activation des modules)

### 4. Espace étudiant
- [x] Liste des affectations disponibles
- [x] Page de préparation avec consentement caméra / aperçu
- [x] Page d'examen : éditeur Monaco, suivi du temps, compilation, soumission
- [x] Enregistrement des sessions et des événements en base

### 5. Surveillance côté client (hooks)
- [x] Suivi des onglets / perte de focus (`useTabMonitoring`)
- [x] Suivi caméra et visage via MediaPipe (`useCameraMonitoring`)
- [x] Suivi comportemental (`useBehaviorTracking`)
- [x] Orchestration globale de la surveillance (`useExamMonitoring`)

### 6. Analyse du code
- [x] Tokenisation et normalisation du code (`src/lib/analysis/tokenize.ts`)
- [x] Similarité entre soumissions (`similarity.ts`)
- [x] Analyse syntaxique JavaScript (`ast.ts`)
- [x] Heuristiques de détection d'IA (`ai.ts`)
- [x] Calcul du score et du niveau de risque (`risk.ts`)

### 7. Edge Functions Supabase
- [x] `analyze-code` : calcul similarité + indice IA d'une soumission
- [x] `compile-code` : compilation / exécution du code
- [x] `purge-monitoring-data` : suppression des données expirées

## En cours / à faire

- [ ] **Tests automatisés** (aucun test unitaire ou e2e à ce jour)
- [ ] **Sécurité des secrets** : `.env.example` contient une vraie clé `SUPABASE_SERVICE_ROLE_KEY` ;
      la retirer et la remplacer par une valeur factice, puis renouveler la clé côté Supabase
- [ ] Initialisation du dépôt Git (le dossier n'est pas encore versionné)
- [ ] Rédaction d'un `README` d'installation (variables d'environnement, migration, déploiement des functions)
- [ ] Planification du job de purge (cron / pg_cron)
- [ ] Exécution réelle du code : dépend du déploiement du service de compilation
      (repli local en vérification syntaxique côté client)
- [ ] Écrans d'administration pour la création des classes / affectations / exercices

## Commandes utiles

```bash
npm run dev        # démarrage en développement
npm run build      # build de production
npm run lint       # ESLint
npm run typecheck  # vérification TypeScript
```

## Organisation du dépôt

```
src/
  app/        pages (login, teacher/, student/)
  components/ composants UI partagés
  hooks/      surveillance (onglets, caméra, comportement)
  lib/        accès données Supabase et analyse de code
  types/      types TypeScript du domaine
supabase/
  migrations/ schéma + RLS
  functions/  edge functions (analyse, compilation, purge)
public/       assets (logo ESPRIT)
```
