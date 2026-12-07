"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  Ban,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
} from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { StatCard } from "@/components/ui";
import {
  fetchStudentAssignmentOutcomes,
  fetchStudentAssignments,
  type StudentAssignmentOutcome,
} from "@/lib/data";
import { assignmentTypeLabel } from "@/lib/format";
import type { Assignment } from "@/types/integrity";

function StudentGradesContent() {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, StudentAssignmentOutcome>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedAssignments, loadedOutcomes] = await Promise.all([
        fetchStudentAssignments(),
        fetchStudentAssignmentOutcomes(),
      ]);
      if (!cancelled) {
        setAssignments(loadedAssignments);
        setOutcomes(loadedOutcomes);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => {
    const publishedGrades: number[] = [];
    let pendingPublication = 0;

    for (const assignment of assignments) {
      const outcome = outcomes[assignment.id];
      if (!outcome?.completed) continue;
      if (assignment.grades_published) {
        if (outcome.gradeScore !== null) publishedGrades.push(outcome.gradeScore);
      } else {
        pendingPublication += 1;
      }
    }

    const average =
      publishedGrades.length > 0
        ? Math.round(
            (publishedGrades.reduce((sum, score) => sum + score, 0) / publishedGrades.length) * 100,
          ) / 100
        : null;

    return {
      publishedCount: publishedGrades.length,
      pendingPublication,
      average,
    };
  }, [assignments, outcomes]);

  return (
    <div className="space-y-6">
      <header className="card overflow-hidden">
        <div className="border-b border-[#e4e4e7] bg-gradient-to-r from-esprit-red/15 to-transparent px-6 py-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-esprit-ink">
            <Award className="h-4 w-4 text-esprit-red" />
            Espace étudiant
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Mes notes</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#6b7280]">
            Vos notes sur 20 apparaissent ici uniquement lorsque votre enseignant les a publiées.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-3 sm:px-6 sm:py-5">
          <StatCard label="Notes publiées" value={stats.publishedCount} tone="success" />
          <StatCard
            label="Moyenne publiée"
            value={stats.average !== null ? `${stats.average} / 20` : "— / 20"}
          />
          <div className="col-span-2 sm:col-span-1">
            <StatCard
              label="En attente de publication"
              value={stats.pendingPublication}
              tone={stats.pendingPublication > 0 ? "warning" : "default"}
            />
          </div>
        </div>
      </header>

      <section className="card overflow-hidden">
        <div className="border-b border-[#e4e4e7] px-5 py-4">
          <h2 className="text-sm font-semibold">Résultats par évaluation</h2>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-[#6b7280]">
            <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
            Chargement de vos notes…
          </div>
        ) : assignments.length === 0 ? (
          <p className="p-10 text-center text-sm text-[#6b7280]">
            Aucune évaluation assignée pour le moment.
          </p>
        ) : (
          <>
            <div className="divide-y divide-[#f1f2f4] sm:hidden">
              {assignments.map((assignment) => {
                const outcome = outcomes[assignment.id];
                const completed = Boolean(outcome?.completed);
                const cheated = Boolean(outcome?.cheated);
                const published = Boolean(assignment.grades_published);

                return (
                  <div key={assignment.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#18181b]">
                          {assignment.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#6b7280]">
                          {assignmentTypeLabel(assignment.type)} ·{" "}
                          {assignment.language === "cpp" ? "C++" : assignment.language.toUpperCase()} ·{" "}
                          {assignment.duration_minutes} min
                        </p>
                      </div>
                      {cheated ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                          <Ban className="h-3 w-3" />
                          Annulé
                        </span>
                      ) : completed ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          Soumis
                        </span>
                      ) : outcome?.sessionStatus === "in_progress" ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                          <Clock className="h-3 w-3" />
                          En cours
                        </span>
                      ) : (
                        <Link
                          href={`/student/prep/${assignment.id}`}
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-esprit-red hover:underline"
                        >
                          À passer
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      )}
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-[#e4e4e7] bg-[#fafafa] px-3 py-2 text-xs">
                      <span className="text-[#6b7280]">Note finale (/ 20)</span>
                      {!published ? (
                        <span className="inline-flex items-center gap-1 text-[#6b7280]">
                          <Lock className="h-3 w-3" />
                          Non publiée
                        </span>
                      ) : !completed ? (
                        <span className="text-[#9ca3af]">Non passé</span>
                      ) : outcome?.gradeScore !== null && outcome?.gradeScore !== undefined ? (
                        <span
                          className={`font-mono text-sm font-bold ${
                            cheated || outcome.gradeScore === 0
                              ? "text-red-700"
                              : "text-emerald-800"
                          }`}
                        >
                          {outcome.gradeScore} / 20
                        </span>
                      ) : (
                        <span className="text-[#6b7280]">En cours de notation</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#e4e4e7] text-[11px] uppercase tracking-wider text-[#6b7280]">
                  <th className="px-5 py-3 font-semibold">Évaluation</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Statut</th>
                  <th className="px-4 py-3 text-right font-semibold">Note finale (/ 20)</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((assignment) => {
                  const outcome = outcomes[assignment.id];
                  const completed = Boolean(outcome?.completed);
                  const cheated = Boolean(outcome?.cheated);
                  const published = Boolean(assignment.grades_published);

                  return (
                    <tr
                      key={assignment.id}
                      className="border-b border-[#f1f2f4] transition hover:bg-[#fafafa]"
                    >
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#18181b]">{assignment.title}</p>
                        <p className="text-[11px] uppercase text-[#6b7280]">
                          {assignment.language === "cpp" ? "C++" : assignment.language} ·{" "}
                          {assignment.duration_minutes} min
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#52525b]">
                        {assignmentTypeLabel(assignment.type)}
                      </td>
                      <td className="px-4 py-3.5">
                        {cheated ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                            <Ban className="h-3 w-3" />
                            Annulé (triche)
                          </span>
                        ) : completed ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Soumis
                          </span>
                        ) : outcome?.sessionStatus === "in_progress" ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Clock className="h-3 w-3" />
                            En cours
                          </span>
                        ) : (
                          <Link
                            href={`/student/prep/${assignment.id}`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-esprit-red hover:underline"
                          >
                            À passer
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {!published ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e4e7] bg-[#f7f7f8] px-3 py-1 text-[11px] text-[#6b7280]">
                            <Lock className="h-3 w-3" />
                            Non publiée
                          </span>
                        ) : !completed ? (
                          <span className="text-xs text-[#9ca3af]">Non passé</span>
                        ) : outcome?.gradeScore !== null && outcome?.gradeScore !== undefined ? (
                          <span
                            className={`inline-flex rounded-lg px-3 py-1 font-mono text-sm font-bold ${
                              cheated || outcome.gradeScore === 0
                                ? "bg-red-50 text-red-700"
                                : "bg-emerald-50 text-emerald-800"
                            }`}
                          >
                            {outcome.gradeScore} / 20
                          </span>
                        ) : (
                          <span className="text-xs text-[#6b7280]">En cours de notation</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}

export default function StudentGradesPage() {
  return (
    <AuthGuard role="student">
      <StudentGradesContent />
    </AuthGuard>
  );
}
