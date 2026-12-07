"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Camera,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  FileText,
  Lock,
  MonitorCheck,
  ShieldCheck,
} from "lucide-react";
import { CameraConsentPreview } from "@/components/CameraConsentPreview";
import { AuthGuard } from "@/components/AuthGuard";
import {
  fetchAssignment,
  fetchSettings,
  fetchStudentAssignmentOutcome,
  type StudentAssignmentOutcome,
} from "@/lib/data";
import { assignmentTypeLabel } from "@/lib/format";
import { saveConsent } from "@/lib/consent";
import type {
  Assignment,
  CameraPermissionStatus,
  MonitoringSettings,
} from "@/types/integrity";

function PrepContent() {
  const params = useParams<{ assignmentId: string }>();
  const router = useRouter();
  const assignmentId = params.assignmentId;

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [settings, setSettings] = useState<MonitoringSettings | null>(null);
  const [outcome, setOutcome] = useState<StudentAssignmentOutcome | null>(null);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [cameraConsent, setCameraConsent] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<CameraPermissionStatus>("not_requested");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedAssignment, loadedSettings, loadedOutcome] = await Promise.all([
        fetchAssignment(assignmentId),
        fetchSettings(assignmentId),
        fetchStudentAssignmentOutcome(assignmentId),
      ]);
      if (!cancelled) {
        setAssignment(loadedAssignment);
        setSettings(loadedSettings);
        setOutcome(loadedOutcome);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [assignmentId]);

  const cameraRequired = Boolean(settings?.camera_monitoring_enabled);
  const cameraReady = !cameraRequired || (cameraConsent && cameraStatus === "granted");

  const canStart = useMemo(
    () => Boolean(assignment && settings && rulesAccepted && cameraReady),
    [assignment, settings, rulesAccepted, cameraReady],
  );

  const start = () => {
    if (!assignment || !settings) return;
    if (!rulesAccepted) {
      setError("Vous devez accepter les règles de l'examen.");
      return;
    }
    if (!cameraReady) {
      setError("Vous devez autoriser et activer votre caméra avant de commencer l'évaluation.");
      return;
    }
    saveConsent(assignmentId, {
      rulesAccepted,
      cameraConsent: cameraRequired ? cameraConsent : false,
      cameraStatus: cameraRequired ? cameraStatus : "not_requested",
      acceptedAt: new Date().toISOString(),
    });
    router.push(`/student/exam/${assignmentId}`);
  };

  if (loading) {
    return <div className="card p-8 text-center text-sm text-[#6b7280]">Chargement de la préparation…</div>;
  }

  if (!assignment || !settings) {
    return (
      <div className="card p-8 text-center text-sm text-[#6b7280]">
        Cette évaluation est introuvable ou ne vous est pas accessible.
      </div>
    );
  }

  if (outcome?.completed) {
    const published = Boolean(assignment.grades_published);
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div
          className={`card p-8 text-center ${
            outcome.cheated ? "border-red-200 bg-red-50/40" : ""
          }`}
        >
          {outcome.cheated ? (
            <Ban className="mx-auto h-10 w-10 text-red-600" />
          ) : (
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          )}
          <h1 className="mt-3 text-xl font-bold">
            {outcome.cheated
              ? "Session annulée — Tricherie détectée"
              : "Évaluation déjà soumise"}
          </h1>
          <p className="mt-2 text-sm text-[#6b7280]">
            {outcome.cheated
              ? "Un changement d'onglet a été détecté lors de votre passage. Vous ne pouvez pas repasser cette évaluation."
              : "Vous avez déjà soumis votre travail. Chaque étudiant n'a droit qu'à un seul passage."}
          </p>
          <div className="mt-5 rounded-xl border border-[#e4e4e7] bg-white p-4 text-sm">
            {published ? (
              <p className="font-semibold">
                Note finale :{" "}
                <span className="font-mono text-base text-esprit-red">
                  {outcome.gradeScore !== null ? `${outcome.gradeScore} / 20` : "En attente"}
                </span>
              </p>
            ) : (
              <p className="flex items-center justify-center gap-2 text-xs text-[#6b7280]">
                <Lock className="h-4 w-4" />
                La note finale sur 20 n&apos;est pas visible avant sa publication par l&apos;enseignant.
              </p>
            )}
          </div>
          <Link href="/student" className="btn btn-secondary mt-5">
            <ArrowLeft className="h-4 w-4" />
            Retour à l&apos;espace étudiant
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href="/student" className="inline-flex items-center gap-2 text-sm text-[#6b7280] hover:text-[#18181b]">
          <ArrowLeft className="h-4 w-4" />
          Retour à l'espace étudiant
        </Link>
        <span className="rounded-full border border-[#e4e4e7] bg-[#f1f2f4] px-3 py-1 text-xs text-[#6b7280]">
          {assignmentTypeLabel(assignment.type)} · {assignment.duration_minutes} min
        </span>
      </div>

      <header className="card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">
          Page de préparation
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{assignment.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">{assignment.description}</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="card space-y-4 p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <FileText className="h-4 w-4 text-esprit-red" />
            Règles de l'évaluation
          </h2>
          <ul className="space-y-2 text-sm text-[#6b7280]">
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-esprit-ink" />
              Travail strictement individuel, sauf consigne contraire de l'enseignant.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-esprit-ink" />
              Ne pas ouvrir d'autres onglets, applications ou documents non autorisés.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-esprit-ink" />
              Ne pas utiliser d'outil d'IA générative sans autorisation explicite.
            </li>
            <li className="flex gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-esprit-ink" />
              Rester face à la caméra si la surveillance visuelle est activée.
            </li>
          </ul>

          <div className="rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <MonitorCheck className="h-4 w-4 text-esprit-red" />
              Événements enregistrés
            </h3>
            <div className="mt-3 grid gap-2 text-xs text-[#6b7280] sm:grid-cols-2">
              {settings.tab_monitoring_enabled && (
                <>
                  <p>• Changements d'onglet et pertes de focus, avec date et heure.</p>
                  <p>• Durée totale passée hors de la page d'examen.</p>
                </>
              )}
              {settings.camera_monitoring_enabled && (
                <>
                  <p>• Présence du visage et sorties de champ.</p>
                  <p>• Direction du regard et présence de plusieurs visages.</p>
                  <p>• Activation ou désactivation de la caméra.</p>
                </>
              )}
              {settings.similarity_detection_enabled && (
                <p>• Similarité indicative entre votre code et les autres soumissions.</p>
              )}
              {settings.ai_analysis_enabled && (
                <p>• Indices indicatifs d'utilisation d'outils d'IA dans le code.</p>
              )}
              <p>• Temps par exercice, compilations, soumissions et versions du code.</p>
            </div>
          </div>

          <div className="rounded-xl border border-red-200 bg-red-50 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-red-800">
              <AlertTriangle className="h-4 w-4" />
              Règles strictes de passage (passage unique · total sur 20)
            </h3>
            <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-red-900">
              <li>
                • <strong>Passage unique :</strong> une fois votre travail soumis (ou la session
                interrompue), vous ne pourrez plus accéder à nouveau à cette évaluation.
              </li>
              {settings.tab_monitoring_enabled && (
                <li>
                  • <strong>Changement d&apos;onglet = tricherie immédiate :</strong> quitter
                  l&apos;onglet de l&apos;examen entraîne directement l&apos;annulation de la session
                  pour tricherie et l&apos;attribution automatique de la note <strong>0 / 20</strong>.
                </li>
              )}
              <li>
                • <strong>Publication des notes :</strong> votre note finale sur 20 reste masquée
                jusqu&apos;à sa publication par votre enseignant.
              </li>
            </ul>
          </div>
        </section>

        <aside className="space-y-4">
          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Database className="h-4 w-4 text-esprit-ink" />
              Données collectées
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-[#6b7280]">
              <li>• Identifiant de session et horodatages.</li>
              <li>• Événements de surveillance (type, sévérité, confiance, métadonnées).</li>
              <li>• Versions du code et statistiques de travail.</li>
              <li>• Rapports de similarité et indices IA agrégés.</li>
            </ul>
            <div className="mt-4 space-y-2 text-xs text-[#6b7280]">
              <p className="flex items-start gap-2">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Conservation : {settings.retention_days} jours, configurable par l'établissement.
              </p>
              <p className="flex items-start gap-2">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Accès limité à vous, aux enseignants concernés et aux administrateurs autorisés.
              </p>
              <p className="flex items-start gap-2">
                <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Traitement local dans le navigateur ; aucune vidéo conservée par défaut.
              </p>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-esprit-red" />
              Vos droits
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#6b7280]">
              Vous pouvez consulter les événements liés à votre session. Vous ne pouvez ni les
              modifier ni les supprimer. Lorsque la surveillance caméra est activée, la caméra doit
              obligatoirement être allumée pendant toute l&apos;évaluation.
            </p>
          </div>
        </aside>
      </div>

      <section className="card space-y-4 p-5">
        <h2 className="text-base font-semibold">Consentement et autorisations</h2>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
          <input
            type="checkbox"
            checked={rulesAccepted}
            onChange={(event) => setRulesAccepted(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#e30613]"
          />
          <span className="text-sm">
            <span className="font-semibold">J'accepte les règles de l'évaluation.</span>
            <span className="mt-0.5 block text-xs text-[#6b7280]">
              Je comprends que les événements listés ci-dessus seront enregistrés et pourront être
              examinés par mon enseignant.
            </span>
          </span>
        </label>

        {cameraRequired && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
              <input
                type="checkbox"
                checked={cameraConsent}
                onChange={(event) => setCameraConsent(event.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#e30613]"
              />
              <span className="text-sm">
                <span className="flex items-center gap-2 font-semibold">
                  <Camera className="h-4 w-4 text-esprit-ink" />
                  J&apos;autorise l&apos;utilisation obligatoire de ma caméra pendant l&apos;évaluation.
                </span>
                <span className="mt-0.5 block text-xs text-[#6b7280]">
                  Analyse locale du visage et du regard. Aucune reconnaissance faciale, aucune
                  identification, aucune vidéo conservée par défaut.
                </span>
              </span>
            </label>

            <CameraConsentPreview onStatusChange={setCameraStatus} />
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-xs text-[#6b7280]">
            {cameraRequired
              ? cameraStatus === "granted" && cameraConsent
                ? "Caméra activée et autorisée. L'indicateur restera visible pendant l'évaluation."
                : cameraStatus === "granted"
                  ? "Caméra activée. Cochez l'autorisation de la caméra ci-dessus pour continuer."
                  : "Allumez et autorisez obligatoirement votre caméra pour continuer."
              : "Surveillance caméra désactivée pour cette évaluation."}
          </p>
          <button
            type="button"
            className="btn btn-primary w-full sm:w-auto"
            disabled={!canStart}
            onClick={start}
          >
            Commencer l&apos;évaluation
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
}

export default function PrepPage() {
  return (
    <AuthGuard role="student">
      <PrepContent />
    </AuthGuard>
  );
}
