"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowUpRight,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileArchive,
  FileCode2,
  FolderCode,
  Loader2,
  Play,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { CodeEditor } from "@/components/CodeEditor";
import { SectionHeading } from "@/components/ui";
import {
  assignAssignmentToClass,
  compileCode,
  compileJavaProject,
  createAssignment,
  createExercise,
  deleteAssignment,
  duplicateAssignment,
  fetchClasses,
  fetchTeacherAssignments,
  gradeJavaProject,
  publishAssignmentGrades,
  type CompileResult,
  type JavaCompileResponse,
} from "@/lib/data";
import { detectMainClasses, parseJavaZipFile } from "@/lib/java/zipProject";
import type {
  Assignment,
  AssignmentType,
  ClassRoom,
  CodeLanguage,
  JavaGradeReport,
  JavaMatchMode,
  JavaTestCase,
  ProjectFile,
} from "@/types/integrity";

const TYPE_LABEL: Record<AssignmentType, string> = {
  exam: "Examen",
  td: "TD évalué",
  project: "Projet",
};

const LANGUAGES: Array<{ value: CodeLanguage; label: string }> = [
  { value: "java", label: "Java" },
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
  { value: "javascript", label: "JavaScript" },
];

const MATCH_MODES: Array<{ value: JavaMatchMode; label: string }> = [
  { value: "contains", label: "Contient les lignes attendues" },
  { value: "lines", label: "Correspondance ligne par ligne" },
  { value: "exact", label: "Sortie exacte" },
  { value: "regex", label: "Expression régulière (regex)" },
  { value: "compile_only", label: "Compilation & exécution sans erreur" },
];

