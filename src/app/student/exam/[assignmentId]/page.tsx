"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Camera,
  CameraOff,
  CheckCircle2,
  CircleAlert,
  Code2,
  Eye,
  EyeOff,
  FileCode2,
  FolderTree,
  Loader2,
  Lock,
  Maximize,
  MonitorCheck,
  Play,
  Send,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { CodeEditor } from "@/components/CodeEditor";
import { AuthGuard } from "@/components/AuthGuard";
import { useAuth } from "@/components/AuthProvider";
import { SeverityBadge, StatCard } from "@/components/ui";
import {
  analyzeSubmissionRemote,
  compileCode,
  compileJavaProject,
  createExamSession,
  createSubmission,
  fetchAssignment,
  fetchExercises,
  fetchSettings,
  fetchStudentAssignmentOutcome,
  gradeSubmissionWithAi,
  saveCodeVersion,
  updateSessionStatus,
  updateSubmissionCode,
  type StudentAssignmentOutcome,
  type StudentExercise,
} from "@/lib/data";
import {
  concatenateProjectCode,
  detectMainClasses,
  extractJavaClassName,
  hasJavaMainMethod,
} from "@/lib/java/zipProject";
import { loadConsent, type ExamConsent } from "@/lib/consent";
import { useBehaviorTracking } from "@/hooks/useBehaviorTracking";
import { useExamMonitoring } from "@/hooks/useExamMonitoring";
import { formatClock, formatDuration, formatTime, assignmentTypeLabel } from "@/lib/format";
import {
  DEFAULT_SETTINGS,
  type Assignment,
  type ExamSession,
  type JavaGradeReport,
  type MonitoringSettings,
  type ProjectFile,
} from "@/types/integrity";

