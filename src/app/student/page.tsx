"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Ban,
  BookOpen,
  Camera,
  CheckCircle2,
  Clock,
  Code2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import {
  fetchCurrentProfile,
  fetchSettings,
  fetchStudentAssignmentOutcomes,
  fetchStudentAssignments,
  type StudentAssignmentOutcome,
} from "@/lib/data";
import { assignmentTypeLabel } from "@/lib/format";
import { AuthGuard } from "@/components/AuthGuard";
import type { Assignment, MonitoringSettings, Profile } from "@/types/integrity";

interface AssignmentWithSettings {
  assignment: Assignment;
  settings: MonitoringSettings;
  outcome?: StudentAssignmentOutcome;
}

function StudentContent() {
  const [items, setItems] = useState<AssignmentWithSettings[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [assignments, currentProfile, outcomes] = await Promise.all([
        fetchStudentAssignments(),
        fetchCurrentProfile(),
        fetchStudentAssignmentOutcomes(),
      ]);
      const withSettings = await Promise.all(
        assignments.map(async (assignment) => ({
          assignment,
          settings: await fetchSettings(assignment.id),
          outcome: outcomes[assignment.id],
        })),
      );
      if (!cancelled) {
        setItems(withSettings);
        setProfile(currentProfile);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-8">
      <section className="card overflow-hidden">
        <div className="bg-gradient-to-r from-esprit-red/15 to-transparent px-6 py-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">
            Espace étudiant
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Bonjour {profile?.full_name || "Étudiant"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6b7280]">
            Avant chaque examen surveillé, une page de préparation vous explique les règles, les
            événements enregistrés et l'utilisation de la caméra. Votre consentement explicite est
            toujours demandé.
          </p>
        </div>
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Examens et TD à venir</h2>
            <p className="mt-1 text-sm text-[#6b7280]">
              Ouvrez la page de préparation pour consulter les règles et donner votre consentement.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="card p-8 text-center text-sm text-[#6b7280]">Chargement des évaluations…</div>
        ) : items.length === 0 ? (
          <div className="card p-8 text-center text-sm text-[#6b7280]">
            Aucune évaluation ne vous est assignée pour le moment.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {items.map(({ assignment, settings, outcome }) => {
              const completed = Boolean(outcome?.completed);
              const cheated = Boolean(outcome?.cheated);
              const published = Boolean(assignment.grades_published);
              return (
              <article key={assignment.id} className="card card-hover flex flex-col p-5 transition">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-esprit-red/15 text-esprit-red">
                      <BookOpen className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                        {assignmentTypeLabel(assignment.type)}
                      </p>
                      <h3 className="truncate text-sm font-semibold">{assignment.title}</h3>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {completed && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          cheated
                            ? "border-red-200 bg-red-50 text-red-700"
                            : "border-emerald-200 bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {cheated ? (
                          <>
                            <Ban className="h-3 w-3" />
                            Annulé (triche)
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            Soumis
                          </>
                        )}
                      </span>
                    )}
                    <span className="rounded-full border border-[#e4e4e7] bg-[#f1f2f4] px-2.5 py-1 text-[11px] font-semibold text-[#6b7280]">
                      {assignment.language === "cpp" ? "C++" : assignment.language.toUpperCase()}
                    </span>
                  </div>
                </div>

                <p className="mt-3 line-clamp-2 text-sm text-[#6b7280]">{assignment.description}</p>

                <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#e4e4e7] px-2 py-1 text-[#6b7280]">
                    <Clock className="h-3 w-3" /> {assignment.duration_minutes} min
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#e4e4e7] px-2 py-1 text-[#6b7280]">
                    <Code2 className="h-3 w-3" /> {assignment.type === "project" ? "Projet" : assignment.type === "exam" ? "Surveillé" : "TD"}
                  </span>
                  {settings.tab_monitoring_enabled && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-esprit-red/30 bg-esprit-red/10 px-2 py-1 text-esprit-red">
                      <ShieldCheck className="h-3 w-3" /> Onglets (0/20 si sortie)
                    </span>
                  )}
                  {settings.camera_monitoring_enabled && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-esprit-ink/30 bg-esprit-ink/10 px-2 py-1 text-esprit-ink">
                      <Camera className="h-3 w-3" /> Caméra
                    </span>
                  )}
                </div>

                {completed && (
                  <div
                    className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
                      published
                        ? cheated
                          ? "border-red-200 bg-red-50 text-red-800"
                          : "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-[#e4e4e7] bg-[#f7f7f8] text-[#52525b]"
                    }`}
                  >
                    {published ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {cheated
                            ? "Note finale (changement d'onglet détecté)"
                            : "Note finale publiée"}
                        </span>
                        <span className="font-mono text-sm font-bold">
                          {outcome?.gradeScore !== null && outcome?.gradeScore !== undefined
                            ? `${outcome.gradeScore} / 20`
                            : "En cours"}
                        </span>
                      </div>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        Note finale masquée — visible après publication par l&apos;enseignant.
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[#6b7280]">
                    Passage unique · Total / 20
                  </span>
                  {completed ? (
                    <span className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5] px-3 py-2 text-xs font-semibold text-[#6b7280] sm:w-auto">
                      <Lock className="h-3.5 w-3.5" />
                      Passage effectué
                    </span>
                  ) : (
                    <Link href={`/student/prep/${assignment.id}`} className="btn btn-primary w-full sm:w-auto">
                      Se préparer
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function StudentPage() {
  return (
    <AuthGuard role="student">
      <StudentContent />
    </AuthGuard>
  );
}
