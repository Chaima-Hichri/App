import { NextResponse } from "next/server";
import { runJavaProject, runSingleFileCode, type SingleRunPayload } from "@/lib/server/codeRunner";
import type {
  CodeLanguage,
  JavaGradeReport,
  JavaTestCase,
  ProjectFile,
} from "@/types/integrity";

export const runtime = "nodejs";

interface ExerciseInput {
  title?: string;
  description?: string;
  starterCode?: string;
  studentCode?: string;
}

interface AiGradeRequest {
  assignmentTitle?: string;
  assignmentDescription?: string;
  language?: CodeLanguage;
  exercises?: ExerciseInput[];
  code?: string;
  projectFiles?: ProjectFile[];
  testCases?: JavaTestCase[];
  mainClass?: string;
  existingGradeReport?: JavaGradeReport | null;
}

function roundQuarter(score: number): number {
  const clamped = Math.max(0, Math.min(20, score));
  return Math.round(clamped * 4) / 4;
}

function stripNonEssential(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/#[^\n]*/g, "")
    .replace(/\s+/g, "");
}

function countTodos(text: string): number {
  const matches = text.match(/(\bTO\s*DO\b|\bTODO\b|\bFIXME\b)/gi);
  return matches ? matches.length : 0;
}

function countAddedNonEmptyLines(code: string, starter: string): number {
  const starterLines = new Set(
    starter
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
  return code
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !starterLines.has(line)).length;
}

