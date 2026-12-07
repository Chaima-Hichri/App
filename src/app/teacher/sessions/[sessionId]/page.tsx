"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Bot,
  BrainCircuit,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Eye,
  EyeOff,
  FileCode2,
  Fingerprint,
  Loader2,
  MessageSquare,
  MonitorCheck,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from "lucide-react";
import { CodeEditor } from "@/components/CodeEditor";
import {
  compileCode,
  compileJavaProject,
  fetchExercises,
  fetchSessionDetail,
  fetchSettings,
  gradeSubmissionWithAi,
  publishAssignmentGrades,
  saveAiGradeForSubmission,
  saveTeacherReview,
  verifyTeacherGrade,
  type StudentExercise,
} from "@/lib/data";
import { detectMainClasses } from "@/lib/java/zipProject";
import type { ProjectFile, SessionDetail } from "@/types/integrity";
import { assessRisk, RISK_META } from "@/lib/analysis/risk";
import { AuthGuard } from "@/components/AuthGuard";
import {
  GradeVerificationBadge,
  RiskBadge,
  ReviewBadge,
  SeverityBadge,
  StatCard,
} from "@/components/ui";
import { formatClock, formatDateTime, formatDuration, assignmentTypeLabel } from "@/lib/format";
import type { MonitoringSettings, ReviewStatus } from "@/types/integrity";