function AssignmentsContent() {
  const searchParams = useSearchParams();
  const initialClassId = searchParams.get("classId") ?? "";

  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterClassId, setFilterClassId] = useState<string>(initialClassId || "all");

  const [mode, setMode] = useState<"java_zip" | "single">("java_zip");
  const [classId, setClassId] = useState<string>(initialClassId);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<AssignmentType>("project");
  const [language, setLanguage] = useState<CodeLanguage>("java");
  const [duration, setDuration] = useState("90");

  // Java ZIP project state
  const [zipFileName, setZipFileName] = useState("");
  const [projectFiles, setProjectFiles] = useState<ProjectFile[]>([]);
  const [activeFilePath, setActiveFilePath] = useState("");
  const [testCases, setTestCases] = useState<JavaTestCase[]>([]);
  const [selectedMainClass, setSelectedMainClass] = useState("");
  const [zipParsing, setZipParsing] = useState(false);
  const [solutionGenerating, setSolutionGenerating] = useState(false);
  const [compileTesting, setCompileTesting] = useState(false);
  const [compilePreview, setCompilePreview] = useState<JavaCompileResponse | null>(null);
  const [gradePreview, setGradePreview] = useState<JavaGradeReport | null>(null);

  // Single-exercise fallback state
  const [exerciseTitle, setExerciseTitle] = useState("");
  const [exerciseDescription, setExerciseDescription] = useState("");
  const [starterCode, setStarterCode] = useState("");
  const [points, setPoints] = useState("20");
  const [singleCompileTesting, setSingleCompileTesting] = useState(false);
  const [singleCompilePreview, setSingleCompilePreview] = useState<CompileResult | null>(null);

  // AI decomposition
  const [examStatement, setExamStatement] = useState("");
  const [examCorrection, setExamCorrection] = useState("");
  const [decomposing, setDecomposing] = useState(false);
  const [decomposeError, setDecomposeError] = useState<string | null>(null);
  const [correctionNotes, setCorrectionNotes] = useState<string | null>(null);
  const [suggestedExercises, setSuggestedExercises] = useState<Array<{title:string;description:string;starterCode:string;points:number}>>([]);
  const [statementPdfName, setStatementPdfName] = useState<string | null>(null);
  const [correctionPdfName, setCorrectionPdfName] = useState<string | null>(null);
  const [parsingPdf, setParsingPdf] = useState<"statement" | "correction" | null>(null);

  function sanitizeFileName(name: string, fallback: string): string {
    const base = (name || fallback)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 40) || fallback;
    return base;
  }
  function buildProjectFilesFromExercises(
    exercises: Array<{ title: string; description: string; starterCode: string; points: number }>,
    lang: CodeLanguage,
  ): ProjectFile[] {
    const ext = lang === "python" ? "py" : lang === "c" ? "c" : lang === "cpp" ? "cpp" : lang === "javascript" ? "js" : "java";
    const used = new Set<string>();
    return exercises.map((ex, i) => {
      const raw = sanitizeFileName(ex.title || `Exercice_${i + 1}`, `Exercice_${i + 1}`);
      let name = raw;
      let n = 2;
      while (used.has(name.toLowerCase())) { name = `${raw}_${n++}`; }
      used.add(name.toLowerCase());
      let content = ex.starterCode || "";
      const cleanDesc = ex.description.replace(/\*\//g, "* /").trim();
      if (lang === "java") {
        const className = /^[A-Za-z_]/.test(name) ? name : `Exercice${i + 1}`;
        const header = `/*\n * ${ex.title}\n *\n * ${cleanDesc.split("\n").join("\n * ")}\n */\n`;
        const body = `public class ${className} {\n\n}\n`;
        return { path: `${className}.java`, content: header + body, editable: true };
      }
      if (lang === "python") {
        const header = `"""\n${ex.title}\n\n${ex.description.trim()}\n"""\n\n`;
        return { path: `${name}.${ext}`, content: header, editable: true };
      }
      const header = `/*\n * ${ex.title}\n *\n * ${cleanDesc.split("\n").join("\n * ")}\n */\n\n`;
      return { path: `${name}.${ext}`, content: header, editable: true };
    });
  }

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<{
    id: string;
    assignedClassName: string | null;
  } | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [assignTargetById, setAssignTargetById] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [loadedClasses, loadedAssignments] = await Promise.all([
      fetchClasses(),
      fetchTeacherAssignments(),
    ]);
    setClasses(loadedClasses);
    setAssignments(loadedAssignments);
    setClassId((prev) => prev || initialClassId || "");
    setLoading(false);
  }, [initialClassId]);

  useEffect(() => {
    void load();
  }, [load]);

  const classMap = useMemo(
    () => new Map(classes.map((item) => [item.id, item.name])),
    [classes],
  );

  const mainClasses = useMemo(() => detectMainClasses(projectFiles), [projectFiles]);
  const activeFile = useMemo(
    () => projectFiles.find((file) => file.path === activeFilePath) ?? projectFiles[0] ?? null,
    [projectFiles, activeFilePath],
  );

  const unassignedCount = useMemo(
    () => assignments.filter((item) => !item.class_id).length,
    [assignments],
  );

  const filteredAssignments = useMemo(() => {
    if (filterClassId === "all") return assignments;
    if (filterClassId === "unassigned") return assignments.filter((item) => !item.class_id);
    return assignments.filter((item) => item.class_id === filterClassId);
  }, [assignments, filterClassId]);

  const handleZipUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setZipParsing(true);
    setCreateError(null);
    setCompilePreview(null);
    setGradePreview(null);
    try {
      const parsed = await parseJavaZipFile(file);
      setZipFileName(file.name);
      setProjectFiles(parsed.files);
      setActiveFilePath(parsed.files[0]?.path ?? "");
      setTestCases(parsed.suggestedTests);
      setSelectedMainClass(parsed.mainClasses[0]?.mainClass ?? "");
      if (!title.trim()) setTitle(parsed.projectName);
      if (!description.trim()) {
        setDescription(
          `Projet Java multi-fichiers (${parsed.files.length} fichier(s), ${parsed.mainClasses.length} point(s) d'entrée).`,
        );
      }
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Lecture de l'archive ZIP impossible.");
    } finally {
      setZipParsing(false);
    }
  };

  const handleSolutionZip = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (testCases.length === 0) {
      setCreateError("Ajoutez au moins un cas de test avec une classe main avant d'importer une solution.");
      return;
    }

    setSolutionGenerating(true);
    setCreateError(null);
    try {
      const parsedSolution = await parseJavaZipFile(file);
      const updated = await Promise.all(
        testCases.map(async (tc) => {
          if (!tc.mainClass.trim()) return tc;
          const run = await compileJavaProject({
            files: parsedSolution.files,
            mainClass: tc.mainClass,
            stdin: tc.stdin ?? "",
          });
          if (!run.compiled || run.exitCode !== 0) return tc;
          return {
            ...tc,
            expectedOutput: run.stdout.trim(),
            matchMode: run.stdout.trim() ? ("contains" as JavaMatchMode) : tc.matchMode,
          };
        }),
      );
      setTestCases(updated);
    } catch (error) {
      setCreateError(
        error instanceof Error ? error.message : "Impossible d'exécuter le ZIP solution.",
      );
    } finally {
      setSolutionGenerating(false);
    }
  };

  const updateProjectFileContent = (content: string) => {
    if (!activeFile) return;
    setProjectFiles((previous) =>
      previous.map((file) => (file.path === activeFile.path ? { ...file, content } : file)),
    );
  };

  const toggleFileEditable = (path: string) => {
    setProjectFiles((previous) =>
      previous.map((file) => (file.path === path ? { ...file, editable: !file.editable } : file)),
    );
  };

  const addTestCase = () => {
    const index = testCases.length + 1;
    setTestCases((previous) => [
      ...previous,
      {
        id: `test-${Date.now()}-${index}`,
        name: `Test ${index}`,
        mainClass: mainClasses[0]?.mainClass ?? "",
        expectedOutput: "",
        matchMode: "contains",
        stdin: "",
        points: 5,
        forbidTodo: true,
      },
    ]);
  };

  const updateTestCase = (id: string, patch: Partial<JavaTestCase>) => {
    setTestCases((previous) =>
      previous.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const removeTestCase = (id: string) => {
    setTestCases((previous) => previous.filter((item) => item.id !== id));
  };

  const testCompileNow = async () => {
    if (projectFiles.length === 0) return;
    setCompileTesting(true);
    setCompilePreview(null);
    setGradePreview(null);
    try {
      const result = await compileJavaProject({
        files: projectFiles,
        mainClass: selectedMainClass,
      });
      setCompilePreview(result);
    } finally {
      setCompileTesting(false);
    }
  };

  const testSingleCompileNow = async () => {
    setSingleCompileTesting(true);
    setSingleCompilePreview(null);
    try {
      const result = await compileCode(language, starterCode);
      setSingleCompilePreview(result);
    } finally {
      setSingleCompileTesting(false);
    }
  };

  const testGradeNow = async () => {
    if (projectFiles.length === 0) return;
    setCompileTesting(true);
    setCompilePreview(null);
    setGradePreview(null);
    try {
      const report = await gradeJavaProject({
        files: projectFiles,
        testCases,
        mainClass: selectedMainClass,
      });
      setGradePreview(report);
    } finally {
      setCompileTesting(false);
    }
  };

  const handlePdfUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    target: "statement" | "correction",
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setParsingPdf(target);
    setDecomposeError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/parse-pdf", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Lecture du PDF impossible.");
      const text = String(data?.text ?? "").trim();
      if (!text) throw new Error("Aucun texte extrait du PDF (PDF scanné ?).");
      if (target === "statement") {
        setExamStatement((prev) => (prev.trim() ? `${prev}\n\n${text}` : text));
        setStatementPdfName(file.name);
      } else {
        setExamCorrection((prev) => (prev.trim() ? `${prev}\n\n${text}` : text));
        setCorrectionPdfName(file.name);
      }
    } catch (err) {
      setDecomposeError(err instanceof Error ? err.message : "Lecture du PDF impossible.");
    } finally {
      setParsingPdf(null);
    }
  };

  const decomposeExam = async () => {
    if (!examStatement.trim()) {
      setDecomposeError("Fournissez l'énoncé de l'examen (PDF ou texte).");
      return;
    }
    setDecomposing(true);
    setDecomposeError(null);
    setCorrectionNotes(null);
    try {
      const res = await fetch("/api/decompose-exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statement: examStatement,
          correction: examCorrection,
          language: mode === "java_zip" ? "java" : language,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Décomposition impossible.");
      if (data.title && !title.trim()) setTitle(String(data.title));
      if (data.description && !description.trim()) setDescription(String(data.description));
      const exercises = Array.isArray(data.exercises) ? data.exercises : [];
      setSuggestedExercises(exercises.map((e: any) => ({
        title: String(e.title ?? ""),
        description: String(e.description ?? ""),
        starterCode: String(e.starterCode ?? ""),
        points: Math.max(0, Number(e.points) || 0),
      })));
      // For single mode, also prefill the first exercise fields
      if (mode === "single" && exercises[0]) {
        setExerciseTitle(String(exercises[0].title ?? ""));
        setExerciseDescription(String(exercises[0].description ?? ""));
        setStarterCode(String(exercises[0].starterCode ?? ""));
        setPoints(String(exercises[0].points ?? "20"));
      }
      // For java mode, merge suggested tests
      if (mode === "java_zip" && Array.isArray(data.tests) && data.tests.length > 0) {
        const mapped = data.tests.map((t: any, i: number) => ({
          id: `ai-test-${Date.now()}-${i}`,
          name: String(t.name ?? `Test ${i + 1}`),
          mainClass: String(t.mainClass ?? (mainClasses[0]?.mainClass ?? "")),
          expectedOutput: String(t.expectedOutput ?? ""),
          matchMode: (t.matchMode ?? "contains") as JavaMatchMode,
          stdin: String(t.stdin ?? ""),
          points: Math.max(0, Number(t.points) || 1),
          forbidTodo: Boolean(t.forbidTodo ?? true),
        }));
        setTestCases((prev) => (prev.length === 0 ? mapped : prev));
      }

      // Génère un projet à compléter (fichiers) à partir des exercices proposés
      if (exercises.length > 0) {
        const files = buildProjectFilesFromExercises(exercises, (mode === "java_zip" ? "java" : language) as CodeLanguage);
        if (files.length > 0) {
          setProjectFiles(files);
          setActiveFilePath(files[0].path);
          const mains = files
            .filter((f) => f.path.endsWith(".java"))
            .map((f) => f.path.replace(/\.java$/, "").replace(/\//g, "."));
          setSelectedMainClass((prev) => prev || mains[0] || "");
          if (mode === "single") setMode("java_zip");
        }
      }
      setCorrectionNotes(String(data.correctionNotes ?? "") || null);
    } catch (err) {
      setDecomposeError(err instanceof Error ? err.message : "Décomposition impossible.");
    } finally {
      setDecomposing(false);
    }
  };

  const saveAssignment = async (targetClassId: string | null) => {
    setCreateError(null);
    setCreateSuccess(null);

    if (targetClassId === "") {
      setCreateError(
        "Sélectionnez une classe pour affecter immédiatement, ou cliquez sur « Enregistrer sans affecter ».",
      );
      return;
    }
    if (!title.trim()) {
      setCreateError("Le titre du projet ou test est obligatoire.");
      return;
    }

    if (mode === "java_zip" && projectFiles.length === 0) {
      setCreateError("Importez un fichier .zip contenant le projet Java.");
      return;
    }

    setCreating(true);
    try {
      const effectiveLanguage: CodeLanguage = mode === "java_zip" ? "java" : language;
      const assignment = await createAssignment({
        title: title.trim(),
        description: description.trim(),
        type,
        classId: targetClassId,
        language: effectiveLanguage,
        durationMinutes: Number(duration) > 0 ? Number(duration) : 60,
        projectFiles: mode === "java_zip" ? projectFiles : undefined,
        testCases: mode === "java_zip" ? testCases : undefined,
      });

      if (mode === "java_zip") {
        const editableFiles = projectFiles.filter((file) => file.editable);
        const exerciseFiles = editableFiles.length > 0 ? editableFiles : projectFiles.slice(0, 1);
        const totalPts = testCases.reduce((sum, tc) => sum + (Number(tc.points) || 0), 0) || 20;
        const ptsPerFile = Math.max(1, Math.round(totalPts / exerciseFiles.length));

        await Promise.all(
          exerciseFiles.map((file, idx) =>
            createExercise({
              assignmentId: assignment.id,
              title: file.path,
              description: `Complétez ${file.path} puis testez avec le compilateur Java intégré.`,
              starterCode: file.content,
              points: ptsPerFile,
              position: idx,
            }),
          ),
        );
      } else {
        const toCreate = suggestedExercises.length > 0
          ? suggestedExercises
          : [{
              title: exerciseTitle.trim() || title.trim(),
              description: exerciseDescription.trim() || description.trim(),
              starterCode,
              points: Number(points) > 0 ? Number(points) : 20,
            }];
        await Promise.all(
          toCreate.map((ex, idx) =>
            createExercise({
              assignmentId: assignment.id,
              title: ex.title || `Exercice ${idx + 1}`,
              description: ex.description || "",
              starterCode: ex.starterCode || "",
              points: ex.points > 0 ? ex.points : 0,
              position: idx,
            }),
          ),
        );
      }

      setCreateSuccess({
        id: assignment.id,
        assignedClassName: targetClassId ? classMap.get(targetClassId) ?? "la classe" : null,
      });
      setTitle("");
      setDescription("");
      setZipFileName("");
      setProjectFiles([]);
      setActiveFilePath("");
      setTestCases([]);
      setCompilePreview(null);
      setGradePreview(null);
      setSingleCompilePreview(null);
      setExerciseTitle("");
      setExerciseDescription("");
      setStarterCode("");
      setSuggestedExercises([]);
      setExamStatement("");
      setExamCorrection("");
      setCorrectionNotes(null);
      setStatementPdfName(null);
      setCorrectionPdfName(null);
      await load();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Création impossible.");
    } finally {
      setCreating(false);
    }
  };

  const submitAssignment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await saveAssignment(classId);
  };

  const handleAssignClass = async (assignment: Assignment, targetClassId: string) => {
    if (!targetClassId) return;
    setAssigningId(assignment.id);
    setListError(null);
    setListNotice(null);
    try {
      const updated = await assignAssignmentToClass(assignment.id, targetClassId);
      setAssignments((previous) =>
        previous.map((item) => (item.id === assignment.id ? updated : item)),
      );
      setListNotice(
        `« ${assignment.title} » a été affecté à ${classMap.get(targetClassId) ?? "la classe"}.`,
      );
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Affectation impossible.");
    } finally {
      setAssigningId(null);
    }
  };

  const handleUnassign = async (assignment: Assignment) => {
    if (
      !window.confirm(
        `Retirer « ${assignment.title} » de sa classe et le remettre en réserve ? Les étudiants n'y auront plus accès tant qu'il ne sera pas réaffecté.`,
      )
    ) {
      return;
    }
    setAssigningId(assignment.id);
    setListError(null);
    setListNotice(null);
    try {
      const updated = await assignAssignmentToClass(assignment.id, null);
      setAssignments((previous) =>
        previous.map((item) => (item.id === assignment.id ? updated : item)),
      );
      setListNotice(`« ${assignment.title} » a été remis en réserve.`);
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Mise en réserve impossible.");
    } finally {
      setAssigningId(null);
    }
  };

  const handleDuplicate = async (assignment: Assignment) => {
    setDuplicatingId(assignment.id);
    setListError(null);
    setListNotice(null);
    try {
      const copied = await duplicateAssignment(assignment.id, null);
      setAssignments((previous) => [copied, ...previous]);
      setListNotice(
        `Copie « ${copied.title} » enregistrée en réserve. Vous pouvez l'affecter à une autre classe.`,
      );
    } catch (error) {
      setListError(error instanceof Error ? error.message : "Duplication impossible.");
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDelete = async (assignment: Assignment) => {
    if (!window.confirm(`Supprimer "${assignment.title}" ?`)) return;
    await deleteAssignment(assignment.id);
    setAssignments((previous) => previous.filter((item) => item.id !== assignment.id));
  };

  const handleTogglePublish = async (assignment: Assignment) => {
    const nextPublished = !Boolean(assignment.grades_published);
    setPublishingId(assignment.id);
    setPublishError(null);
    try {
      await publishAssignmentGrades(assignment.id, nextPublished);
      setAssignments((previous) =>
        previous.map((item) =>
          item.id === assignment.id
            ? {
                ...item,
                grades_published: nextPublished,
                grades_published_at: nextPublished ? new Date().toISOString() : null,
              }
            : item,
        ),
      );
    } catch (error) {
      setPublishError(
        error instanceof Error ? error.message : "Impossible de modifier la publication des notes.",
      );
    } finally {
      setPublishingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">
          Espace enseignant
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Projets Java &amp; Tests</h1>
        <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">
          Importez un projet Java au format <code>.zip</code> ou créez un exercice simple. Vous
          pouvez l&apos;affecter immédiatement à une classe ou l&apos;enregistrer en réserve pour
          l&apos;affecter plus tard quand vous en avez besoin.
        </p>
      </header>

      <section className="card p-5">
        <SectionHeading
          title="Nouveau projet / test"
          description="Affectez directement à une classe ou laissez sans classe pour enregistrer en réserve."
          right={
            <div className="inline-flex rounded-lg border border-[#e4e4e7] bg-[#f7f7f8] p-1 text-xs">
              <button
                type="button"
                onClick={() => setMode("java_zip")}
                className={`rounded-md px-3 py-1.5 font-semibold transition ${
                  mode === "java_zip" ? "bg-white text-esprit-red shadow-sm" : "text-[#6b7280]"
                }`}
              >
                Projet Java (.zip)
              </button>
              <button
                type="button"
                onClick={() => setMode("single")}
                className={`rounded-md px-3 py-1.5 font-semibold transition ${
                  mode === "single" ? "bg-white text-esprit-red shadow-sm" : "text-[#6b7280]"
                }`}
              >
                Exercice simple
              </button>
            </div>
          }
        />

        <form className="space-y-5" onSubmit={submitAssignment}>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div>
              <label className="label" htmlFor="assignment-class">
                Classe (optionnelle)
              </label>
              <select
                id="assignment-class"
                className="input"
                value={classId}
                onChange={(event) => setClassId(event.target.value)}
              >
                <option value="">Aucune classe (garder en réserve)</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="xl:col-span-2">
              <label className="label" htmlFor="assignment-title">
                Titre
              </label>
              <input
                id="assignment-title"
                className="input"
                placeholder="TP Java Stream"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="assignment-type">
                Type
              </label>
              <select
                id="assignment-type"
                className="input"
                value={type}
                onChange={(event) => setType(event.target.value as AssignmentType)}
              >
                <option value="project">Projet</option>
                <option value="exam">Examen</option>
                <option value="td">TD évalué</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="assignment-duration">
                Durée (minutes)
              </label>
              <input
                id="assignment-duration"
                type="number"
                min={5}
                className="input"
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className={mode === "java_zip" ? "md:col-span-3" : "md:col-span-2"}>
              <label className="label" htmlFor="assignment-description">
                Consignes générales
              </label>
              <input
                id="assignment-description"
                className="input"
                placeholder="Complétez les classes demandées et vérifiez avec les tests automatiques."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            {mode === "single" && (
              <div>
                <label className="label" htmlFor="assignment-language">
                  Langage
                </label>
                <select
                  id="assignment-language"
                  className="input"
                  value={language}
                  onChange={(event) => setLanguage(event.target.value as CodeLanguage)}
                >
                  {LANGUAGES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-[#e4e4e7] bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#3f3f46]">
                  <Sparkles className="h-4 w-4 text-esprit-red" />
                  Décomposer un examen (IA)
                </p>
                <p className="mt-0.5 text-xs text-[#6b7280]">
                  Collez l'énoncé (et la correction si disponible). L'IA propose les exercices, le code de départ (TODO) et des tests de correction.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void decomposeExam()}
                disabled={decomposing || !examStatement.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-esprit-red px-3 py-2 text-xs font-semibold text-white hover:bg-esprit-red/90 disabled:opacity-60"
              >
                {decomposing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Décomposer
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="label mb-0">Énoncé de l'examen (PDF ou texte)</label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#e4e4e7] px-2.5 py-1 text-[11px] font-semibold text-[#3f3f46] hover:border-esprit-red/60 hover:text-esprit-red">
                    {parsingPdf === "statement" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                    {statementPdfName ? `PDF: ${statementPdfName}` : "Importer PDF"}
                    <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => void handlePdfUpload(e, "statement")} />
                  </label>
                </div>
                <textarea
                  className="input min-h-[140px] text-xs"
                  placeholder="Collez ici l'énoncé complet de l'examen, ou importez un PDF…"
                  value={examStatement}
                  onChange={(e) => setExamStatement(e.target.value)}
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="label mb-0">Correction / solution (PDF ou texte, référence)</label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#e4e4e7] px-2.5 py-1 text-[11px] font-semibold text-[#3f3f46] hover:border-esprit-red/60 hover:text-esprit-red">
                    {parsingPdf === "correction" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                    {correctionPdfName ? `PDF: ${correctionPdfName}` : "Importer PDF"}
                    <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => void handlePdfUpload(e, "correction")} />
                  </label>
                </div>
                <textarea
                  className="input min-h-[140px] text-xs"
                  placeholder="Collez la correction (code/réponses attendues) ou importez un PDF — non montré aux étudiants…"
                  value={examCorrection}
                  onChange={(e) => setExamCorrection(e.target.value)}
                />
              </div>
            </div>
            {decomposeError && <p className="text-xs text-red-700">{decomposeError}</p>}
            {correctionNotes && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="font-semibold">Points clés de correction (référence)</p>
                <p className="mt-1 whitespace-pre-wrap">{correctionNotes}</p>
              </div>
            )}
            {suggestedExercises.length > 0 && (
              <div className="rounded-lg border border-[#e4e4e7] bg-[#fafafa] p-3">
                <p className="text-xs font-semibold text-[#3f3f46]">
                  {suggestedExercises.length} exercice(s) proposés (seront créés à l'enregistrement) — total {suggestedExercises.reduce((s, e) => s + (e.points || 0), 0)} pts
                </p>
                <ul className="mt-2 space-y-1.5">
                  {suggestedExercises.map((ex, i) => (
                    <li key={i} className="text-xs text-[#52525b]">
                      <span className="font-semibold">{ex.title || `Exercice ${i + 1}`}</span>
                      <span className="text-[#6b7280]"> · {ex.points} pt(s)</span>
                      {ex.description ? <span className="text-[#6b7280]"> — {ex.description.slice(0, 120)}{ex.description.length > 120 ? "…" : ""}</span> : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-[#6b7280]">Le 1er exercice pré-remplit le formulaire ci-dessous; vous pouvez ajuster avant d'enregistrer.</p>
              </div>
            )}
          </div>

          {mode === "java_zip" ? (
            <div className="space-y-4 rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#3f3f46]">
                    <FileArchive className="h-4 w-4 text-esprit-red" />
                    Archive du projet Java (.zip)
                  </p>
                  <p className="mt-0.5 text-xs text-[#6b7280]">
                    Les dossiers IDE (<code>.idea</code>, <code>.git</code>, <code>out</code>…) sont
                    automatiquement ignorés et les fichiers <code>.java</code> sont extraits avec
                    leurs packages.
                  </p>
                </div>

                <label className="btn btn-secondary cursor-pointer">
                  {zipParsing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {zipFileName ? `Remplacer (${zipFileName})` : "Importer un fichier .zip"}
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(event) => void handleZipUpload(event)}
                  />
                </label>
              </div>

              {projectFiles.length > 0 && (
                <>
                  <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
                    <div className="rounded-lg border border-[#e4e4e7] bg-white p-3">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
                        Fichiers extraits ({projectFiles.length})
                      </p>
                      <ul className="max-h-48 space-y-1 overflow-y-auto lg:max-h-72">
                        {projectFiles.map((file) => (
                          <li
                            key={file.path}
                            className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition ${
                              activeFile?.path === file.path
                                ? "bg-esprit-red/10 font-semibold text-esprit-red"
                                : "hover:bg-[#f4f4f5]"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setActiveFilePath(file.path)}
                              className="min-w-0 flex-1 truncate text-left font-mono"
                              title={file.path}
                            >
                              {file.path}
                            </button>
                            <label
                              className="flex shrink-0 cursor-pointer items-center gap-1 text-[10px] text-[#6b7280]"
                              title="Autoriser l'étudiant à modifier ce fichier"
                            >
                              <input
                                type="checkbox"
                                checked={file.editable}
                                onChange={() => toggleFileEditable(file.path)}
                              />
                              Éditable
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="overflow-hidden rounded-lg border border-[#e4e4e7] bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e4e7] px-3 py-2 text-xs">
                        <span className="font-mono font-semibold text-[#3f3f46]">
                          {activeFile?.path}
                        </span>
                        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                          {mainClasses.length > 0 && (
                            <select
                              className="rounded-md border border-[#e4e4e7] bg-white px-2 py-1 text-xs"
                              value={selectedMainClass}
                              onChange={(event) => setSelectedMainClass(event.target.value)}
                            >
                              {mainClasses.map((mc) => (
                                <option key={mc.mainClass} value={mc.mainClass}>
                                  main : {mc.mainClass}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-md border border-[#e4e4e7] px-2.5 py-1 text-xs font-semibold hover:border-esprit-red/60 hover:text-esprit-red"
                            onClick={() => void testCompileNow()}
                            disabled={compileTesting}
                          >
                            {compileTesting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                            Tester compilation
                          </button>
                        </div>
                      </div>
                      <CodeEditor
                        language="java"
                        value={activeFile?.content ?? ""}
                        onChange={updateProjectFileContent}
                        height="260px"
                      />
                    </div>
                  </div>

                  {compilePreview && (
                    <div
                      className={`rounded-lg border p-3 text-xs ${
                        compilePreview.ok
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                          : "border-amber-200 bg-amber-50 text-amber-900"
                      }`}
                    >
                      <p className="font-semibold">
                        {compilePreview.compiled
                          ? `Compilation OK (${compilePreview.durationMs} ms)`
                          : "Erreurs de compilation détectées (attendu si le sujet contient des TO DO à compléter)"}
                      </p>
                      <pre className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                        {compilePreview.output}
                      </pre>
                    </div>
                  )}

                  <div className="space-y-3 rounded-lg border border-[#e4e4e7] bg-white p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#3f3f46]">
                          <Sparkles className="h-4 w-4 text-esprit-red" />
                          Correction automatique ({testCases.length} test(s) · total ramené sur 20)
                        </p>
                        <p className="mt-0.5 text-xs text-[#6b7280]">
                          Définissez les classes <code>main</code>, sorties attendues ou tests Java
                          qui seront notés automatiquement à la soumission (note finale sur 20).
                          Pour les exercices TODO (mode simple), le barème est automatique : 1,5 pt par TODO
                          compilé, note = somme des TODO / (1,5 × nb TODO).
                        </p>
                      </div>
                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e4e4e7] px-3 py-1.5 text-xs font-semibold text-[#3f3f46] hover:border-esprit-red/60 hover:text-esprit-red">
                          {solutionGenerating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileArchive className="h-3.5 w-3.5" />
                          )}
                          Remplir depuis ZIP corrigé
                          <input
                            type="file"
                            accept=".zip,application/zip"
                            className="hidden"
                            onChange={(event) => void handleSolutionZip(event)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={addTestCase}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-3 py-1.5 text-xs font-semibold text-[#3f3f46] hover:border-esprit-red/60 hover:text-esprit-red"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Ajouter un test
                        </button>
                        {testCases.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void testGradeNow()}
                            disabled={compileTesting}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#18181b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#27272a]"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Simuler la correction
                          </button>
                        )}
                      </div>
                    </div>

                    {testCases.length === 0 ? (
                      <p className="text-xs text-[#6b7280]">
                        Aucun cas de test défini. Cliquez sur « Ajouter un test » pour activer le
                        barème automatique.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {testCases.map((tc, index) => (
                          <div
                            key={tc.id}
                            className="rounded-lg border border-[#e4e4e7] bg-[#fafafa] p-3"
                          >
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                              <div>
                                <label className="label">Nom du test #{index + 1}</label>
                                <input
                                  className="input"
                                  value={tc.name}
                                  onChange={(event) =>
                                    updateTestCase(tc.id, { name: event.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="label">Classe main</label>
                                <input
                                  className="input font-mono text-xs"
                                  placeholder="levels.Level1"
                                  value={tc.mainClass}
                                  onChange={(event) =>
                                    updateTestCase(tc.id, { mainClass: event.target.value })
                                  }
                                />
                              </div>
                              <div className="xl:col-span-2">
                                <label className="label">Mode de vérification</label>
                                <select
                                  className="input"
                                  value={tc.matchMode}
                                  onChange={(event) =>
                                    updateTestCase(tc.id, {
                                      matchMode: event.target.value as JavaMatchMode,
                                    })
                                  }
                                >
                                  {MATCH_MODES.map((m) => (
                                    <option key={m.value} value={m.value}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-end gap-2">
                                <div className="flex-1">
                                  <label className="label">Points</label>
                                  <input
                                    type="number"
                                    min={0}
                                    className="input"
                                    value={tc.points}
                                    onChange={(event) =>
                                      updateTestCase(tc.id, {
                                        points: Number(event.target.value) || 0,
                                      })
                                    }
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeTestCase(tc.id)}
                                  className="rounded-lg border border-[#e4e4e7] p-2.5 text-[#6b7280] hover:border-red-300 hover:text-red-700"
                                  title="Supprimer ce test"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            <div className="mt-3 grid gap-3 md:grid-cols-2">
                              <div>
                                <label className="label">Sortie attendue (stdout)</label>
                                <textarea
                                  className="input min-h-[72px] font-mono text-xs"
                                  placeholder="Lignes ou texte attendu dans la console…"
                                  value={tc.expectedOutput}
                                  onChange={(event) =>
                                    updateTestCase(tc.id, { expectedOutput: event.target.value })
                                  }
                                />
                              </div>
                              <div>
                                <label className="label">
                                  Motifs requis (séparés par virgule) / Classe de test Java (optionnel)
                                </label>
                                <input
                                  className="input font-mono text-xs"
                                  placeholder=".stream(), .filter("
                                  value={(tc.requiredPatterns ?? []).join(", ")}
                                  onChange={(event) =>
                                    updateTestCase(tc.id, {
                                      requiredPatterns: event.target.value
                                        .split(",")
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    })
                                  }
                                />
                                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-[#52525b]">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(tc.forbidTodo)}
                                    onChange={(event) =>
                                      updateTestCase(tc.id, { forbidTodo: event.target.checked })
                                    }
                                  />
                                  Refuser s&apos;il reste des marqueurs <code>TO DO</code>
                                </label>
                              </div>
                            </div>

                            <details className="mt-2">
                              <summary className="cursor-pointer text-[11px] font-semibold text-[#6b7280]">
                                Code Java de test personnalisé (optionnel, remplace la classe main)
                              </summary>
                              <textarea
                                className="input mt-2 min-h-[90px] font-mono text-xs"
                                placeholder="public class AutoTest { public static void main(String[] args) { ... } }"
                                value={tc.testCode ?? ""}
                                onChange={(event) =>
                                  updateTestCase(tc.id, { testCode: event.target.value })
                                }
                              />
                            </details>
                          </div>
                        ))}
                      </div>
                    )}

                    {gradePreview && (
                      <div className="rounded-lg border border-[#e4e4e7] bg-[#fafafa] p-3 text-xs">
                        <p className="font-semibold">
                          Simulation : {gradePreview.score}/{gradePreview.maxScore} pts (
                          {gradePreview.passedCount}/{gradePreview.totalCount} tests réussis)
                        </p>
                        {!gradePreview.compiled && (
                          <pre className="mt-1.5 whitespace-pre-wrap font-mono text-[11px] text-red-700">
                            {gradePreview.compileOutput}
                          </pre>
                        )}
                        <ul className="mt-2 space-y-1">
                          {gradePreview.results.map((res) => (
                            <li key={res.testId} className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5">
                                {res.passed ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5 text-red-600" />
                                )}
                                {res.name}
                                {res.error && (
                                  <span className="text-[#6b7280]">— {res.error}</span>
                                )}
                              </span>
                              <span className="font-mono font-semibold">
                                {res.pointsEarned}/{res.pointsMax}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#6b7280]">
                <FileCode2 className="h-3.5 w-3.5" />
                Premier exercice (optionnel)
              </p>
              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <div className="md:col-span-2">
                  <label className="label" htmlFor="exercise-title">
                    Titre de l&apos;exercice
                  </label>
                  <input
                    id="exercise-title"
                    className="input"
                    placeholder="Implémenter la classe Livre"
                    value={exerciseTitle}
                    onChange={(event) => setExerciseTitle(event.target.value)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="label" htmlFor="exercise-description">
                    Énoncé
                  </label>
                  <input
                    id="exercise-description"
                    className="input"
                    placeholder="Détails, attendus, contraintes…"
                    value={exerciseDescription}
                    onChange={(event) => setExerciseDescription(event.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="exercise-points">
                    Points
                  </label>
                  <input
                    id="exercise-points"
                    type="number"
                    min={0}
                    className="input"
                    value={points}
                    onChange={(event) => setPoints(event.target.value)}
                  />
                </div>
              </div>
              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="label mb-0">Code de départ</label>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-md border border-[#e4e4e7] bg-white px-2.5 py-1 text-xs font-semibold hover:border-esprit-red/60 hover:text-esprit-red"
                    onClick={() => void testSingleCompileNow()}
                    disabled={singleCompileTesting || !starterCode.trim()}
                  >
                    {singleCompileTesting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    Tester la compilation
                  </button>
                </div>
                <div className="overflow-hidden rounded-lg border border-[#e4e4e7] bg-white">
                  <CodeEditor
                    language={language}
                    value={starterCode}
                    onChange={setStarterCode}
                    height="200px"
                  />
                </div>
                {singleCompilePreview && (
                  <div
                    className={`mt-3 rounded-lg border p-3 text-xs ${
                      singleCompilePreview.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-red-200 bg-red-50 text-red-900"
                    }`}
                  >
                    <pre className="max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[11px]">
                      {singleCompilePreview.output}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {createError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {createError}
            </p>
          )}
          {createSuccess && (
            <p className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              <Check className="h-4 w-4 shrink-0" />
              {createSuccess.assignedClassName ? (
                <>
                  Test créé et affecté à <strong>{createSuccess.assignedClassName}</strong> — prêt
                  pour les étudiants.
                </>
              ) : (
                <>
                  Test enregistré en réserve (non affecté). Vous pourrez l&apos;affecter à une
                  classe ci-dessous dès que nécessaire.
                </>
              )}
              <Link href={`/teacher/settings/${createSuccess.id}`} className="font-semibold underline">
                Configurer la surveillance
              </Link>
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={creating}
              onClick={() => void saveAssignment(null)}
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <BookmarkPlus className="h-4 w-4" />
              )}
              Enregistrer sans affecter
            </button>
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Créer et affecter à la classe
            </button>
          </div>
        </form>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e4e4e7] px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <FolderCode className="h-4 w-4 text-esprit-red" />
              Projets, tests et réserve
            </h2>
            {unassignedCount > 0 && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                {unassignedCount} en réserve
              </span>
            )}
          </div>
          <select
            className="input w-full text-xs sm:w-auto"
            value={filterClassId}
            onChange={(event) => setFilterClassId(event.target.value)}
          >
            <option value="all">Tous les tests ({assignments.length})</option>
            <option value="unassigned">Non affectés — en réserve ({unassignedCount})</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        {publishError && (
          <p className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {publishError}
          </p>
        )}
        {listError && (
          <p className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {listError}
          </p>
        )}
        {listNotice && (
          <p className="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            <Check className="h-3.5 w-3.5 shrink-0" />
            {listNotice}
          </p>
        )}

        {loading ? (
          <p className="p-8 text-center text-sm text-[#6b7280]">Chargement…</p>
        ) : filteredAssignments.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#6b7280]">
            Aucun projet ou évaluation pour le moment.
          </p>
        ) : (
          <ul className="divide-y divide-[#f1f2f4]">
            {filteredAssignments.map((assignment) => {
              const fileCount = assignment.project_files?.length ?? 0;
              const testCount = assignment.test_cases?.length ?? 0;
              const published = Boolean(assignment.grades_published);
              const isPublishing = publishingId === assignment.id;
              const isAssigning = assigningId === assignment.id;
              const isDuplicating = duplicatingId === assignment.id;
              const selectedTargetClassId =
                assignTargetById[assignment.id] ?? initialClassId ?? classes[0]?.id ?? "";

              return (
                <li
                  key={assignment.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{assignment.title}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6b7280]">
                      {assignment.class_id ? (
                        <span className="rounded-full bg-[#f1f2f4] px-2 py-0.5 font-semibold text-[#3f3f46]">
                          {classMap.get(assignment.class_id) ?? "Classe"}
                        </span>
                      ) : (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                          En réserve (non affecté)
                        </span>
                      )}
                      <span className="rounded-full border border-[#e4e4e7] px-2 py-0.5">
                        {TYPE_LABEL[assignment.type]}
                      </span>
                      <span className="rounded-full border border-[#e4e4e7] px-2 py-0.5 uppercase">
                        {assignment.language === "cpp" ? "C++" : assignment.language}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {assignment.duration_minutes} min
                      </span>
                      {fileCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-esprit-red/30 bg-esprit-red/10 px-2 py-0.5 text-esprit-red">
                          <BookOpen className="h-3 w-3" />
                          {fileCount} fichier(s) Java
                        </span>
                      )}
                      {testCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                          {testCount} test(s) auto · / 20
                        </span>
                      )}
                      {assignment.class_id && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${
                            published
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {published ? (
                            <>
                              <Eye className="h-3 w-3" />
                              Notes publiées
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" />
                              Notes masquées
                            </>
                          )}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    {!assignment.class_id ? (
                      classes.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Choisir une classe pour ${assignment.title}`}
                            className="rounded-lg border border-[#e4e4e7] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#18181b]"
                            value={selectedTargetClassId}
                            onChange={(event) =>
                              setAssignTargetById((previous) => ({
                                ...previous,
                                [assignment.id]: event.target.value,
                              }))
                            }
                          >
                            <option value="">Choisir une classe…</option>
                            {classes.map((cls) => (
                              <option key={cls.id} value={cls.id}>
                                {cls.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => void handleAssignClass(assignment, selectedTargetClassId)}
                            disabled={isAssigning || !selectedTargetClassId}
                            className="inline-flex items-center gap-1 rounded-lg bg-esprit-red px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-esprit-red/90 disabled:opacity-50"
                          >
                            {isAssigning ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            Affecter
                          </button>
                        </div>
                      ) : (
                        <Link
                          href="/teacher/classes"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          Créer une classe
                        </Link>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleTogglePublish(assignment)}
                        disabled={isPublishing}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          published
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "border-esprit-red/40 bg-esprit-red/10 text-esprit-red hover:bg-esprit-red/15"
                        }`}
                      >
                        {isPublishing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : published ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        {published ? "Masquer les notes" : "Publier les notes"}
                      </button>
                    )}
                    <Link
                      href={`/teacher/settings/${assignment.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                    >
                      <Settings2 className="h-3.5 w-3.5" />
                      Surveillance
                    </Link>
                    <Link
                      href={`/student/prep/${assignment.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                    >
                      Aperçu
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    {assignment.class_id && (
                      <button
                        type="button"
                        onClick={() => void handleUnassign(assignment)}
                        disabled={isAssigning}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#6b7280] transition hover:border-amber-300 hover:text-amber-800"
                        title="Retirer de la classe et remettre en réserve"
                      >
                        <Archive className="h-3.5 w-3.5" />
                        Mettre en réserve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDuplicate(assignment)}
                      disabled={isDuplicating}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#6b7280] transition hover:border-esprit-red/60 hover:text-esprit-red"
                      title="Dupliquer dans la réserve (pour réutiliser sur une autre classe)"
                    >
                      {isDuplicating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(assignment)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#6b7280] transition hover:border-red-300 hover:text-red-700"
                      title="Supprimer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function TeacherAssignmentsPage() {
  return (
    <AuthGuard role="teacher">
      <Suspense fallback={<div className="card p-10 text-center text-sm text-[#6b7280]">Chargement…</div>}>
        <AssignmentsContent />
      </Suspense>
    </AuthGuard>
  );
}