function evaluateStructureScore(code: string, language: CodeLanguage): {
  score: number;
  notes: string[];
} {
  let score = 0;
  const notes: string[] = [];
  const lines = code.split("\n").filter((l) => l.trim().length > 0);
  const hasFunctions =
    language === "python"
      ? /\bdef\s+\w+\s*\(/.test(code) || /\bclass\s+\w+/.test(code)
      : language === "javascript"
        ? /\bfunction\s+\w+|\bconst\s+\w+\s*=\s*\(|=>|\bclass\s+\w+/.test(code)
        : /\b(?:class|struct)\s+\w+|\b(?:public|private|protected|static|int|void|double|float|bool|boolean|String)\s+\w+\s*\(/.test(
            code,
          );
  const hasControlFlow = /\b(if|else|for|while|switch|match|try|catch)\b/.test(code);

  if (lines.length >= 6) score += 1.5;
  else if (lines.length >= 3) score += 1;
  else notes.push("Code très court.");

  if (hasFunctions) score += 1.5;
  else notes.push("Structuration modulaire limitée (peu ou pas de fonctions/classes).");

  if (hasControlFlow) score += 1;
  return { score: Math.min(4, score), notes };
}

function hasTodoMarkers(text: string): boolean {
  return /(\bTO\s*DO\b|\bTODO\b|\bFIXME\b)/i.test(text);
}

function evaluateTodoBasedScore(input: {
  language: CodeLanguage;
  code: string;
  starterCode: string;
  exercises: ExerciseInput[];
  singleRun: SingleRunPayload | null;
}): { score: number; maxScore: number; feedback: string } | null {
  const { language, code, starterCode, exercises, singleRun } = input;
  if (exercises.length === 0) return null;

  const perTodoPoints = 1.5;
  const results: Array<{ label: string; passed: boolean; reason: string }> = [];

  for (let i = 0; i < exercises.length; i++) {
    const ex = exercises[i];
    const label = ex.title?.trim() || `TODO ${i + 1}`;
    const exStarter = ex.starterCode ?? "";
    const exStudent = (ex.studentCode ?? "").trim();

    // If per-exercise student code was provided, evaluate it directly.
    if (exStudent.length > 0) {
      const normalizedStudent = stripNonEssential(exStudent);
      const normalizedStarter = stripNonEssential(exStarter);
      const unchanged = normalizedStarter.length > 0 && normalizedStudent === normalizedStarter;
      const stillHasTodo = hasTodoMarkers(exStudent);
      // Use the compile result only for the active/single exercise context when available;
      // for per-exercise compilation the caller should pass per-exercise runs. As fallback:
      // treat "compiled & no TODO marker & changed" as pass when no per-run given.
      // The route will attach perExerciseRun when possible.
      const passed = !unchanged && !stillHasTodo;
      results.push({
        label,
        passed,
        reason: unchanged
          ? "non modifié (identique au code de départ)"
          : stillHasTodo
            ? "marqueur TODO/FIXME encore présent"
            : "implémenté (TODO retiré / code modifié)",
      });
      continue;
    }

    // Fallback: single combined code. Check if starter's TODO region was addressed by looking
    // for TODO markers remaining in full code relative to this exercise's starter.
    const starterHasTodo = hasTodoMarkers(exStarter);
    const codeHasThisTodo = starterHasTodo && hasTodoMarkers(code);
    // If no per-exercise code, we can only score globally via singleRun/markers.
    const normalizedStudent = stripNonEssential(code);
    const normalizedStarter = stripNonEssential(exStarter);
    const unchanged = normalizedStarter.length > 0 && normalizedStudent === normalizedStarter;
    const passed = !unchanged && (!starterHasTodo || !codeHasThisTodo);
    results.push({
      label,
      passed,
      reason: unchanged
        ? "non modifié"
        : starterHasTodo && codeHasThisTodo
          ? "marqueur TODO encore présent"
          : "implémenté",
    });
  }

  // If we only had combined code (no per-exercise studentCode) and a singleRun exists,
  // use compilation as the gate for all todos: a TODO counts only if it compiles.
  const anyPerExerciseCode = exercises.some((e) => (e.studentCode ?? "").trim().length > 0);
  if (!anyPerExerciseCode && singleRun) {
    for (const r of results) {
      if (r.passed && !singleRun.compiled) {
        r.passed = false;
        r.reason = "ne compile pas";
      } else if (r.passed && singleRun.compiled) {
        r.reason = "compile correctement";
      }
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  const total = exercises.length;
  const maxScore = roundQuarter(total * perTodoPoints);
  const score = roundQuarter(passedCount * perTodoPoints);
  const details = results
    .map((r, i) => `${i + 1}. ${r.label}: ${r.passed ? `✅ ${perTodoPoints}/1.5` : "❌ 0/1.5"} (${r.reason})`)
    .join(" | ");

  return {
    score,
    maxScore,
    feedback: `Barème TODO: ${perTodoPoints} pt par TODO. Résultat: ${passedCount}/${total} TODO validé(s) = ${score}/${maxScore}. ${details}`,
  };
}

function evaluateLocally(input: {
  language: CodeLanguage;
  code: string;
  starterCode: string;
  assignmentTitle: string;
  assignmentDescription: string;
  exercises: ExerciseInput[];
  singleRun: SingleRunPayload | null;
  gradeReport: JavaGradeReport | null;
  projectRunOk: boolean | null;
  projectRunOutput: string;
}): { score: number; maxScore: number; feedback: string } {
  const {
    language,
    code,
    starterCode,
    exercises,
    singleRun,
    gradeReport,
    projectRunOk,
    projectRunOutput,
  } = input;

  const todoEval = evaluateTodoBasedScore({ language, code, starterCode, exercises, singleRun });
  if (todoEval) {
    // If the student submitted nothing meaningful at all, keep the 0.
    if (!code.trim()) {
      return {
        score: 0,
        maxScore: todoEval.maxScore,
        feedback: "Évaluation IA : aucun code soumis (copie vide). Note attribuée : 0 / " + todoEval.maxScore + ".",
      };
    }
    return todoEval;
  }

  if (!code.trim()) {
    return {
      score: 0,
      maxScore: 20,
      feedback: "Évaluation IA : aucun code soumis (copie vide). Note attribuée : 0 / 20.",
    };
  }

  const normalizedStudent = stripNonEssential(code);
  const normalizedStarter = stripNonEssential(starterCode);
  if (normalizedStarter.length > 0 && normalizedStudent === normalizedStarter) {
    return {
      score: 0,
      maxScore: 20,
      feedback:
        "Évaluation IA : le code soumis est identique au code de départ (aucune implémentation ajoutée). Note attribuée : 0 / 20.",
    };
  }

  const todos = countTodos(code);
  const addedLines = countAddedNonEmptyLines(code, starterCode);

  if (gradeReport) {
    if (!gradeReport.compiled) {
      const effort = Math.min(4, Math.floor(addedLines / 5));
      const score = roundQuarter(effort);
      return {
        score,
        maxScore: 20,
        feedback: `Évaluation IA (projet Java) : échec de compilation (${gradeReport.compileOutput.split("\n")[0] ?? "erreur syntaxique"}). Effort d'implémentation détecté (+${addedLines} ligne(s)). Note proposée : ${score} / 20 — à vérifier par l'enseignant.`,
      };
    }

    const testPortion = (gradeReport.score / 20) * 16;
    let qualityPortion = 4;
    const remarks: string[] = [
      `Tests automatiques : ${gradeReport.passedCount}/${gradeReport.totalCount} réussi(s) (${Math.round(testPortion * 100) / 100}/16).`,
    ];
    if (todos > 0) {
      qualityPortion -= Math.min(2, todos);
      remarks.push(`${todos} marqueur(s) TO DO encore présent(s).`);
    }
    if (addedLines < 3 && normalizedStarter.length > 0) {
      qualityPortion -= 2;
      remarks.push("Peu de modifications détectées par rapport au squelette de départ.");
    }
    const score = roundQuarter(testPortion + Math.max(0, qualityPortion));
    return {
      score,
      maxScore: 20,
      feedback: `Évaluation IA (projet Java) — Compilation réussie. ${remarks.join(" ")} Note proposée : ${score} / 20.`,
    };
  }

  const compiled = singleRun ? singleRun.compiled : Boolean(projectRunOk);
  const executedOk = singleRun ? singleRun.ok : Boolean(projectRunOk);
  const stdout = (singleRun?.stdout ?? projectRunOutput ?? "").trim();
  const outputText = singleRun?.output ?? projectRunOutput ?? "";
  const noMainDetected = outputText.includes("Aucune méthode main") || outputText.includes("Aucune fonction main");

  // 1. Compilation / syntaxe (6 pts)
  let compilePts = 0;
  if (compiled && executedOk) compilePts = 6;
  else if (compiled) compilePts = 3.5;
  else if (addedLines >= 6) compilePts = 2;
  else if (addedLines >= 2) compilePts = 1;

  // 2. Exécution & comportement (5 pts)
  let execPts = 0;
  if (compiled && executedOk) {
    if (stdout.length > 0 && !noMainDetected) execPts = 5;
    else if (noMainDetected) execPts = addedLines >= 6 ? 4.5 : 3.5;
    else execPts = 3.5;
  } else if (compiled) {
    execPts = 1.5;
  }

  // 3. Complétude vs énoncé / code de départ (5 pts)
  let completenessPts = 0;
  if (addedLines >= 12) completenessPts = 5;
  else if (addedLines >= 6) completenessPts = 4;
  else if (addedLines >= 3) completenessPts = 3;
  else if (addedLines >= 1) completenessPts = 1.5;
  if (todos > 0) completenessPts = Math.max(0, completenessPts - Math.min(2, todos));

  const promptKeywords = [
    input.assignmentTitle,
    input.assignmentDescription,
    ...exercises.map((e) => `${e.title ?? ""} ${e.description ?? ""}`),
  ]
    .join(" ")
    .toLowerCase()
    .match(/[a-zàâäéèêëïîôöùûüç]{4,}/g);
  const uniquePromptTerms = [...new Set(promptKeywords ?? [])].slice(0, 15);
  const lowerCode = code.toLowerCase();
  const matchedTerms = uniquePromptTerms.filter((term) => lowerCode.includes(term)).length;
  if (uniquePromptTerms.length > 0 && matchedTerms === 0 && addedLines < 4) {
    completenessPts = Math.max(0, completenessPts - 1);
  }

  // 4. Structure & qualité (4 pts)
  const structure = evaluateStructureScore(code, language);

  const total = roundQuarter(compilePts + execPts + completenessPts + structure.score);
  const details = [
    `Compilation/Syntaxe : ${compilePts}/6`,
    `Exécution : ${execPts}/5`,
    `Complétude : ${completenessPts}/5`,
    `Structure : ${structure.score}/4`,
  ].join(" · ");

  const notes: string[] = [];
  if (!compiled) notes.push("Le code comporte des erreurs de compilation/syntaxe.");
  else if (!executedOk) notes.push("Le programme compile mais échoue à l'exécution.");
  if (todos > 0) notes.push(`${todos} marqueur(s) TO DO restant(s).`);
  if (structure.notes.length > 0) notes.push(...structure.notes);
  if (notes.length === 0) notes.push("Code fonctionnel et bien structuré.");

  return {
    score: total,
    maxScore: 20,
    feedback: `Évaluation IA (${details}). ${notes.join(" ")}`,
  };
}

function extractJsonObject(raw: string): { score?: unknown; feedback?: unknown } | null {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as { score?: unknown; feedback?: unknown };
  } catch {
    return null;
  }
}

async function tryExternalLlm(prompt: string): Promise<{
  score: number;
  feedback: string;
  source: "gemini" | "openai";
} | null> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const models = [process.env.GEMINI_MODEL, "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean) as string[];
    for (const model of models) {
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
            }),
          },
        );
        if (response.ok) {
          const data = await response.json();
          const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
          const parsed = extractJsonObject(text);
          const numeric = Number(parsed?.score);
          if (Number.isFinite(numeric)) {
            return {
              score: roundQuarter(numeric),
              feedback: String(parsed?.feedback ?? "Note attribuée par Gemini.").trim(),
              source: "gemini",
            };
          }
        }
      } catch {
        // try next model
      }
    }
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "Tu es un correcteur académique strict et juste. Réponds uniquement en JSON valide: {\"score\": number (0 à 20), \"feedback\": string en français}.",
            },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (response.ok) {
        const data = await response.json();
        const text = String(data?.choices?.[0]?.message?.content ?? "");
        const parsed = extractJsonObject(text);
        const numeric = Number(parsed?.score);
        if (Number.isFinite(numeric)) {
          return {
            score: roundQuarter(numeric),
            feedback: String(parsed?.feedback ?? "Note attribuée par IA.").trim(),
            source: "openai",
          };
        }
      }
    } catch {
      // Fall back to local evaluator
    }
  }

  return null;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as AiGradeRequest;
    const language = (body.language ?? "java") as CodeLanguage;
    const code = String(body.code ?? "");
    const projectFiles = Array.isArray(body.projectFiles) ? body.projectFiles : [];
    const testCases = Array.isArray(body.testCases) ? body.testCases : [];
    const exercises = Array.isArray(body.exercises) ? body.exercises : [];
    const assignmentTitle = String(body.assignmentTitle ?? "Évaluation");
    const assignmentDescription = String(body.assignmentDescription ?? "");
    const mainClass = String(body.mainClass ?? "");

    let gradeReport: JavaGradeReport | null = body.existingGradeReport ?? null;
    let singleRun: SingleRunPayload | null = null;
    let projectRunOk: boolean | null = null;
    let projectRunOutput = "";

    if (projectFiles.length > 0) {
      if (!gradeReport && testCases.length > 0) {
        const graded = await runJavaProject({
          mode: "grade",
          rawFiles: projectFiles,
          testCases,
          mainClass,
        });
        if (typeof graded.payload.score === "number") {
          gradeReport = graded.payload as unknown as JavaGradeReport;
        }
      } else if (!gradeReport) {
        const run = await runJavaProject({
          mode: "run",
          rawFiles: projectFiles,
          mainClass,
        });
        projectRunOk = Boolean(run.payload.ok);
        projectRunOutput = String(run.payload.output ?? "");
      }
    } else {
      const run = await runSingleFileCode(language, code);
      singleRun = run.payload;
    }

    const starterCode = exercises.map((e) => e.starterCode ?? "").join("\n\n");

    // Per-TODO compilation: if exercises have per-exercise studentCode, compile each.
    let perTodoRuns: Array<{ label: string; compiled: boolean; output: string }> | null = null;
    const hasPerExerciseCode = exercises.some((e) => (e.studentCode ?? "").trim().length > 0);
    if (hasPerExerciseCode && projectFiles.length === 0 && !gradeReport) {
      perTodoRuns = [];
      for (let i = 0; i < exercises.length; i++) {
        const ex = exercises[i];
        const exCode = (ex.studentCode ?? "").trim();
        const label = ex.title?.trim() || `TODO ${i + 1}`;
        if (!exCode) {
          perTodoRuns.push({ label, compiled: false, output: "Code vide." });
          continue;
        }
        const run = await runSingleFileCode(language, exCode);
        perTodoRuns.push({
          label,
          compiled: run.payload.compiled && run.payload.ok !== false ? run.payload.compiled : run.payload.compiled,
          output: run.payload.output ?? "",
        });
      }
    }

    const todoMax = exercises.length > 0 ? roundQuarter(exercises.length * 1.5) : 20;
    const executionSummary = gradeReport
      ? `Compilation Java: ${gradeReport.compiled ? "OK" : "Échec"} (${gradeReport.compileOutput}). Tests: ${gradeReport.passedCount}/${gradeReport.totalCount}, score tests: ${gradeReport.score}/20.`
      : perTodoRuns
        ? `Résultats compilation par TODO:\n${perTodoRuns.map((r, i) => `${i + 1}. ${r.label}: ${r.compiled ? "COMPILE OK" : "ECHEC COMPILATION"} — ${r.output.slice(0, 300)}`).join("\n")}`
        : singleRun
          ? `Compilation: ${singleRun.compiled ? "OK" : "Échec"}, Exécution: ${singleRun.ok ? "OK" : "Échec"}. Sortie:\n${singleRun.output.slice(0, 2000)}`
          : `Compilation/Exécution Java: ${projectRunOk ? "OK" : "Échec"}.\n${projectRunOutput.slice(0, 2000)}`;

    const prompt = [
      `Évaluation : ${assignmentTitle} (${language})`,
      assignmentDescription ? `Consignes : ${assignmentDescription}` : "",
      exercises.length > 0
        ? `Exercices/TODOs (barème: 1.5 point par TODO, total ${todoMax}) :\n${exercises.map((e, i) => `${i + 1}. ${e.title ?? ""}: ${e.description ?? ""}`).join("\n")}`
        : "",
      `Résultat réel du compilateur / tests :\n${executionSummary}`,
      `Code soumis par l'étudiant (tronqué à 12000 caractères) :\n${code.slice(0, 12_000)}`,
      exercises.length > 0
        ? `Règle de notation STRICTE: chaque TODO vaut 1.5 point. Un TODO obtient 1.5 UNIQUEMENT s'il compile correctement (et est implémenté). Sinon 0. Note finale = somme des points (max ${todoMax}). Réponds en JSON strict: {"score": number, "feedback": string}.`
        : `Attribue une note juste sur 20 (format JSON strict: {"score": number, "feedback": string}) qui sera ensuite vérifiée par l'enseignant.`,
    ]
      .filter(Boolean)
      .join("\n\n");

    // For TODO-based grading with per-exercise runs, compute deterministically (no LLM drift).
    if (perTodoRuns && hasPerExerciseCode) {
      const perTodoPoints = 1.5;
      const results = exercises.map((ex, i) => {
        const label = ex.title?.trim() || `TODO ${i + 1}`;
        const exStudent = (ex.studentCode ?? "").trim();
        const exStarter = ex.starterCode ?? "";
        const unchanged = stripNonEssential(exStudent) === stripNonEssential(exStarter) && stripNonEssential(exStarter).length > 0;
        const stillHasTodo = hasTodoMarkers(exStudent);
        const compiled = perTodoRuns?.[i]?.compiled ?? false;
        const passed = exStudent.length > 0 && !unchanged && !stillHasTodo && compiled;
        let reason = "non implémenté";
        if (exStudent.length === 0) reason = "code vide";
        else if (unchanged) reason = "non modifié";
        else if (stillHasTodo) reason = "TODO encore présent";
        else if (!compiled) reason = "ne compile pas";
        else reason = "compile correctement";
        return { label, passed, reason, compiled, output: perTodoRuns?.[i]?.output ?? "" };
      });
      const passedCount = results.filter((r) => r.passed).length;
      const score = roundQuarter(passedCount * perTodoPoints);
      const maxScore = roundQuarter(exercises.length * perTodoPoints);
      const details = results
        .map((r, i) => `${i + 1}. ${r.label}: ${r.passed ? "✅ 1.5/1.5" : "❌ 0/1.5"} (${r.reason})`)
        .join(" | ");
      return NextResponse.json({
        score,
        maxScore,
        feedback: `Barème TODO: 1.5 pt par TODO (compilation requise). Résultat: ${passedCount}/${exercises.length} TODO validé(s) = ${score}/${maxScore}. ${details}`,
        source: "local-analyzer",
        gradeReport,
        perTodoResults: results,
      });
    }

    // If exercises exist but no per-exercise code (single editor), use deterministic TODO scoring based on singleRun
    if (exercises.length > 0 && !gradeReport && projectFiles.length === 0) {
      const local = evaluateLocally({
        language,
        code,
        starterCode,
        assignmentTitle,
        assignmentDescription,
        exercises,
        singleRun,
        gradeReport,
        projectRunOk,
        projectRunOutput,
      });
      return NextResponse.json({
        score: local.score,
        maxScore: local.maxScore,
        feedback: local.feedback,
        source: "local-analyzer",
        gradeReport,
      });
    }

    const external = code.trim() ? await tryExternalLlm(prompt) : null;
    if (external) {
      return NextResponse.json({
        score: external.score,
        maxScore: 20,
        feedback: external.feedback,
        source: external.source,
        gradeReport,
      });
    }

    const local = evaluateLocally({
      language,
      code,
      starterCode,
      assignmentTitle,
      assignmentDescription,
      exercises,
      singleRun,
      gradeReport,
      projectRunOk,
      projectRunOutput,
    });

    return NextResponse.json({
      score: local.score,
      maxScore: local.maxScore,
      feedback: local.feedback,
      source: "local-analyzer",
      gradeReport,
    });
  } catch (error) {
    return NextResponse.json(
      {
        score: 0,
        maxScore: 20,
        feedback: `Évaluation IA indisponible (${error instanceof Error ? error.message : String(error)}).`,
        source: "local-analyzer",
        gradeReport: null,
      },
      { status: 500 },
    );
  }
}

