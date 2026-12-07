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
}): { score: number; feedback: string } {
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

  if (!code.trim()) {
    return {
      score: 0,
      feedback: "Évaluation IA : aucun code soumis (copie vide). Note attribuée : 0 / 20.",
    };
  }

  const normalizedStudent = stripNonEssential(code);
  const normalizedStarter = stripNonEssential(starterCode);
  if (normalizedStarter.length > 0 && normalizedStudent === normalizedStarter) {
    return {
      score: 0,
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
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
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
      // Fall back to OpenAI or local evaluator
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
    const executionSummary = gradeReport
      ? `Compilation Java: ${gradeReport.compiled ? "OK" : "Échec"} (${gradeReport.compileOutput}). Tests: ${gradeReport.passedCount}/${gradeReport.totalCount}, score tests: ${gradeReport.score}/20.`
      : singleRun
        ? `Compilation: ${singleRun.compiled ? "OK" : "Échec"}, Exécution: ${singleRun.ok ? "OK" : "Échec"}. Sortie:\n${singleRun.output.slice(0, 2000)}`
        : `Compilation/Exécution Java: ${projectRunOk ? "OK" : "Échec"}.\n${projectRunOutput.slice(0, 2000)}`;

    const prompt = [
      `Évaluation : ${assignmentTitle} (${language})`,
      assignmentDescription ? `Consignes : ${assignmentDescription}` : "",
      exercises.length > 0
        ? `Exercices :\n${exercises.map((e, i) => `${i + 1}. ${e.title ?? ""}: ${e.description ?? ""}`).join("\n")}`
        : "",
      `Résultat réel du compilateur / tests :\n${executionSummary}`,
      `Code soumis par l'étudiant (tronqué à 12000 caractères) :\n${code.slice(0, 12_000)}`,
      `Attribue une note juste sur 20 (format JSON strict: {"score": number, "feedback": string}) qui sera ensuite vérifiée par l'enseignant.`,
    ]
      .filter(Boolean)
      .join("\n\n");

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
      maxScore: 20,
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