function ExamContent() {
  const params = useParams<{ assignmentId: string }>();
  const router = useRouter();
  const { profile, user } = useAuth();
  const assignmentId = params.assignmentId;

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [settings, setSettings] = useState<MonitoringSettings | null>(null);
  const [consent, setConsent] = useState<ExamConsent | null>(null);
  const [session, setSession] = useState<ExamSession | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string>(profile?.id ?? "");
  const [exercises, setExercises] = useState<StudentExercise[]>([]);
  const [activeExerciseId, setActiveExerciseId] = useState<string>("");
  const [codeByExercise, setCodeByExercise] = useState<Record<string, string>>({});
  const [projectFiles, setProjectFiles] = useState<ProjectFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState<string>("");
  const [mcqIndex, setMcqIndex] = useState(0);
  const [selectedMainClass, setSelectedMainClass] = useState<string>("");
  const [output, setOutput] = useState<string>("");
  const [compiling, setCompiling] = useState(false);
  const [todoResults, setTodoResults] = useState<Record<string, { compiled: boolean; output: string; score: number }>>({});
  const [compilingTodoId, setCompilingTodoId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [cheatedTerminated, setCheatedTerminated] = useState(false);
  const [alreadyOutcome, setAlreadyOutcome] = useState<StudentAssignmentOutcome | null>(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [initError, setInitError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const versionRef = useRef(0);
  const changesSinceVersionRef = useRef(0);
  const alternativeRecordedRef = useRef(false);
  const cheatTriggeredRef = useRef(false);
  const submittingRef = useRef(false);
  const assignmentRef = useRef<Assignment | null>(null);
  const sessionRef = useRef<ExamSession | null>(null);
  const submissionIdRef = useRef<string | null>(null);
  const codeRef = useRef(codeByExercise);
  const activeRef = useRef(activeExerciseId);
  const projectFilesRef = useRef(projectFiles);
  const saveVersionRef = useRef<(code: string, source: "autosave" | "manual" | "submission") => Promise<void>>(
    async () => undefined,
  );
  const cameraStopRef = useRef<() => void>(() => undefined);

  assignmentRef.current = assignment;
  sessionRef.current = session;
  submissionIdRef.current = submissionId;
  codeRef.current = codeByExercise;
  activeRef.current = activeExerciseId;
  projectFilesRef.current = projectFiles;

  const behaviorTracking = useBehaviorTracking();
  const {
    behavior,
    setActiveExercise,
    trackCodeChange,
    trackVersion,
    trackCompile,
    trackSubmission,
    end: endBehavior,
  } = behaviorTracking;

  const effectiveSettings: MonitoringSettings = useMemo(
    () => settings ?? { ...DEFAULT_SETTINGS, assignment_id: assignmentId },
    [settings, assignmentId],
  );

  const handleTabCheat = useCallback(() => {
    if (cheatTriggeredRef.current || submittingRef.current) return;
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    cheatTriggeredRef.current = true;

    cameraStopRef.current();
    endBehavior();
    setShowSubmitModal(false);
    setCheatedTerminated(true);
    setSubmitted(true);

    const files = projectFilesRef.current;
    const isProject = files.length > 0;
    const currentCode = isProject
      ? concatenateProjectCode(files)
      : codeRef.current[activeRef.current] ?? "";
    const filesMap = isProject
      ? Object.fromEntries(files.map((file) => [file.path, file.content]))
      : undefined;
    const cheatReport: JavaGradeReport = {
      compiled: false,
      compileOutput:
        "Tricherie détectée : changement d'onglet pendant l'évaluation. Note 0 / 20 attribuée automatiquement.",
      score: 0,
      maxScore: 20,
      rawScore: 0,
      rawMaxScore: 20,
      passedCount: 0,
      totalCount: assignmentRef.current?.test_cases?.length ?? 0,
      results: [],
      mode: "local",
      cheatingZero: true,
      cheatReason: "Changement d'onglet détecté",
    };

    const activeSubmissionId = submissionIdRef.current;
    void (async () => {
      try {
        await saveVersionRef.current(currentCode, "submission");
        if (activeSubmissionId) {
          await updateSubmissionCode(activeSubmissionId, currentCode, {
            files: filesMap,
            gradeReport: cheatReport,
            gradeScore: 0,
            gradeMax: 20,
            aiGradeScore: 0,
            aiGradeFeedback:
              "Tricherie détectée : changement d'onglet pendant l'évaluation. Note 0 / 20 imposée.",
            aiGradedAt: new Date().toISOString(),
            teacherGradeStatus: "pending",
            status: "terminated",
          });
        }
        await updateSessionStatus(activeSession.id, "terminated");
        if (activeSubmissionId) {
          await analyzeSubmissionRemote(activeSubmissionId);
        }
      } catch {
        // Best-effort persistence if the browser tab is immediately closed.
      }
    })();
  }, [endBehavior]);

  const monitoring = useExamMonitoring({
    sessionId: session?.id ?? null,
    studentId,
    settings: effectiveSettings,
    active: Boolean(session) && !submitted && !cheatedTerminated,
    onTabCheat: handleTabCheat,
  });
  const { events, warning, dismissWarning, recordEvent, tab, camera } = monitoring;
  cameraStopRef.current = camera.stop;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedAssignment, loadedSettings, loadedExercises, outcome] = await Promise.all([
          fetchAssignment(assignmentId),
          fetchSettings(assignmentId),
          fetchExercises(assignmentId),
          fetchStudentAssignmentOutcome(assignmentId),
        ]);
        if (cancelled) return;
        if (!loadedAssignment || !loadedSettings) {
          setInitError("Impossible de charger cette évaluation.");
          return;
        }

        if (outcome.completed) {
          setAssignment(loadedAssignment);
          setSettings(loadedSettings);
          setAlreadyOutcome(outcome);
          setReady(true);
          return;
        }

        const stored = loadConsent(assignmentId);
        if (!stored || !stored.rulesAccepted) {
          router.replace(`/student/prep/${assignmentId}`);
          return;
        }
        setConsent(stored);

        const rawProjectFiles = Array.isArray(loadedAssignment.project_files)
          ? loadedAssignment.project_files
          : [];
        const savedFiles = outcome.activeSubmission?.files ?? {};
        const loadedProjectFiles = rawProjectFiles.map((file) =>
          file.editable && typeof savedFiles[file.path] === "string"
            ? { ...file, content: savedFiles[file.path] }
            : file,
        );
        const isProject = loadedProjectFiles.length > 0;

        if (!isProject && loadedExercises.length === 0) {
          setInitError("Aucun exercice n'est configuré pour cette évaluation.");
          return;
        }

        const resolvedStudent = profile?.id ?? "";
        if (!resolvedStudent) {
          setInitError("Profil étudiant introuvable.");
          return;
        }

        const createdSession =
          outcome.activeSession ??
          (await createExamSession({
            studentId: resolvedStudent,
            assignmentId,
            cameraPermission: stored.cameraConsent
              ? stored.cameraStatus
              : stored.alternativeProcedure
                ? "denied"
                : "not_requested",
          }));

        const parseMcqStarter = (starter: string) => { try { const v = JSON.parse(starter); return v?.__kind === "mcq" ? v : null; } catch { return null; } };
        const mcqsLoaded = loadedExercises.filter((e) => parseMcqStarter(e.starterCode));
        const doShuffleQ = mcqsLoaded.some((e) => Boolean(parseMcqStarter(e.starterCode)?.shuffleQuestions));
        let orderedLoaded = loadedExercises;
        if (doShuffleQ && mcqsLoaded.length > 1) {
          const seedFromStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
          const seeded = <T,>(arr: T[], seed: number) => { const a = [...arr]; let x = seed || 1; const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) / 4294967296); }; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
          const shuffled = seeded(mcqsLoaded, seedFromStr(`${resolvedStudent}|${assignmentId}|questions`));
          let mi = 0;
          orderedLoaded = loadedExercises.map((e) => (parseMcqStarter(e.starterCode) ? shuffled[mi++] : e));
        }
        const initialCodes: Record<string, string> = {};
        for (const exercise of orderedLoaded) initialCodes[exercise.id] = parseMcqStarter(exercise.starterCode) ? "" : exercise.starterCode;
        if (!isProject && outcome.activeSubmission?.code && orderedLoaded[0]) {
          const first = orderedLoaded[0];
          if (!parseMcqStarter(first.starterCode)) initialCodes[first.id] = outcome.activeSubmission.code;
        }
        const firstExercise = orderedLoaded[0]?.id ?? loadedProjectFiles[0]?.path ?? "";
        const initialCodePayload = isProject
          ? concatenateProjectCode(loadedProjectFiles)
          : (orderedLoaded[0] && !parseMcqStarter(orderedLoaded[0].starterCode) ? orderedLoaded[0].starterCode : "");

        const createdSubmission = outcome.activeSubmission
          ? { id: outcome.activeSubmission.id }
          : await createSubmission({
              assignmentId,
              studentId: resolvedStudent,
              language: loadedAssignment.language,
              code: initialCodePayload,
            });

        if (cancelled) return;
        setAssignment(loadedAssignment);
        setSettings(loadedSettings);
        setExercises(orderedLoaded);
        setCodeByExercise(initialCodes);
        setProjectFiles(loadedProjectFiles);
        if (isProject) {
          const firstEditable =
            loadedProjectFiles.find((file) => file.editable) ?? loadedProjectFiles[0];
          const detectedMains = detectMainClasses(loadedProjectFiles);
          setActiveFilePath(firstEditable?.path ?? "");
          setSelectedMainClass(
            firstEditable && hasJavaMainMethod(firstEditable.content)
              ? extractJavaClassName(firstEditable.path, firstEditable.content)
              : detectedMains[0]?.mainClass ?? "",
          );
        }
        setActiveExerciseId(firstExercise);
        setStudentId(resolvedStudent);
        setSession(createdSession);
        setSubmissionId(createdSubmission.id);
        setActiveExercise(firstExercise);
        setReady(true);
      } catch (error) {
        if (!cancelled) {
          setInitError(error instanceof Error ? error.message : "Erreur d'initialisation.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // The behavior callbacks are stable; the effect must run once per assignment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId]);

  useEffect(() => {
    if (!ready || !session || submitted || cheatedTerminated || alreadyOutcome?.completed) return;
    if (!effectiveSettings.camera_monitoring_enabled) return;
    if (!consent?.cameraConsent || consent.cameraStatus !== "granted") return;
    void camera.start();
    // camera.start is stable and internally guards against double starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ready,
    session,
    submitted,
    cheatedTerminated,
    alreadyOutcome,
    effectiveSettings.camera_monitoring_enabled,
    consent,
  ]);

  useEffect(() => {
    if (!ready || !session || submitted || cheatedTerminated || alreadyOutcome?.completed) return;
    if (!consent?.alternativeProcedure || alternativeRecordedRef.current) return;
    alternativeRecordedRef.current = true;
    recordEvent(
      "camera_permission_denied",
      "warning",
      "Procédure alternative sans caméra demandée par l'étudiant.",
      { alternative_procedure: true },
    );
  }, [ready, session, submitted, cheatedTerminated, alreadyOutcome, consent, recordEvent]);

  useEffect(() => {
    if (!session) return;
    const update = () => {
      const started = new Date(session.started_at).getTime();
      setElapsed(Math.max(0, (Date.now() - started) / 1000));
    };
    update();
    const interval = window.setInterval(update, 1000);
    return () => window.clearInterval(interval);
  }, [session]);

  useEffect(() => {
    if (!session || submitted || cheatedTerminated || alreadyOutcome?.completed) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [session, submitted, cheatedTerminated, alreadyOutcome]);

  useEffect(() => {
    const handler = () => {
      if (
        !document.fullscreenElement &&
        session &&
        !submitted &&
        !cheatedTerminated &&
        !alreadyOutcome?.completed
      ) {
        recordEvent("fullscreen_exit", "warning", "Sortie du mode plein écran pendant l'évaluation.", {});
      }
    };
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, [session, submitted, cheatedTerminated, alreadyOutcome, recordEvent]);

  type McqPayload = { __kind: "mcq"; question: string; options: string[]; correctIndex: number; explanation?: string; shuffleQuestions?: boolean; shuffleOptions?: boolean };
  const parseMcq = (starter: string): McqPayload | null => {
    try {
      const v = JSON.parse(starter);
      if (v && v.__kind === "mcq" && Array.isArray(v.options)) {
        return { __kind: "mcq", question: String(v.question ?? ""), options: v.options.map(String), correctIndex: Number(v.correctIndex) || 0, explanation: v.explanation ? String(v.explanation) : "", shuffleQuestions: Boolean(v.shuffleQuestions), shuffleOptions: Boolean(v.shuffleOptions) };
      }
    } catch { /* not mcq */ }
    return null;
  };

  const seedFrom = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const seededShuffle = <T,>(arr: T[], seed: number) => { const a = [...arr]; let x = seed || 1; const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) / 4294967296); }; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const isJavaProject = projectFiles.length > 0;
  const mainClasses = useMemo(() => detectMainClasses(projectFiles), [projectFiles]);
  const activeProjectFile = useMemo(
    () => projectFiles.find((file) => file.path === activeFilePath) ?? projectFiles[0] ?? null,
    [projectFiles, activeFilePath],
  );
  const orderedExercises = useMemo(() => {
    const mcqs = exercises.filter((e) => parseMcq(e.starterCode));
    const doShuffleQ = mcqs.some((e) => parseMcq(e.starterCode)?.shuffleQuestions);
    if (!doShuffleQ || mcqs.length < 2) return exercises;
    const shuffledMcqs = seededShuffle(mcqs, seedFrom(`${user?.id ?? "anon"}|${assignmentId}|questions`));
    let mi = 0;
    return exercises.map((e) => (parseMcq(e.starterCode) ? shuffledMcqs[mi++] : e));
  }, [exercises, user?.id, assignmentId]);

  const activeExercise = orderedExercises.find((exercise) => exercise.id === activeExerciseId) ?? exercises.find((exercise) => exercise.id === activeExerciseId);
  const activeMcq = useMemo(() => {
    if (!activeExercise) return null;
    const base = parseMcq(activeExercise.starterCode);
    if (!base) return null;
    const seedBase = seedFrom(`${user?.id ?? "anon"}|${assignmentId}|${activeExercise.id}`);
    const optionOrder = base.shuffleOptions ? seededShuffle(base.options.map((_, i) => i), seedBase) : base.options.map((_, i) => i);
    const options = optionOrder.map((i) => base.options[i]);
    const correctIndex = optionOrder.indexOf(base.correctIndex); // displayed index (for UI only)
    return { ...base, options, correctIndex, optionOrder };
  }, [activeExercise, user?.id, assignmentId]);
  const activeCode = isJavaProject
    ? activeProjectFile?.content ?? ""
    : codeByExercise[activeExerciseId] ?? "";

  const saveVersion = useCallback(
    async (code: string, source: "autosave" | "manual" | "submission") => {
      if (!submissionId) return;
      versionRef.current += 1;
      trackVersion();
      await saveCodeVersion(submissionId, versionRef.current, code, source);
    },
    [submissionId, trackVersion],
  );

  saveVersionRef.current = saveVersion;

  useEffect(() => {
    if (!session || submitted) return;
    const interval = window.setInterval(() => {
      const code =
        projectFilesRef.current.length > 0
          ? concatenateProjectCode(projectFilesRef.current)
          : codeRef.current[activeRef.current];
      if (code) void saveVersionRef.current(code, "autosave");
    }, 30000);
    return () => window.clearInterval(interval);
  }, [session, submitted]);

  const handleCodeChange = (value: string) => {
    if (isJavaProject) {
      if (!activeProjectFile || !activeProjectFile.editable) return;
      const updated = projectFiles.map((file) =>
        file.path === activeProjectFile.path ? { ...file, content: value } : file,
      );
      setProjectFiles(updated);
      trackCodeChange();
      changesSinceVersionRef.current += 1;
      if (changesSinceVersionRef.current >= 20) {
        changesSinceVersionRef.current = 0;
        void saveVersion(concatenateProjectCode(updated), "autosave");
      }
      return;
    }

    if (!activeExerciseId) return;
    setCodeByExercise((previous) => ({ ...previous, [activeExerciseId]: value }));
    trackCodeChange();
    changesSinceVersionRef.current += 1;
    if (changesSinceVersionRef.current >= 20) {
      changesSinceVersionRef.current = 0;
      void saveVersion(value, "autosave");
    }
  };

  const switchExercise = (exerciseId: string) => {
    setActiveExerciseId(exerciseId);
    setActiveExercise(exerciseId);
    setOutput("");
  };

  const switchProjectFile = (file: ProjectFile) => {
    setActiveFilePath(file.path);
    setActiveExercise(file.path);
    if (hasJavaMainMethod(file.content)) {
      setSelectedMainClass(extractJavaClassName(file.path, file.content));
    }
  };

  const handleCompile = async () => {
    if (!assignment) return;
    if (isJavaProject) {
      setCompiling(true);
      const result = await compileJavaProject({
        files: projectFiles,
        mainClass: selectedMainClass,
      });
      setCompiling(false);
      setOutput(result.output);
      trackCompile();
      recordEvent(
        "compilation",
        result.ok ? "info" : "warning",
        `Compilation du projet Java (${selectedMainClass || "sans main"}) — ${result.mode}.`,
        { file: activeProjectFile?.path, mainClass: selectedMainClass, ok: result.ok },
      );
      return;
    }

    if (!activeCode.trim()) {
      setOutput("Le code est vide. Ajoutez une implémentation avant de compiler.");
      return;
    }
    setCompiling(true);
    const result = await compileCode(assignment.language, activeCode);
    setCompiling(false);
    setOutput(result.output);
    trackCompile();
    recordEvent(
      "compilation",
      result.ok ? "info" : "warning",
      `Compilation de ${activeExercise?.title ?? "l'exercice"} (${result.mode}).`,
      { exercise: activeExercise?.title, ok: result.ok },
    );
  };

  const compileExercise = async (exerciseId: string) => {
    if (!assignment || isJavaProject) return;
    const ex = exercises.find((e) => e.id === exerciseId);
    const code = codeByExercise[exerciseId] ?? "";
    setActiveExerciseId(exerciseId);
    setActiveExercise(exerciseId);
    if (!code.trim()) {
      const msg = "Le code est vide.";
      setTodoResults((prev) => ({
        ...prev,
        [exerciseId]: { compiled: false, output: msg, score: 0 },
      }));
      setOutput(msg);
      return;
    }
    setCompilingTodoId(exerciseId);
    const result = await compileCode(assignment.language, code);
    const starter = ex?.starterCode ?? "";
    const norm = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").replace(/#[^\n]*/g, "").replace(/\s+/g, "");
    const unchanged = norm(code) === norm(starter) && norm(starter).length > 0;
    const hasTodo = /(\bTO\s*DO\b|\bTODO\b|\bFIXME\b)/i.test(code);
    const passed = result.compiled && !unchanged && !hasTodo;
    const score = passed ? 1.5 : 0;
    const reason = !result.compiled
      ? "Ne compile pas (0/1.5)"
      : unchanged
        ? "Code non modifié (0/1.5)"
        : hasTodo
          ? "TODO encore présent (0/1.5)"
          : "Compile correctement (1.5/1.5)";
    const fullOutput = `[${ex?.title ?? "TODO"}] ${reason}\n\n${result.output}`;
    setTodoResults((prev) => ({
      ...prev,
      [exerciseId]: { compiled: result.compiled, output: fullOutput, score },
    }));
    setOutput(fullOutput);
    setCompilingTodoId(null);
    trackCompile();
    recordEvent(
      "compilation",
      result.ok ? "info" : "warning",
      `Compilation TODO "${ex?.title ?? exerciseId}" — ${result.mode}.`,
      { exercise: ex?.title, ok: result.ok, todoScore: score },
    );
  };

  const handleSubmit = () => {
    if (!session || !assignment || cheatTriggeredRef.current || submittingRef.current) return;
    setShowSubmitModal(true);
  };

  const confirmSubmit = async () => {
    if (!session || !assignment || cheatTriggeredRef.current || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);

    try {
      const code = isJavaProject
        ? concatenateProjectCode(projectFiles)
        : codeByExercise[activeExerciseId] ?? "";

      // Score QCM côté client
      const mcqExercises = orderedExercises.filter((ex) => parseMcq(ex.starterCode));
      const codeExercises = orderedExercises.filter((ex) => !parseMcq(ex.starterCode));
      const mcqMax = mcqExercises.reduce((s, ex) => s + (ex.points || 0), 0);
      const mcqEarned = mcqExercises.reduce((s, ex) => {
        const mcq = parseMcq(ex.starterCode);
        if (!mcq) return s;
        const answer = codeByExercise[ex.id];
        return s + (answer === String(mcq.correctIndex) ? (ex.points || 0) : 0);
      }, 0);

      let aiGrade: { score: number; maxScore: number; feedback: string; gradeReport?: any; aiGradeScore?: number | null } = {
        score: 0, maxScore: 20, feedback: "",
      };

      if (isJavaProject || codeExercises.length > 0) {
        const graded = await gradeSubmissionWithAi({
          assignmentTitle: assignment.title,
          assignmentDescription: assignment.description,
          language: assignment.language,
          exercises: (isJavaProject ? exercises : codeExercises).map((ex) => ({
            title: ex.title,
            description: ex.description,
            starterCode: ex.starterCode,
            studentCode: isJavaProject ? undefined : (codeByExercise[ex.id] ?? ""),
          })),
          code,
          projectFiles: isJavaProject ? projectFiles : undefined,
          testCases: isJavaProject ? assignment.test_cases ?? [] : undefined,
          mainClass: isJavaProject ? selectedMainClass : undefined,
        });
        aiGrade = graded;
      }

      // Combine MCQ + code
      let finalScore = aiGrade.score;
      let finalMax = aiGrade.maxScore ?? 20;
      let feedback = aiGrade.feedback || "";
      if (mcqExercises.length > 0 && !isJavaProject) {
        if (codeExercises.length === 0) {
          finalScore = mcqEarned;
          finalMax = mcqMax || 20;
          const detail = mcqExercises.map((ex, i) => {
            const mcq = parseMcq(ex.starterCode)!;
            const ok = (codeByExercise[ex.id] ?? "") === String(mcq.correctIndex);
            return `QCM ${i + 1}: ${ok ? "correct" : "incorrect"} (${ok ? ex.points : 0}/${ex.points})`;
          }).join(" · ");
          feedback = `QCM corrigé automatiquement. ${mcqEarned}/${finalMax}. ${detail}`;
        } else {
          const codeMax = Math.max(0, 20 - mcqMax);
          const codeScaled = Math.round(((aiGrade.score / (aiGrade.maxScore || 20)) * codeMax) * 100) / 100;
          finalScore = Math.round((mcqEarned + codeScaled) * 100) / 100;
          finalMax = 20;
          feedback = `QCM: ${mcqEarned}/${mcqMax}. Code: ${codeScaled}/${codeMax}. ${aiGrade.feedback || ""}`.trim();
        }
      }

      const filesMap = isJavaProject
        ? Object.fromEntries(projectFiles.map((file) => [file.path, file.content]))
        : undefined;

      trackSubmission();
      recordEvent("submission", "info", "Soumission finale de l'évaluation.", {
        exercise: isJavaProject ? assignment.title : activeExercise?.title,
      });
      await saveVersion(code, "submission");
      if (submissionId) {
        await updateSubmissionCode(submissionId, code, {
          files: filesMap,
          gradeReport: aiGrade.gradeReport,
          gradeScore: finalScore,
          gradeMax: finalMax,
          aiGradeScore: finalScore,
          aiGradeFeedback: feedback,
          aiGradedAt: new Date().toISOString(),
          teacherGradeStatus: "pending",
          status: "submitted",
        });
      }

      await updateSessionStatus(session.id, "submitted");
      if (submissionId) {
        void analyzeSubmissionRemote(submissionId);
      }
      endBehavior();
      camera.stop();
      setShowSubmitModal(false);
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // fullscreen may be blocked by the browser
    }
  };

  const multipleFaceEvents = events.filter((event) => event.type === "multiple_faces").length;
  const recentEvents = events.slice(-8).reverse();
  const alternativeMode = Boolean(consent?.alternativeProcedure);

  if (!ready) {
    return (
      <div className="card p-10 text-center">
        {initError ? (
          <>
            <CircleAlert className="mx-auto h-8 w-8 text-red-500" />
            <p className="mt-3 text-sm text-red-700">{initError}</p>
            <Link href="/student" className="btn btn-secondary mt-5">
              Retour à l'espace étudiant
            </Link>
          </>
        ) : (
          <>
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-esprit-red" />
            <p className="mt-3 text-sm text-[#6b7280]">Initialisation de la session surveillée…</p>
          </>
        )}
      </div>
    );
  }

  if (alreadyOutcome?.completed) {
    const published = Boolean(assignment?.grades_published);
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div
          className={`card p-8 text-center ${
            alreadyOutcome.cheated ? "border-red-200 bg-red-50/40" : ""
          }`}
        >
          {alreadyOutcome.cheated ? (
            <Ban className="mx-auto h-10 w-10 text-red-600" />
          ) : (
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          )}
          <h1 className="mt-3 text-2xl font-bold">
            {alreadyOutcome.cheated
              ? "Session annulée — Tricherie détectée"
              : "Évaluation déjà soumise"}
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-[#6b7280]">
            {alreadyOutcome.cheated
              ? "Un changement d'onglet a été détecté lors de votre passage. La note 0 / 20 a été enregistrée et un second passage est impossible."
              : "Vous avez déjà soumis votre travail. Vous n'avez accès à cette évaluation qu'une seule fois."}
          </p>
          <div className="mx-auto mt-5 max-w-md rounded-xl border border-[#e4e4e7] bg-white p-4 text-sm">
            {published ? (
              <p className="font-semibold">
                Note finale :{" "}
                <span className="font-mono text-base text-esprit-red">
                  {alreadyOutcome.gradeScore !== null ? `${alreadyOutcome.gradeScore} / 20` : "En attente"}
                </span>
              </p>
            ) : (
              <p className="flex items-center justify-center gap-2 text-xs text-[#6b7280]">
                <Lock className="h-4 w-4 shrink-0" />
                La note finale sur 20 n&apos;est pas visible avant sa publication par votre enseignant.
              </p>
            )}
          </div>
          <Link href="/student" className="btn btn-secondary mt-5">
            Retour à l&apos;espace étudiant
          </Link>
        </div>
      </div>
    );
  }

  if (submitted || cheatedTerminated) {
    return (
      <div className="space-y-6">
        <div
          className={`card p-8 text-center ${
            cheatedTerminated ? "border-red-200 bg-red-50/40" : ""
          }`}
        >
          {cheatedTerminated ? (
            <Ban className="mx-auto h-10 w-10 text-red-600" />
          ) : (
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
          )}
          <h1 className="mt-3 text-2xl font-bold">
            {cheatedTerminated ? "Session interrompue — Tricherie détectée" : "Travail soumis"}
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-[#6b7280]">
            {cheatedTerminated
              ? "Vous avez changé d'onglet pendant l'évaluation. Conformément aux règles de l'examen, votre session est définitivement fermée pour tricherie et la note 0 / 20 a été attribuée."
              : "Votre travail a bien été enregistré. Vous avez utilisé votre passage unique pour cette évaluation."}
          </p>
          <div className="mx-auto mt-5 max-w-md rounded-xl border border-[#e4e4e7] bg-white px-4 py-3 text-xs text-[#52525b]">
            <span className="flex items-center justify-center gap-2">
              <Lock className="h-4 w-4 shrink-0 text-[#6b7280]" />
              La note finale sur 20 sera visible dans votre espace étudiant dès publication par votre enseignant.
            </span>
          </div>
          <Link href="/student" className="btn btn-secondary mt-5">
            Retour à l&apos;espace étudiant
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard label="Changements d'onglet" value={tab.tabSwitches} />
          <StatCard label="Temps hors page" value={formatDuration(tab.awaySeconds)} />
          <StatCard label="Alertes caméra" value={camera.alerts} />
          <StatCard label="Durée totale" value={formatClock(elapsed)} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {warning && (
        <div
          className={`fixed left-3 right-3 top-16 z-50 animate-slide-up rounded-xl border p-4 shadow-2xl sm:left-auto sm:right-4 sm:top-20 sm:max-w-md ${
            warning.severity === "critical"
              ? "border-red-300 bg-red-50 text-red-700"
              : warning.severity === "suspicious"
                ? "border-orange-300 bg-orange-50 text-orange-700"
                : "border-amber-300 bg-amber-50 text-amber-700"
          }`}
          role="alert"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="flex-1 text-sm">
              <p className="font-semibold">
                {warning.severity === "critical"
                  ? "Alerte importante"
                  : warning.severity === "suspicious"
                    ? "Comportement suspect"
                    : "Avertissement"}
              </p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">{warning.message}</p>
            </div>
            <button type="button" onClick={dismissWarning} className="rounded p-1 hover:bg-black/5">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <header className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/student" className="shrink-0 rounded-lg p-2 text-[#6b7280] hover:bg-[#f1f2f4] hover:text-[#18181b]">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-esprit-ink">
              {assignment ? assignmentTypeLabel(assignment.type) : "Évaluation"}
            </p>
            <h1 className="truncate text-base font-semibold sm:text-lg">{assignment?.title}</h1>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <div className="sm:text-right">
            <p className="text-[10px] uppercase tracking-wider text-[#6b7280] sm:text-[11px]">
              Temps écoulé
            </p>
            <p className="font-mono text-lg font-bold text-[#18181b] sm:text-xl">
              {formatClock(elapsed)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-secondary" onClick={toggleFullscreen} title="Plein écran">
              <Maximize className="h-4 w-4" />
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSubmit}>
              <Send className="h-4 w-4" />
              Soumettre
            </button>
          </div>
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {!isJavaProject && exercises.length > 0 && (() => {
            const rawMcqs = exercises.filter((e) => parseMcq(e.starterCode));
            const mcqCount = rawMcqs.length;
            const codeCount = exercises.length - mcqCount;
            // Si on est sur un QCM, on ne montre pas la liste globale (navigation via Suivant/Précédent uniquement)
            if (activeMcq) {
              return (
                <div className="card p-3">
                  <p className="text-xs font-semibold text-[#3f3f46]">
                    QCM — répondez puis cliquez sur « Suivant ». {codeCount > 0 ? `(${codeCount} exercice(s) code après)` : ""}
                  </p>
                </div>
              );
            }
            return (
            <div className="card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#3f3f46]">
                  {codeCount > 0 ? "Barème code: 1,5 pt par exercice compilé" : "QCM"}{mcqCount > 0 ? ` · ${mcqCount} QCM` : ""}
                </p>
                {codeCount > 0 && (
                <p className="text-xs text-[#6b7280]">
                  Score code:{" "}
                  <span className="font-semibold text-[#18181b]">
                    {exercises.filter((e)=>!parseMcq(e.starterCode)).reduce((sum, ex) => sum + (todoResults[ex.id]?.score ?? 0), 0).toFixed(1)}
                    {" / "}
                    {(codeCount * 1.5).toFixed(1)}
                  </span>
                </p>
                )}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {exercises.filter((e)=>!parseMcq(e.starterCode)).map((exercise, index) => {
                  const res = todoResults[exercise.id];
                  const active = exercise.id === activeExerciseId;
                  return (
                    <div key={exercise.id} className={`rounded-lg border p-2.5 transition ${active ? "border-esprit-red/60 bg-esprit-red/5" : "border-[#e4e4e7] bg-white"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => switchExercise(exercise.id)} className="min-w-0 text-left">
                          <p className="truncate text-xs font-semibold text-[#18181b]">Exercice {index + 1} — {exercise.title || `Exercice ${index + 1}`}</p>
                          <p className="mt-0.5 text-[11px] text-[#6b7280]">{res ? (res.score > 0 ? "Validé (compile)" : "Non validé") : "Non testé"} · {exercise.points || 1.5} pt(s)</p>
                        </button>
                        <button type="button" className="btn btn-secondary shrink-0 px-2 py-1 text-[11px]" onClick={() => void compileExercise(exercise.id)} disabled={compilingTodoId === exercise.id || submitting} title="Compiler et exécuter ce code">
                          {compilingTodoId === exercise.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Run
                        </button>
                      </div>
                      {res && (<p className={`mt-1.5 text-[11px] ${res.score > 0 ? "text-emerald-700" : "text-amber-700"}`}>{res.score > 0 ? "✅ 1.5/1.5" : "❌ 0/1.5"} {res.compiled ? "compilé" : "erreur compilation"}</p>)}
                    </div>
                  );
                })}
              </div>
            </div>
            );
          })()}

          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e4e7] px-4 py-3">
              <div className="min-w-0">
                {isJavaProject ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <FolderTree className="h-4 w-4 text-esprit-red" />
                    <h2 className="truncate font-mono text-sm font-semibold">
                      {activeProjectFile?.path}
                    </h2>
                    {activeProjectFile && !activeProjectFile.editable && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#e4e4e7] bg-[#f1f2f4] px-2 py-0.5 text-[10px] font-semibold text-[#52525b]">
                        <Lock className="h-3 w-3" />
                        Lecture seule
                      </span>
                    )}
                  </div>
                ) : (
                  <>
                    <h2 className="text-sm font-semibold">{activeExercise?.title}</h2>
                    <p className="mt-0.5 text-xs text-[#6b7280]">{activeExercise?.description}</p>
                  </>
                )}
              </div>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {isJavaProject && mainClasses.length > 0 && (
                  <select
                    className="w-full rounded-lg border border-[#e4e4e7] bg-white px-2.5 py-1.5 font-mono text-xs sm:w-auto"
                    value={selectedMainClass}
                    onChange={(event) => setSelectedMainClass(event.target.value)}
                  >
                    {mainClasses.map((mc) => (
                      <option key={mc.mainClass} value={mc.mainClass}>
                        {mc.mainClass}
                      </option>
                    ))}
                  </select>
                )}
                {!activeMcq && (
                <button
                  type="button"
                  className="btn btn-secondary w-full sm:w-auto"
                  onClick={handleCompile}
                  disabled={compiling || submitting}
                >
                  {compiling ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Compiler &amp; Exécuter
                </button>
                )}
              </div>
            </div>

            {activeMcq ? (() => {
              const rawMcqs = orderedExercises.filter((e) => parseMcq(e.starterCode));
              const doShuffleQ = rawMcqs.some((e) => parseMcq(e.starterCode)?.shuffleQuestions);
              const mcqList = doShuffleQ ? seededShuffle(rawMcqs, seedFrom(`${user?.id ?? "anon"}|${assignmentId}|questions`)) : rawMcqs;
              const pos = Math.max(0, mcqList.findIndex((e) => e.id === activeExerciseId));
              const go = (nextPos: number) => {
                const target = mcqList[nextPos];
                if (target) { switchExercise(target.id); setMcqIndex(nextPos); }
              };
              return (
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#6b7280]">QCM {pos + 1} / {mcqList.length}</p>
                  <p className="text-xs text-[#6b7280]">{activeExercise?.points ?? 0} pt(s)</p>
                </div>
                <p className="text-sm font-medium text-[#18181b] whitespace-pre-wrap">{activeMcq.question}</p>
                <div className="space-y-2">
                  {activeMcq.options.map((opt, oi) => {
                    const originalIndex = activeMcq.optionOrder ? activeMcq.optionOrder[oi] : oi;
                    const selected = (codeByExercise[activeExerciseId] ?? "") === String(originalIndex);
                    return (
                      <label key={oi} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${selected ? "border-esprit-red bg-esprit-red/5 text-[#18181b]" : "border-[#e4e4e7] bg-white hover:bg-[#fafafa]"}`}>
                        <input
                          type="radio"
                          name={`mcq-${activeExerciseId}`}
                          checked={selected}
                          onChange={() => {
                            const originalIndex = activeMcq.optionOrder ? activeMcq.optionOrder[oi] : oi;
                            setCodeByExercise((prev) => ({ ...prev, [activeExerciseId]: String(originalIndex) }));
                            recordEvent("code_version", "info", `Réponse QCM sélectionnée (${activeExercise?.title ?? ""}).`, { exercise: activeExercise?.title, option: originalIndex });
                          }}
                        />
                        <span>{opt}</span>
                      </label>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="text-xs text-[#6b7280]">{(codeByExercise[activeExerciseId] ?? "") !== "" ? "Réponse enregistrée" : "Choisissez une réponse"}</span>
                  {pos < mcqList.length - 1 ? (
                    <button type="button" className="btn btn-primary" onClick={() => go(pos + 1)}>Suivant</button>
                  ) : (
                    <span className="text-xs font-semibold text-emerald-700">Dernier QCM</span>
                  )}
                </div>
              </div>
              );
            })() : (
            <div className={isJavaProject ? "grid lg:grid-cols-[230px_1fr]" : ""}>
              {isJavaProject && (
                <aside className="border-b border-[#e4e4e7] bg-[#fafafa] p-2.5 lg:border-b-0 lg:border-r">
                  <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                    Fichiers du projet ({projectFiles.length})
                  </p>
                  <ul className="max-h-44 space-y-1 overflow-y-auto lg:max-h-[410px]">
                    {projectFiles.map((file) => (
                      <li key={file.path}>
                        <button
                          type="button"
                          onClick={() => switchProjectFile(file)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                            file.path === activeProjectFile?.path
                              ? "bg-esprit-red/15 font-semibold text-esprit-red"
                              : "text-[#3f3f46] hover:bg-[#f1f2f4]"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate font-mono text-[11px]">{file.path}</span>
                          </span>
                          {!file.editable && <Lock className="h-3 w-3 shrink-0 text-[#9ca3af]" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                </aside>
              )}

              <div className="h-[320px] sm:h-[400px] lg:h-[430px]">
                <CodeEditor
                  language={assignment?.language ?? "java"}
                  value={activeCode}
                  readOnly={isJavaProject && Boolean(activeProjectFile && !activeProjectFile.editable)}
                  onChange={handleCodeChange}
                  onPaste={() =>
                    recordEvent(
                      "code_paste",
                      "info",
                      "Collage de code détecté dans l'éditeur.",
                      { exercise: isJavaProject ? activeProjectFile?.path : activeExercise?.title },
                    )
                  }
                />
              </div>
            </div>
            )}

            {!activeMcq && (
            <div className="border-t border-[#e4e4e7] bg-[#f7f7f8] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#6b7280]">
                <Code2 className="h-3.5 w-3.5" />
                Sortie du compilateur
              </div>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-[#3f3f46]">
                {output ||
                  (isJavaProject
                    ? "Cliquez sur « Compiler & Exécuter » pour compiler tout le projet Java et exécuter la classe sélectionnée."
                    : "Aucune compilation lancée.")}
              </pre>
            </div>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <div className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Camera className="h-4 w-4 text-esprit-ink" />
                Surveillance caméra
              </h2>
              {camera.status === "granted" ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                  <span className="recording-dot h-1.5 w-1.5 rounded-full bg-red-500" />
                  Active
                </span>
              ) : (
                <span className="rounded-full border border-[#e4e4e7] bg-[#f1f2f4] px-2 py-0.5 text-[11px] text-[#6b7280]">
                  {alternativeMode ? "Alternative" : "Inactive"}
                </span>
              )}
            </div>

            <div className="relative mt-3 aspect-video overflow-hidden rounded-lg border border-[#e4e4e7] bg-black">
              <video
                ref={camera.videoRef}
                muted
                playsInline
                className={`h-full w-full object-cover ${camera.status === "granted" ? "opacity-100" : "opacity-0"}`}
              />
              {camera.status !== "granted" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                  {alternativeMode ? (
                    <CameraOff className="h-7 w-7 text-[#6b7280]" />
                  ) : (
                    <Camera className="h-7 w-7 text-[#6b7280]" />
                  )}
                  <p className="text-xs text-[#6b7280]">
                    {alternativeMode
                      ? "Procédure alternative : surveillance visuelle désactivée."
                      : camera.status === "requesting"
                        ? "Demande d'accès à la caméra…"
                        : camera.status === "denied"
                          ? "Accès caméra refusé."
                          : camera.status === "unavailable"
                            ? "Caméra indisponible."
                            : "Caméra en attente."}
                  </p>
                </div>
              )}
              {camera.status === "granted" && (
                <div className="absolute bottom-2 left-2 flex flex-wrap gap-1.5">
                  <span className="rounded bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {camera.faceCount > 0 ? `Visage : oui` : "Visage : non"}
                  </span>
                  <span className="rounded bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {camera.gazeAway ? "Regard : hors écran" : "Regard : écran"}
                  </span>
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#6b7280]">
              <p className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" /> Visages : {camera.faceCount}
              </p>
              <p className="flex items-center gap-1.5">
                {camera.gazeAway ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {camera.gazeAway ? "Hors écran" : "Sur l'écran"}
              </p>
              <p className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> Modèle : {camera.modelReady ? "actif" : "n/a"}
              </p>
              <p className="flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" /> Alertes : {camera.alerts}
              </p>
            </div>

            {camera.error && <p className="mt-3 text-[11px] leading-relaxed text-amber-700">{camera.error}</p>}
            {!effectiveSettings.camera_monitoring_enabled && (
              <p className="mt-3 text-[11px] leading-relaxed text-[#6b7280]">
                La surveillance caméra est désactivée par l'enseignant pour cette évaluation.
              </p>
            )}
            <p className="mt-3 text-[10px] leading-relaxed text-[#6b7280]">
              Traitement local uniquement. Aucune vidéo n'est enregistrée ou transmise. Aucune
              reconnaissance faciale n'est effectuée.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Onglets" value={tab.tabSwitches} tone={tab.tabSwitches >= 3 ? "danger" : "default"} />
            <StatCard label="Hors page" value={formatDuration(tab.awaySeconds)} />
            <StatCard label="Alertes caméra" value={camera.alerts} tone={camera.alerts > 0 ? "warning" : "default"} />
            <StatCard label="Événements" value={events.length} />
          </div>

          <div className="card p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <MonitorCheck className="h-4 w-4 text-esprit-red" />
              Comportement
            </h2>
            <dl className="mt-3 space-y-1.5 text-xs text-[#6b7280]">
              <div className="flex justify-between">
                <dt>Compilations</dt>
                <dd className="font-semibold text-[#18181b]">{behavior.compilations}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Soumissions</dt>
                <dd className="font-semibold text-[#18181b]">{behavior.submissions}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Modifications</dt>
                <dd className="font-semibold text-[#18181b]">{behavior.codeChanges}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Versions enregistrées</dt>
                <dd className="font-semibold text-[#18181b]">{behavior.versions}</dd>
              </div>
              {Object.entries(behavior.perExerciseSeconds).map(([exerciseId, seconds]) => {
                const exercise = exercises.find((item) => item.id === exerciseId);
                return (
                  <div key={exerciseId} className="flex justify-between">
                    <dt>{exercise?.title ?? exerciseId}</dt>
                    <dd className="font-semibold text-[#18181b]">{formatClock(seconds)}</dd>
                  </div>
                );
              })}
            </dl>
          </div>

          <div className="card p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Événements récents</h2>
              <span className="text-[11px] text-[#6b7280]">{events.length} au total</span>
            </div>
            <div className="mt-3 space-y-2">
              {recentEvents.length === 0 && (
                <p className="text-xs text-[#6b7280]">Aucun événement pour le moment.</p>
              )}
              {recentEvents.map((event) => (
                <div key={event.id} className="rounded-lg border border-[#e4e4e7] bg-[#f7f7f8] p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityBadge severity={event.severity} />
                    <span className="text-[10px] text-[#6b7280]">{formatTime(event.timestamp)}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-[#3f3f46]">{event.description}</p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <p className="text-center text-[11px] text-[#6b7280]">
        {effectiveSettings.tab_monitoring_enabled
          ? "Rappel : tout changement d'onglet entraîne immédiatement l'annulation de l'examen pour tricherie et la note 0 / 20."
          : multipleFaceEvents > 0
            ? "Plusieurs visages ont été détectés. Ces alertes seront examinées par votre enseignant."
            : "Passage unique. La note finale sur 20 sera visible après publication par votre enseignant."}
      </p>

      {showSubmitModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#e4e4e7] bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-bold">Confirmer la soumission finale</h2>
            <p className="mt-2 text-sm text-[#6b7280]">
              Cette action est définitive : vous n&apos;avez droit qu&apos;à un seul passage pour
              cette évaluation. Votre note finale sur 20 restera masquée jusqu&apos;à sa publication
              par l&apos;enseignant.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowSubmitModal(false)}
                disabled={submitting}
              >
                Annuler
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void confirmSubmit()}
                disabled={submitting}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submitting ? "Envoi…" : "Soumettre définitivement"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ExamPage() {
  return (
    <AuthGuard role="student">
      <ExamContent />
    </AuthGuard>
  );
}