function TeacherSessionDetailContent() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;

  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [settings, setSettings] = useState<MonitoringSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus>("pending");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [gradeInput, setGradeInput] = useState("");
  const [gradeComment, setGradeComment] = useState("");
  const [savingGrade, setSavingGrade] = useState(false);
  const [gradeSavedMessage, setGradeSavedMessage] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [publishingGrades, setPublishingGrades] = useState(false);
  const [recomputingAi, setRecomputingAi] = useState(false);
  const [exercises, setExercises] = useState<StudentExercise[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>("");
  const [compileTesting, setCompileTesting] = useState(false);
  const [compileTestOutput, setCompileTestOutput] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await fetchSessionDetail(sessionId);
      if (cancelled) return;
      setDetail(loaded);
      if (loaded) {
        const [loadedSettings, loadedExercises] = await Promise.all([
          fetchSettings(loaded.assignment.id),
          fetchExercises(loaded.assignment.id),
        ]);
        if (cancelled) return;
        setSettings(loadedSettings);
        setExercises(loadedExercises);
        setReviewStatus(loaded.integrity.teacher_review_status);
        setComment(loaded.integrity.teacher_comment ?? "");
        setGradeComment(loaded.submissionGrade?.teacherGradeComment ?? "");
        const fileKeys = loaded.submissionFiles ? Object.keys(loaded.submissionFiles).sort() : [];
        if (fileKeys.length > 0) setActiveFilePath(fileKeys[0]);
        const initialGrade =
          loaded.submissionGrade?.score ?? loaded.submissionGrade?.aiScore ?? null;
        if (initialGrade !== null && initialGrade !== undefined) {
          setGradeInput(String(initialGrade));
        }
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const maxSimilarity = useMemo(
    () => detail?.similarityReports.reduce((max, report) => Math.max(max, report.similarity_score), 0) ?? 0,
    [detail],
  );

  const risk = useMemo(() => {
    if (!detail || !settings) return null;
    return assessRisk({
      tabSwitches: detail.integrity.total_tab_switches,
      awaySeconds: detail.integrity.total_away_seconds,
      cameraAlerts: detail.integrity.total_camera_alerts,
      multipleFaceEvents: detail.events.filter((event) => event.event_type === "multiple_faces").length,
      similarityScore: maxSimilarity,
      aiSuspicionScore: detail.aiReport?.suspicion_score ?? 0,
      settings,
    });
  }, [detail, settings, maxSimilarity]);

  const saveReview = async (status: ReviewStatus) => {
    if (!detail) return;
    setSaving(true);
    setSaved(false);
    await saveTeacherReview(detail.session.id, status, comment);
    setReviewStatus(status);
    setSaving(false);
    setSaved(true);
  };

  const submittedProjectFiles: ProjectFile[] = useMemo(() => {
    if (!detail?.submissionFiles || Object.keys(detail.submissionFiles).length === 0) return [];
    const baseFiles = Array.isArray(detail.assignment.project_files)
      ? detail.assignment.project_files
      : [];
    const editableMap = new Map(baseFiles.map((f) => [f.path, f.editable]));
    return Object.entries(detail.submissionFiles)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, content]) => ({
        path,
        content,
        editable: editableMap.get(path) ?? true,
      }));
  }, [detail]);

  const activeSubmittedFile = useMemo(
    () =>
      submittedProjectFiles.find((file) => file.path === activeFilePath) ??
      submittedProjectFiles[0] ??
      null,
    [submittedProjectFiles, activeFilePath],
  );

  const acceptAiGrade = async () => {
    const aiScore = detail?.submissionGrade?.aiScore;
    if (!detail?.submissionGrade?.submissionId || aiScore === null || aiScore === undefined) return;
    setSavingGrade(true);
    setGradeSavedMessage(null);
    setGradeError(null);
    try {
      await verifyTeacherGrade({
        submissionId: detail.submissionGrade.submissionId,
        decision: "accepted",
        score: aiScore,
        comment: gradeComment,
      });
      setGradeInput(String(aiScore));
      setDetail((prev) =>
        prev && prev.submissionGrade
          ? {
              ...prev,
              submissionGrade: {
                ...prev.submissionGrade,
                score: aiScore,
                maxScore: 20,
                teacherGradeStatus: "accepted",
                teacherGradeComment: gradeComment,
                teacherVerifiedAt: new Date().toISOString(),
              },
            }
          : prev,
      );
      setGradeSavedMessage(`Note de l'IA (${aiScore} / 20) acceptée.`);
    } catch (error) {
      setGradeError(
        error instanceof Error ? error.message : "Validation de la note impossible.",
      );
    } finally {
      setSavingGrade(false);
    }
  };

  const saveModifiedGrade = async () => {
    if (!detail?.submissionGrade?.submissionId) return;
    const parsed = Number(gradeInput);
    if (gradeInput.trim() === "" || !Number.isFinite(parsed) || parsed < 0 || parsed > 20) {
      setGradeError("Saisissez une note valide comprise entre 0 et 20.");
      return;
    }
    setSavingGrade(true);
    setGradeSavedMessage(null);
    setGradeError(null);
    try {
      await verifyTeacherGrade({
        submissionId: detail.submissionGrade.submissionId,
        decision: "modified",
        score: parsed,
        comment: gradeComment,
      });
      const rounded = Math.round(parsed * 100) / 100;
      setGradeInput(String(rounded));
      setDetail((prev) =>
        prev && prev.submissionGrade
          ? {
              ...prev,
              submissionGrade: {
                ...prev.submissionGrade,
                score: rounded,
                maxScore: 20,
                teacherGradeStatus: "modified",
                teacherGradeComment: gradeComment,
                teacherVerifiedAt: new Date().toISOString(),
              },
            }
          : prev,
      );
      setGradeSavedMessage(`Note modifiée enregistrée (${rounded} / 20).`);
    } catch (error) {
      setGradeError(
        error instanceof Error ? error.message : "Enregistrement de la note impossible.",
      );
    } finally {
      setSavingGrade(false);
    }
  };

  const recomputeAiGrade = async () => {
    if (!detail?.submissionGrade?.submissionId) return;
    setRecomputingAi(true);
    setGradeError(null);
    setGradeSavedMessage(null);
    try {
      const mainClasses = detectMainClasses(submittedProjectFiles);
      const aiResult = await gradeSubmissionWithAi({
        assignmentTitle: detail.assignment.title,
        assignmentDescription: detail.assignment.description,
        language: detail.assignment.language,
        exercises: exercises.map((e) => ({
          title: e.title,
          description: e.description,
          starterCode: e.starterCode,
        })),
        code: detail.submissionCode ?? "",
        projectFiles: submittedProjectFiles.length > 0 ? submittedProjectFiles : undefined,
        testCases:
          submittedProjectFiles.length > 0 ? detail.assignment.test_cases ?? [] : undefined,
        mainClass: mainClasses[0]?.mainClass ?? "",
      });
      const overwriteFinal = detail.submissionGrade.teacherGradeStatus === "pending";
      await saveAiGradeForSubmission({
        submissionId: detail.submissionGrade.submissionId,
        aiResult,
        overwriteFinal,
      });
      if (overwriteFinal) setGradeInput(String(aiResult.score));
      setDetail((prev) =>
        prev && prev.submissionGrade
          ? {
              ...prev,
              submissionGrade: {
                ...prev.submissionGrade,
                aiScore: aiResult.score,
                aiFeedback: aiResult.feedback,
                aiGradedAt: new Date().toISOString(),
                ...(overwriteFinal ? { score: aiResult.score, maxScore: 20 } : {}),
                report: aiResult.gradeReport ?? prev.submissionGrade.report,
              },
            }
          : prev,
      );
      setGradeSavedMessage(`Évaluation IA recalculée : ${aiResult.score} / 20.`);
    } catch (error) {
      setGradeError(error instanceof Error ? error.message : "Recalcul IA impossible.");
    } finally {
      setRecomputingAi(false);
    }
  };

  const testStudentWorkCompile = async () => {
    if (!detail) return;
    setCompileTesting(true);
    setCompileTestOutput("");
    try {
      if (submittedProjectFiles.length > 0) {
        const mains = detectMainClasses(submittedProjectFiles);
        const result = await compileJavaProject({
          files: submittedProjectFiles,
          mainClass: mains[0]?.mainClass ?? "",
        });
        setCompileTestOutput(result.output);
      } else {
        const result = await compileCode(
          detail.assignment.language,
          detail.submissionCode ?? "",
        );
        setCompileTestOutput(result.output);
      }
    } finally {
      setCompileTesting(false);
    }
  };

  const togglePublish = async () => {
    if (!detail) return;
    const nextPublished = !Boolean(detail.assignment.grades_published);
    setPublishingGrades(true);
    setGradeError(null);
    try {
      await publishAssignmentGrades(detail.assignment.id, nextPublished);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              assignment: {
                ...prev.assignment,
                grades_published: nextPublished,
              },
            }
          : prev,
      );
    } catch (error) {
      setGradeError(
        error instanceof Error ? error.message : "Modification de publication impossible.",
      );
    } finally {
      setPublishingGrades(false);
    }
  };

  if (loading) {
    return (
      <div className="card p-10 text-center text-sm text-[#6b7280]">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
        Chargement du dossier d'intégrité…
      </div>
    );
  }

  if (!detail || !settings) {
    return (
      <div className="card p-10 text-center">
        <p className="text-sm text-[#6b7280]">Session introuvable ou accès non autorisé.</p>
        <Link href="/teacher" className="btn btn-secondary mt-4">
          Retour au tableau de bord
        </Link>
      </div>
    );
  }

  const meta = RISK_META[detail.integrity.risk_level];
  const sortedEvents = [...detail.events].sort(
    (a, b) => new Date(a.event_timestamp).getTime() - new Date(b.event_timestamp).getTime(),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/teacher"
          className="inline-flex items-center gap-2 text-sm text-[#6b7280] hover:text-[#18181b]"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour à la surveillance
        </Link>
        <span className="text-xs text-[#6b7280]">
          Session ouverte le {formatDateTime(detail.session.started_at)}
        </span>
      </div>

      <header className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-esprit-red/15 text-lg font-bold text-esprit-red">
              {detail.student.full_name
                .split(" ")
                .map((part) => part[0])
                .slice(0, 2)
                .join("")}
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-esprit-ink">
                Dossier d'intégrité
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight">{detail.student.full_name}</h1>
              <p className="mt-1 text-sm text-[#6b7280]">
                {detail.assignment.title} · {detail.className} ·{" "}
                {assignmentTypeLabel(detail.assignment.type)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge level={detail.integrity.risk_level} score={detail.integrity.risk_score} />
            <ReviewBadge status={reviewStatus} />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Changements d'onglet" value={detail.integrity.total_tab_switches} tone="warning" />
          <StatCard label="Temps hors page" value={formatDuration(detail.integrity.total_away_seconds)} />
          <StatCard label="Alertes caméra" value={detail.integrity.total_camera_alerts} tone="danger" />
          <StatCard
            label="Similarité max."
            value={`${Math.round(maxSimilarity * 100)} %`}
            hint={`Indice IA ${Math.round(detail.aiReport?.suspicion_score ?? 0)}/100`}
          />
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          {(detail.session.status === "terminated" ||
            detail.submissionGrade?.report?.cheatingZero) && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <p className="flex items-center gap-2 font-semibold">
                <Ban className="h-4 w-4 text-red-600" />
                Tricherie détectée — Changement d&apos;onglet pendant l&apos;évaluation
              </p>
              <p className="mt-1 text-xs text-red-800">
                La session a été interrompue automatiquement dès la détection du changement
                d&apos;onglet et la note de <strong>0 / 20</strong> a été attribuée.
              </p>
            </div>
          )}

          {detail.submissionGrade && (
            <section className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Bot className="h-4 w-4 text-esprit-red" />
                    Note IA &amp; Double vérification enseignant
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6b7280]">
                    L&apos;IA attribue une première note sur 20 ; vérifiez le travail ci-dessous
                    puis acceptez ou modifiez la note.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <GradeVerificationBadge status={detail.submissionGrade.teacherGradeStatus} />
                  <button
                    type="button"
                    onClick={() => void togglePublish()}
                    disabled={publishingGrades}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      detail.assignment.grades_published
                        ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                        : "border-esprit-red/40 bg-esprit-red/10 text-esprit-red hover:bg-esprit-red/15"
                    }`}
                  >
                    {publishingGrades ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : detail.assignment.grades_published ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    {detail.assignment.grades_published
                      ? "Masquer aux étudiants"
                      : "Publier les notes"}
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#e4e4e7] bg-[#fafafa] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    Note proposée par l&apos;IA
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#18181b]">
                    {detail.submissionGrade.aiScore !== null
                      ? `${detail.submissionGrade.aiScore} / 20`
                      : "Non évaluée"}
                  </p>
                  {detail.submissionGrade.aiFeedback && (
                    <p className="mt-2 text-xs leading-relaxed text-[#52525b]">
                      {detail.submissionGrade.aiFeedback}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-esprit-red/25 bg-red-50/40 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-esprit-red">
                    Note finale retenue
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-esprit-red">
                    {detail.submissionGrade.score !== null
                      ? `${detail.submissionGrade.score} / 20`
                      : "Non noté"}
                  </p>
                  <p className="mt-2 text-xs text-[#6b7280]">
                    {detail.assignment.grades_published
                      ? "Visible par l'étudiant (notes publiées)."
                      : "Masquée à l'étudiant jusqu'à publication."}
                  </p>
                </div>
              </div>

              {detail.submissionGrade.submissionId && (
                <div className="mt-4 space-y-3 rounded-xl border border-[#e4e4e7] bg-[#fafafa] p-4">
                  <div>
                    <label className="label" htmlFor="teacher-grade-comment">
                      Commentaire de vérification (optionnel)
                    </label>
                    <input
                      id="teacher-grade-comment"
                      className="input text-xs"
                      placeholder="Ex : Logique correcte, note IA confirmée / barème ajusté sur la gestion des erreurs…"
                      value={gradeComment}
                      onChange={(event) => {
                        setGradeComment(event.target.value);
                        setGradeSavedMessage(null);
                      }}
                    />
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    {detail.submissionGrade.aiScore !== null && (
                      <button
                        type="button"
                        className="btn w-full bg-emerald-600 text-white hover:bg-emerald-700 sm:w-auto"
                        onClick={() => void acceptAiGrade()}
                        disabled={savingGrade || recomputingAi}
                      >
                        {savingGrade ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                        Accepter la note IA ({detail.submissionGrade.aiScore} / 20)
                      </button>
                    )}

                    <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                      <div className="w-32 sm:w-36">
                        <label className="label" htmlFor="teacher-grade-input">
                          Modifier la note (/ 20)
                        </label>
                        <input
                          id="teacher-grade-input"
                          type="number"
                          min={0}
                          max={20}
                          step={0.25}
                          className="input font-mono"
                          placeholder="0 à 20"
                          value={gradeInput}
                          onChange={(event) => {
                            setGradeInput(event.target.value);
                            setGradeSavedMessage(null);
                            setGradeError(null);
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary flex-1 sm:flex-initial"
                        onClick={() => void saveModifiedGrade()}
                        disabled={savingGrade || recomputingAi}
                      >
                        {savingGrade ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        Enregistrer la modification
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn btn-secondary w-full sm:w-auto"
                      onClick={() => void recomputeAiGrade()}
                      disabled={savingGrade || recomputingAi}
                    >
                      {recomputingAi ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      Recalculer avec l&apos;IA
                    </button>
                  </div>

                  {gradeSavedMessage && (
                    <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                      <Check className="h-3.5 w-3.5" />
                      {gradeSavedMessage}
                    </p>
                  )}
                  {gradeError && <p className="text-xs text-red-700">{gradeError}</p>}
                </div>
              )}

              {detail.submissionGrade.report && detail.submissionGrade.report.results.length > 0 && (
                <ul className="mt-4 space-y-2 text-xs">
                  {detail.submissionGrade.report.results.map((res) => (
                    <li
                      key={res.testId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#e4e4e7] bg-[#f7f7f8] px-3 py-2"
                    >
                      <span className="flex items-center gap-2">
                        {res.passed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-600" />
                        )}
                        <span className="font-semibold">{res.name}</span>
                        {res.error && <span className="text-[#6b7280]">— {res.error}</span>}
                      </span>
                      <span className="font-mono font-semibold">
                        {res.pointsEarned}/{res.pointsMax}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {(detail.submissionCode !== undefined || submittedProjectFiles.length > 0) && (
            <section className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e4e7] px-5 py-4">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Code2 className="h-4 w-4 text-esprit-red" />
                    Travail soumis par l&apos;étudiant
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6b7280]">
                    Relisez le code soumis et exécutez-le pour confirmer ou ajuster la note de l&apos;IA.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary w-full sm:w-auto"
                  onClick={() => void testStudentWorkCompile()}
                  disabled={compileTesting}
                >
                  {compileTesting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Compiler &amp; Exécuter
                </button>
              </div>

              <div className={submittedProjectFiles.length > 0 ? "grid lg:grid-cols-[220px_1fr]" : ""}>
                {submittedProjectFiles.length > 0 && (
                  <aside className="border-b border-[#e4e4e7] bg-[#fafafa] p-2.5 lg:border-b-0 lg:border-r">
                    <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                      Fichiers ({submittedProjectFiles.length})
                    </p>
                    <ul className="max-h-44 space-y-1 overflow-y-auto lg:max-h-[340px]">
                      {submittedProjectFiles.map((file) => (
                        <li key={file.path}>
                          <button
                            type="button"
                            onClick={() => setActiveFilePath(file.path)}
                            className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                              activeSubmittedFile?.path === file.path
                                ? "bg-esprit-red/15 font-semibold text-esprit-red"
                                : "text-[#3f3f46] hover:bg-[#f1f2f4]"
                            }`}
                          >
                            <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate font-mono text-[11px]">{file.path}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </aside>
                )}

                <div className="h-[280px] sm:h-[340px]">
                  <CodeEditor
                    language={detail.assignment.language}
                    value={
                      submittedProjectFiles.length > 0
                        ? activeSubmittedFile?.content ?? ""
                        : detail.submissionCode ?? ""
                    }
                    onChange={() => undefined}
                    readOnly
                  />
                </div>
              </div>

              {compileTestOutput && (
                <div className="border-t border-[#e4e4e7] bg-[#f7f7f8] px-5 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    Résultat d&apos;exécution
                  </p>
                  <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-[#3f3f46]">
                    {compileTestOutput}
                  </pre>
                </div>
              )}
            </section>
          )}

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Clock className="h-4 w-4 text-esprit-red" />
                Historique chronologique
              </h2>
              <span className="text-xs text-[#6b7280]">{sortedEvents.length} événement(s)</span>
            </div>

            <ol className="mt-4 space-y-3">
              {sortedEvents.map((event) => (
                <li key={event.id} className="relative border-l border-[#e4e4e7] pl-4">
                  <span
                    className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${
                      event.severity === "critical"
                        ? "bg-red-500"
                        : event.severity === "suspicious"
                          ? "bg-orange-400"
                          : event.severity === "warning"
                            ? "bg-amber-500"
                            : "bg-slate-500"
                    }`}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[#6b7280]">
                      {formatDateTime(event.event_timestamp)}
                    </span>
                    <SeverityBadge severity={event.severity} />
                    <span className="text-[10px] text-[#6b7280]">
                      confiance {Math.round(event.confidence * 100)} %
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#3f3f46]">{event.event_description}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span className="rounded bg-[#f1f2f4] px-1.5 py-0.5 font-mono text-[10px] text-[#6b7280]">
                      {event.event_type}
                    </span>
                    {Object.entries(event.metadata ?? {}).map(([key, value]) => (
                      <span
                        key={key}
                        className="rounded bg-[#f1f2f4] px-1.5 py-0.5 font-mono text-[10px] text-[#6b7280]"
                      >
                        {key}: {String(value)}
                      </span>
                    ))}
                  </div>
                </li>
              ))}
              {sortedEvents.length === 0 && (
                <p className="text-sm text-[#6b7280]">Aucun événement enregistré.</p>
              )}
            </ol>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Fingerprint className="h-4 w-4 text-esprit-ink" />
              Similarité avec les autres codes
            </h2>
            <p className="mt-1 text-xs text-[#6b7280]">
              Comparaison indicative par séquences de tokens et signatures structurelles/AST. Deux
              codes peuvent se ressembler légitimement.
            </p>

            <div className="mt-4 space-y-3">
              {detail.similarityReports.map((report) => (
                <div key={report.id} className="rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">
                      {report.analysis_details.compared_student_name ?? "Autre étudiant"}
                    </p>
                    <span
                      className={`font-mono text-sm font-bold ${
                        report.similarity_score >= 0.8
                          ? "text-red-700"
                          : report.similarity_score >= 0.5
                            ? "text-amber-700"
                            : "text-emerald-700"
                      }`}
                    >
                      {Math.round(report.similarity_score * 100)} %
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#f1f2f4]">
                    <div
                      className={`h-full rounded-full ${
                        report.similarity_score >= 0.8
                          ? "bg-red-500"
                          : report.similarity_score >= 0.5
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                      }`}
                      style={{ width: `${Math.round(report.similarity_score * 100)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#6b7280]">
                    <span>Tokens : {Math.round((report.analysis_details.token_similarity ?? 0) * 100)} %</span>
                    <span>
                      Logique normalisée :{" "}
                      {Math.round((report.analysis_details.normalized_similarity ?? 0) * 100)} %
                    </span>
                    <span>Structure/AST : {Math.round((report.analysis_details.ast_similarity ?? 0) * 100)} %</span>
                  </div>
                  {report.analysis_details.shared_fragments &&
                    report.analysis_details.shared_fragments.length > 0 && (
                      <div className="mt-2">
                        <p className="text-[10px] uppercase tracking-wider text-[#6b7280]">
                          Fragments communs
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {report.analysis_details.shared_fragments.map((fragment) => (
                            <code
                              key={fragment}
                              className="rounded bg-[#f1f2f4] px-1.5 py-0.5 text-[10px] text-[#3f3f46]"
                            >
                              {fragment}
                            </code>
                          ))}
                        </div>
                      </div>
                    )}
                  {report.analysis_details.notes && (
                    <p className="mt-2 text-[11px] italic text-[#6b7280]">{report.analysis_details.notes}</p>
                  )}
                </div>
              ))}
              {detail.similarityReports.length === 0 && (
                <p className="text-sm text-[#6b7280]">Aucun rapport de similarité disponible.</p>
              )}
            </div>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <BrainCircuit className="h-4 w-4 text-esprit-red" />
              Indices d'utilisation d'IA
            </h2>
            {detail.aiReport ? (
              <>
                <div className="mt-3 flex items-center gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-[#f1f2f4] text-lg font-bold text-[#18181b]">
                    {Math.round(detail.aiReport.suspicion_score)}
                  </div>
                  <div>
                    <p className="text-sm font-semibold">Score indicatif sur 100</p>
                    <p className="text-xs text-[#6b7280]">
                      {detail.aiReport.suspicion_score >= 70
                        ? "Plusieurs signaux convergent, à examiner avec prudence."
                        : detail.aiReport.suspicion_score >= 40
                          ? "Quelques signaux faibles, sans conclusion automatique."
                          : "Peu de signaux détectés."}
                    </p>
                  </div>
                </div>
                <ul className="mt-4 space-y-2">
                  {detail.aiReport.indicators.map((indicator) => (
                    <li
                      key={`${indicator.code}-${indicator.label}`}
                      className="rounded-lg border border-[#e4e4e7] bg-[#f7f7f8] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold">{indicator.label}</p>
                          <p className="mt-0.5 text-xs text-[#6b7280]">{indicator.detail}</p>
                        </div>
                        <span className="rounded-full border border-[#e4e4e7] px-2 py-0.5 text-[10px] text-[#6b7280]">
                          poids {indicator.weight}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-[#92400e]">
                  {detail.aiReport.analysis_details.notes ??
                    "Score purement indicatif. Les détecteurs de code IA sont imparfaits et ne constituent jamais une preuve."}
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-[#6b7280]">Aucune analyse IA disponible pour cette soumission.</p>
            )}
          </section>
        </div>

        <aside className="space-y-5">
          <section className={`card border p-5 ${meta.className}`}>
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="h-4 w-4" />
                Niveau global de risque
              </h2>
              <span className="text-lg font-bold">{detail.integrity.risk_score}</span>
            </div>
            <p className="mt-1 text-xs opacity-80">{meta.description}</p>
            <ul className="mt-3 space-y-1.5 text-xs opacity-90">
              {(risk?.reasons ?? []).map((reason) => (
                <li key={reason} className="flex gap-2">
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-current" />
                  {reason}
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <MonitorCheck className="h-4 w-4 text-esprit-ink" />
              Comportement de programmation
            </h2>
            <dl className="mt-3 space-y-2 text-xs text-[#6b7280]">
              <div className="flex justify-between">
                <dt>Début</dt>
                <dd className="font-medium text-[#18181b]">{formatDateTime(detail.behavior.startedAt)}</dd>
              </div>
              {detail.behavior.endedAt && (
                <div className="flex justify-between">
                  <dt>Fin</dt>
                  <dd className="font-medium text-[#18181b]">{formatDateTime(detail.behavior.endedAt)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt>Compilations</dt>
                <dd className="font-semibold text-[#18181b]">{detail.behavior.compilations}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Soumissions</dt>
                <dd className="font-semibold text-[#18181b]">{detail.behavior.submissions}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Modifications</dt>
                <dd className="font-semibold text-[#18181b]">{detail.behavior.codeChanges}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Versions</dt>
                <dd className="font-semibold text-[#18181b]">{detail.behavior.versions}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Changements d'onglet</dt>
                <dd className="font-semibold text-[#18181b]">{detail.behavior.tabSwitches}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Temps hors page</dt>
                <dd className="font-semibold text-[#18181b]">{formatDuration(detail.behavior.awaySeconds)}</dd>
              </div>
            </dl>

            {Object.keys(detail.behavior.perExerciseSeconds).length > 0 && (
              <div className="mt-4 border-t border-[#e4e4e7] pt-3">
                <p className="text-[10px] uppercase tracking-wider text-[#6b7280]">Temps par exercice</p>
                <div className="mt-2 space-y-1.5 text-xs">
                  {Object.entries(detail.behavior.perExerciseSeconds).map(([exercise, seconds]) => (
                    <div key={exercise} className="flex justify-between">
                      <span className="text-[#6b7280]">{exercise}</span>
                      <span className="font-mono text-[#18181b]">{formatClock(seconds)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <p className="mt-3 text-[10px] leading-relaxed text-[#6b7280]">
              Une compilation rapide, un code court ou de nombreuses modifications ne sont pas des
              preuves de fraude.
            </p>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquare className="h-4 w-4 text-esprit-red" />
              Revue de l'enseignant
            </h2>
            <p className="mt-1 text-xs text-[#6b7280]">
              Classez l'alerte après examen du contexte. Aucune action n'est automatique.
            </p>
            <textarea
              className="input mt-3 min-h-[96px] resize-y"
              placeholder="Commentaire, contexte, vérification complémentaire…"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                setSaved(false);
              }}
            />
            <div className="mt-3 grid gap-2">
              <button
                type="button"
                className="btn btn-secondary justify-start"
                onClick={() => saveReview("cleared")}
                disabled={saving}
              >
                <Check className="h-4 w-4 text-emerald-500" />
                Classer sans suite
              </button>
              <button
                type="button"
                className="btn btn-secondary justify-start"
                onClick={() => saveReview("needs_followup")}
                disabled={saving}
              >
                <RotateCcw className="h-4 w-4 text-amber-500" />
                Demander une vérification complémentaire
              </button>
              <button
                type="button"
                className="btn btn-secondary justify-start"
                onClick={() => saveReview("reviewed")}
                disabled={saving}
              >
                <ShieldCheck className="h-4 w-4 text-red-500" />
                Marquer comme examiné
              </button>
            </div>
            {saved && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                Revue enregistrée.
              </p>
            )}
            {saving && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-[#6b7280]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Enregistrement…
              </p>
            )}
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-esprit-ink" />
              Données & droits
            </h2>
            <ul className="mt-2 space-y-1.5 text-[11px] text-[#6b7280]">
              <li>• Événements en lecture seule pour l'étudiant.</li>
              <li>• Aucune vidéo conservée par défaut.</li>
              <li>• Conservation configurable : {settings.retention_days} jours.</li>
              <li>• Accès limité aux enseignants de l'évaluation.</li>
            </ul>
            <Link
              href={`/teacher/settings/${detail.assignment.id}`}
              className="btn btn-secondary mt-3 w-full"
            >
              Configurer les seuils
            </Link>
          </section>

          <div className="rounded-xl border border-[#e4e4e7] bg-white/70 p-4 text-[11px] text-[#6b7280]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <p>
                Ces éléments sont des indicateurs d'aide à la décision. Ils ne prouvent pas une
                fraude et ne doivent pas entraîner de sanction automatique.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function TeacherSessionDetailPage() {
  return (
    <AuthGuard role="teacher">
      <TeacherSessionDetailContent />
    </AuthGuard>
  );
}
