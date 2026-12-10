"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Award,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Save,
  Search,
} from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { GradeVerificationBadge, SectionHeading, StatCard } from "@/components/ui";
import {
  fetchTeacherGradesData,
  publishAssignmentGrades,
  verifyTeacherGrade,
  type TeacherAssignmentGrades,
  type TeacherGradeRow,
} from "@/lib/data";
import { assignmentTypeLabel, formatDateTime } from "@/lib/format";

function TeacherGradesContent() {
  const [groups, setGroups] = useState<TeacherAssignmentGrades[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>("");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [draftGrades, setDraftGrades] = useState<Record<string, string>>({});
  const [savingSubmissionId, setSavingSubmissionId] = useState<string | null>(null);
  const [savedSubmissionId, setSavedSubmissionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await fetchTeacherGradesData();
    setGroups(data);
    setSelectedAssignmentId((prev) =>
      prev && data.some((g) => g.assignment.id === prev) ? prev : data[0]?.assignment.id ?? "",
    );
    const nextDrafts: Record<string, string> = {};
    for (const group of data) {
      for (const row of group.rows) {
        if (row.submissionId && row.gradeScore !== null) {
          nextDrafts[row.submissionId] = String(row.gradeScore);
        }
      }
    }
    setDraftGrades(nextDrafts);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const classOptions = useMemo(() => {
    return [...new Set(groups.map((g) => g.className).filter((name) => name !== "—"))].sort();
  }, [groups]);

  const visibleGroups = useMemo(() => {
    if (classFilter === "all") return groups;
    return groups.filter((g) => g.className === classFilter);
  }, [groups, classFilter]);

  const activeGroup = useMemo(() => {
    return (
      visibleGroups.find((g) => g.assignment.id === selectedAssignmentId) ??
      visibleGroups[0] ??
      null
    );
  }, [visibleGroups, selectedAssignmentId]);

  const filteredRows = useMemo(() => {
    if (!activeGroup) return [];
    const term = search.trim().toLowerCase();
    if (!term) return activeGroup.rows;
    return activeGroup.rows.filter((row) => row.studentName.toLowerCase().includes(term));
  }, [activeGroup, search]);

  const stats = useMemo(() => {
    if (!activeGroup) {
      return {
        total: 0,
        submitted: 0,
        pendingVerification: 0,
        cheated: 0,
        average: null as number | null,
      };
    }
    const rows = activeGroup.rows;
    const submitted = rows.filter(
      (r) => r.sessionStatus === "submitted" || r.sessionStatus === "terminated",
    ).length;
    const pendingVerification = rows.filter(
      (r) => r.submissionId && r.teacherGradeStatus === "pending",
    ).length;
    const cheated = rows.filter((r) => r.cheated).length;
    const graded = rows
      .map((r) => r.gradeScore)
      .filter((score): score is number => score !== null);
    const average =
      graded.length > 0
        ? Math.round((graded.reduce((sum, s) => sum + s, 0) / graded.length) * 100) / 100
        : null;
    return { total: rows.length, submitted, pendingVerification, cheated, average };
  }, [activeGroup]);

  const handleTogglePublish = async (group: TeacherAssignmentGrades) => {
    const nextPublished = !Boolean(group.assignment.grades_published);
    setPublishingId(group.assignment.id);
    setError(null);
    try {
      await publishAssignmentGrades(group.assignment.id, nextPublished);
      setGroups((prev) =>
        prev.map((item) =>
          item.assignment.id === group.assignment.id
            ? {
                ...item,
                assignment: {
                  ...item.assignment,
                  grades_published: nextPublished,
                  grades_published_at: nextPublished ? new Date().toISOString() : null,
                },
              }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modification de publication impossible.");
    } finally {
      setPublishingId(null);
    }
  };

  const handleAcceptAiGrade = async (row: TeacherGradeRow) => {
    if (!row.submissionId || row.aiGradeScore === null) return;
    setSavingSubmissionId(row.submissionId);
    setSavedSubmissionId(null);
    setError(null);
    try {
      await verifyTeacherGrade({
        submissionId: row.submissionId,
        decision: "accepted",
        score: row.aiGradeScore,
      });
      setDraftGrades((prev) => ({
        ...prev,
        [row.submissionId as string]: String(row.aiGradeScore),
      }));
      setGroups((prev) =>
        prev.map((group) => ({
          ...group,
          rows: group.rows.map((item) =>
            item.submissionId === row.submissionId
              ? {
                  ...item,
                  gradeScore: row.aiGradeScore,
                  teacherGradeStatus: "accepted",
                }
              : item,
          ),
        })),
      );
      setSavedSubmissionId(row.submissionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validation impossible.");
    } finally {
      setSavingSubmissionId(null);
    }
  };

  const handleSaveGrade = async (row: TeacherGradeRow) => {
    if (!row.submissionId) return;
    const raw = draftGrades[row.submissionId] ?? "";
    const parsed = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(parsed) || parsed < 0 || parsed > 20) {
      setError(`Note invalide pour ${row.studentName} : saisissez un nombre entre 0 et 20.`);
      return;
    }

    setSavingSubmissionId(row.submissionId);
    setSavedSubmissionId(null);
    setError(null);
    try {
      await verifyTeacherGrade({
        submissionId: row.submissionId,
        decision: "modified",
        score: parsed,
      });
      const rounded = Math.round(parsed * 100) / 100;
      setDraftGrades((prev) => ({ ...prev, [row.submissionId as string]: String(rounded) }));
      setGroups((prev) =>
        prev.map((group) => ({
          ...group,
          rows: group.rows.map((item) =>
            item.submissionId === row.submissionId
              ? {
                  ...item,
                  gradeScore: rounded,
                  teacherGradeStatus: "modified",
                }
              : item,
          ),
        })),
      );
      setSavedSubmissionId(row.submissionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enregistrement de la note impossible.");
    } finally {
      setSavingSubmissionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="card overflow-hidden">
        <div className="border-b border-[#e4e4e7] bg-gradient-to-r from-esprit-red/15 via-transparent to-esprit-ink/10 px-6 py-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-esprit-ink">
            <Award className="h-4 w-4 text-esprit-red" />
            Administration · Notes
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Notes des étudiants par test
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">
            Consultez les notes sur 20 pour chaque évaluation, ajustez une note si nécessaire et
            publiez les résultats aux étudiants lorsque vous êtes prêt.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 py-4 sm:px-6 sm:py-5 lg:grid-cols-4">
          <StatCard label="Étudiants concernés" value={stats.total} />
          <StatCard
            label="À vérifier (IA)"
            value={stats.pendingVerification}
            tone={stats.pendingVerification > 0 ? "warning" : "success"}
            hint={`${stats.submitted} passage(s) terminé(s)`}
          />
          <StatCard
            label="Moyenne du test"
            value={stats.average !== null ? `${stats.average} / 20` : "— / 20"}
          />
          <StatCard
            label="Triche (0 / 20)"
            value={stats.cheated}
            tone={stats.cheated > 0 ? "danger" : "default"}
          />
        </div>
      </header>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {loading ? (
        <div className="card p-10 text-center text-sm text-[#6b7280]">
          <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
          Chargement des notes…
        </div>
      ) : groups.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[#6b7280]">
          Aucun test ou projet créé pour le moment.{" "}
          <Link href="/teacher/assignments" className="font-semibold text-esprit-red hover:underline">
            Créer une évaluation
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <aside className="card h-fit p-4">
            <SectionHeading title="Tests & Projets" />
            {classOptions.length > 0 && (
              <div className="mb-3">
                <label className="label" htmlFor="grades-class-filter">
                  Filtrer par classe
                </label>
                <select
                  id="grades-class-filter"
                  className="input text-xs"
                  value={classFilter}
                  onChange={(event) => setClassFilter(event.target.value)}
                >
                  <option value="all">Toutes les classes</option>
                  {classOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <ul className="max-h-72 space-y-1.5 overflow-y-auto lg:max-h-none">
              {visibleGroups.map((group) => {
                const isActive = activeGroup?.assignment.id === group.assignment.id;
                const published = Boolean(group.assignment.grades_published);
                return (
                  <li key={group.assignment.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedAssignmentId(group.assignment.id)}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                        isActive
                          ? "border-esprit-red/50 bg-red-50/70"
                          : "border-[#e4e4e7] bg-white hover:bg-[#fafafa]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[#18181b]">
                          {group.assignment.title}
                        </p>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            published
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {published ? "Publiées" : "Masquées"}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#6b7280]">
                        {group.className} · {assignmentTypeLabel(group.assignment.type)} ·{" "}
                        {group.rows.length} étudiant(s)
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {activeGroup && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e4e4e7] px-5 py-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    {activeGroup.className} · {assignmentTypeLabel(activeGroup.assignment.type)}
                  </p>
                  <h2 className="mt-0.5 text-lg font-bold tracking-tight">
                    {activeGroup.assignment.title}
                  </h2>
                </div>

                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                  <div className="relative w-full sm:w-56">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6b7280]" />
                    <input
                      className="input pl-9 text-xs"
                      placeholder="Rechercher un étudiant"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTogglePublish(activeGroup)}
                    disabled={publishingId === activeGroup.assignment.id}
                    className={`btn w-full sm:w-auto ${
                      activeGroup.assignment.grades_published ? "btn-secondary" : "btn-primary"
                    }`}
                  >
                    {publishingId === activeGroup.assignment.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : activeGroup.assignment.grades_published ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                    {activeGroup.assignment.grades_published
                      ? "Masquer les notes"
                      : "Publier les notes"}
                  </button>
                </div>
              </div>

              {filteredRows.length === 0 ? (
                <p className="p-10 text-center text-sm text-[#6b7280]">
                  Aucun étudiant pour ce test.
                </p>
              ) : (
                <>
                  <div className="divide-y divide-[#f1f2f4] md:hidden">
                    {filteredRows.map((row) => {
                      const draftValue = row.submissionId
                        ? draftGrades[row.submissionId] ??
                          (row.gradeScore !== null ? String(row.gradeScore) : "")
                        : "";
                      const isSaving = Boolean(
                        row.submissionId && savingSubmissionId === row.submissionId,
                      );
                      const isSaved = Boolean(
                        row.submissionId && savedSubmissionId === row.submissionId,
                      );
                      return (
                        <div key={row.studentId} className="space-y-3 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#18181b]">
                                {row.studentName}
                              </p>
                              <p className="text-[11px] text-[#6b7280]">
                                {row.className}
                                {row.submittedAt ? ` · ${formatDateTime(row.submittedAt)}` : ""}
                              </p>
                            </div>
                            {row.cheated ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                                <Ban className="h-3 w-3" />
                                Triche
                              </span>
                            ) : row.sessionStatus === "submitted" ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                Soumis
                              </span>
                            ) : row.sessionStatus === "in_progress" ? (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                <Clock className="h-3 w-3" />
                                En cours
                              </span>
                            ) : (
                              <span className="inline-flex shrink-0 rounded-full border border-[#e4e4e7] bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#6b7280]">
                                Non passé
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e4e4e7] bg-[#fafafa] px-3 py-2 text-xs">
                            <span>
                              Note IA :{" "}
                              <strong className="font-mono">
                                {row.aiGradeScore !== null ? `${row.aiGradeScore} / ${row.gradeMax}` : "—"}
                              </strong>
                            </span>
                            {row.submissionId && (
                              <GradeVerificationBadge status={row.teacherGradeStatus} />
                            )}
                          </div>

                          {row.submissionId && (
                            <div className="flex flex-wrap items-center gap-2">
                              {row.aiGradeScore !== null &&
                                row.teacherGradeStatus !== "accepted" && (
                                  <button
                                    type="button"
                                    onClick={() => void handleAcceptAiGrade(row)}
                                    disabled={isSaving}
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    Accepter IA
                                  </button>
                                )}
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={20}
                                  step={0.25}
                                  value={draftValue}
                                  onChange={(event) =>
                                    setDraftGrades((prev) => ({
                                      ...prev,
                                      [row.submissionId as string]: event.target.value,
                                    }))
                                  }
                                  className="input w-20 py-1.5 font-mono text-xs"
                                  placeholder="0-20"
                                />
                                <span className="text-xs font-semibold text-[#6b7280]">/ 20</span>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveGrade(row)}
                                  disabled={isSaving}
                                  className="rounded-lg border border-[#e4e4e7] p-2 text-[#3f3f46]"
                                  title="Enregistrer la note modifiée"
                                >
                                  {isSaving ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : isSaved ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Save className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}

                          {row.sessionId && (
                            <Link
                              href={`/teacher/sessions/${row.sessionId}`}
                              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[#e4e4e7] px-3 py-2 text-xs font-semibold text-[#3f3f46]"
                            >
                              Vérifier le travail
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[920px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#e4e4e7] text-[11px] uppercase tracking-wider text-[#6b7280]">
                        <th className="px-5 py-3 font-semibold">Étudiant</th>
                        <th className="px-4 py-3 font-semibold">Statut</th>
                        <th className="px-4 py-3 font-semibold">Note IA</th>
                        <th className="px-4 py-3 font-semibold">Vérification</th>
                        <th className="px-4 py-3 font-semibold">Note finale (/ 20)</th>
                        <th className="px-4 py-3 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row) => {
                        const draftValue = row.submissionId
                          ? draftGrades[row.submissionId] ??
                            (row.gradeScore !== null ? String(row.gradeScore) : "")
                          : "";
                        const isSaving = Boolean(
                          row.submissionId && savingSubmissionId === row.submissionId,
                        );
                        const isSaved = Boolean(
                          row.submissionId && savedSubmissionId === row.submissionId,
                        );
                        return (
                          <tr
                            key={row.studentId}
                            className="border-b border-[#f1f2f4] transition hover:bg-[#fafafa]"
                          >
                            <td className="px-5 py-3">
                              <p className="font-semibold text-[#18181b]">{row.studentName}</p>
                              <p className="text-[11px] text-[#6b7280]">
                                {row.className}
                                {row.submittedAt ? ` · ${formatDateTime(row.submittedAt)}` : ""}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              {row.cheated ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
                                  <Ban className="h-3 w-3" />
                                  Triche (onglet)
                                </span>
                              ) : row.sessionStatus === "submitted" ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Soumis
                                </span>
                              ) : row.sessionStatus === "in_progress" ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                  <Clock className="h-3 w-3" />
                                  En cours
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full border border-[#e4e4e7] bg-[#f4f4f5] px-2.5 py-0.5 text-[11px] font-medium text-[#6b7280]">
                                  Non passé
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span className="font-mono text-xs font-semibold text-[#18181b]">
                                {row.aiGradeScore !== null ? `${row.aiGradeScore} / ${row.gradeMax}` : "—"}
                              </span>
                              {row.totalTests !== null && row.passedTests !== null && (
                                <p className="text-[10px] text-[#6b7280]">
                                  {row.passedTests}/{row.totalTests} tests
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {row.submissionId ? (
                                <GradeVerificationBadge status={row.teacherGradeStatus} />
                              ) : (
                                <span className="text-xs text-[#9ca3af]">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {row.submissionId ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {row.aiGradeScore !== null &&
                                    row.teacherGradeStatus !== "accepted" && (
                                      <button
                                        type="button"
                                        onClick={() => void handleAcceptAiGrade(row)}
                                        disabled={isSaving}
                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100"
                                        title="Accepter la note attribuée par l'IA"
                                      >
                                        <Check className="h-3 w-3" />
                                        Accepter IA
                                      </button>
                                    )}
                                  <input
                                    type="number"
                                    min={0}
                                    max={20}
                                    step={0.25}
                                    value={draftValue}
                                    onChange={(event) =>
                                      setDraftGrades((prev) => ({
                                        ...prev,
                                        [row.submissionId as string]: event.target.value,
                                      }))
                                    }
                                    className="input w-20 py-1 text-xs font-mono"
                                    placeholder="0-20"
                                  />
                                  <span className="text-xs font-semibold text-[#6b7280]">/ 20</span>
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveGrade(row)}
                                    disabled={isSaving}
                                    className="rounded-lg border border-[#e4e4e7] p-1.5 text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                                    title="Enregistrer la note modifiée"
                                  >
                                    {isSaving ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : isSaved ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Save className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-xs text-[#9ca3af]">— / 20</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {row.sessionId ? (
                                <Link
                                  href={`/teacher/sessions/${row.sessionId}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                                >
                                  Vérifier le travail
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </Link>
                              ) : (
                                <span className="text-[11px] text-[#9ca3af]">Aucune session</span>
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
          )}
        </div>
      )}
    </div>
  );
}

export default function TeacherGradesPage() {
  return (
    <AuthGuard role="teacher">
      <TeacherGradesContent />
    </AuthGuard>
  );
}

