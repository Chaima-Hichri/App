import { NextResponse } from "next/server";
import type { CodeLanguage, JavaMatchMode } from "@/types/integrity";

export const runtime = "nodejs";

interface Body {
  statement?: string;
  correction?: string;
  language?: CodeLanguage;
  mode?: "single" | "java_zip";
}

interface SuggestedExercise {
  title: string;
  description: string;
  starterCode: string;
  points: number;
}

interface SuggestedTest {
  name: string;
  mainClass: string;
  expectedOutput: string;
  matchMode: JavaMatchMode;
  stdin: string;
  points: number;
  forbidTodo: boolean;
}

function extractJson(raw: string): any | null {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

async function callGemini(prompt: string, key: string): Promise<string | null> {
  const models = [
    process.env.GEMINI_MODEL,
    "gemini-flash-latest",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ].filter(Boolean) as string[];
  for (const model of models) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
          }),
        },
      );
      if (r.ok) {
        const d = await r.json();
        const text = String(d?.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
        if (text.trim()) return text;
      }
    } catch { /* try next model */ }
  }
  return null;
}

async function callLlm(prompt: string): Promise<string | null> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    const text = await callGemini(prompt, geminiKey);
    if (text) return text;
  }
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
          temperature: 0.2,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Tu es un assistant pédagogique. Réponds uniquement en JSON valide." },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (r.ok) {
        const d = await r.json();
        const text = String(d?.choices?.[0]?.message?.content ?? "");
        if (text.trim()) return text;
      }
    } catch { /* fallthrough */ }
  }
  return null;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const statement = String(body.statement ?? "").trim();
  const correction = String(body.correction ?? "").trim();
  const language = (body.language ?? "java") as CodeLanguage;
  const mode = body.mode === "java_zip" ? "java_zip" : "single";

  if (!statement) {
    return NextResponse.json({ error: "L'énoncé de l'examen est requis." }, { status: 400 });
  }

  const prompt = `Tu es un enseignant en informatique. À partir de l'énoncé d'examen ci-dessous, décompose-le en exercices indépendants notés.
Langage: ${language}. Mode: ${mode}.

Retourne UNIQUEMENT un JSON valide avec cette forme:
{
  "title": "titre court de l'examen",
  "description": "consigne générale courte",
  "exercises": [
    {
      "title": "Exercice 1 - ...",
      "description": "consigne précise de l'exercice",
      "starterCode": "code de départ avec des marqueurs TODO pour l'étudiant (dans le langage demandé)",
      "points": 5
    }
  ],
  "tests": [
    {
      "name": "Test ...",
      "mainClass": "Main",
      "expectedOutput": "sortie attendue si connue",
      "matchMode": "contains",
      "stdin": "",
      "points": 5,
      "forbidTodo": true
    }
  ],
  "correctionNotes": "bref résumé de la correction / points clés"
}

Règles:
- "exercises": 1 à 8 exercices. Le starterCode doit compiler/autant que possible et contenir des TODO clairs là où l'étudiant doit coder.
- La somme des points des exercices doit faire 20.
- "tests": propose des cas de test simples basés sur l'énoncé${correction ? " et sur la correction fournie" : ""}. Si le langage n'est pas Java ou si incertain, renvoie [].
- matchMode parmi: contains, lines, exact, regex, compile_only.
- N'invente pas de sortie si elle n'est pas déterminable; préfère compile_only ou contains.
- Réponds en français.

ÉNONCÉ:
${statement.slice(0, 12000)}
${correction ? `\nCORRECTION (référence, à utiliser pour vérifier/cohérence, NE PAS la donner aux étudiants):\n${correction.slice(0, 12000)}` : ""}
`;

  const raw = await callLlm(prompt);
  let parsed: any = raw ? extractJson(raw) : null;

  // Fallback sans IA : découpage heuristique de l'énoncé (pas de clé requise).
  if (!parsed || !Array.isArray(parsed.exercises)) {
    const chunks = statement
      .split(/(?=(?:^|\n)\s*(?:Exercice|EXERCICE|Question|QUESTION|Partie|PARTIE|Probl[eè]me|PROBLEME)\s*[\dA-Z])/)
      .map((s) => s.trim())
      .filter((s) => s.length > 30);
    const parts = (chunks.length > 0 ? chunks : [statement.trim()]).slice(0, 8);
    const basePts = Math.floor(20 / parts.length);
    const extra = 20 - basePts * parts.length;
    const todoBlock = (lang: string) => {
      if (lang === "python") return "def solution():\n    # TODO: implémenter la solution\n    pass\n\nif __name__ == \"__main__\":\n    # TODO: tests\n    pass\n";
      if (lang === "c") return "#include <stdio.h>\n\nint main(void) {\n    /* TODO: implémenter la solution */\n    return 0;\n}\n";
      if (lang === "cpp") return "#include <iostream>\nusing namespace std;\n\nint main() {\n    // TODO: implémenter la solution\n    return 0;\n}\n";
      if (lang === "javascript") return "function solution() {\n  // TODO: implémenter la solution\n}\n\n// TODO: tests\nconsole.log(solution());\n";
      return "public class Main {\n    public static void main(String[] args) {\n        // TODO: implémenter la solution\n    }\n}\n";
    };
    parsed = {
      title: (statement.split("\n").find((l) => l.trim().length > 5)?.trim() ?? "Examen").slice(0, 80),
      description: "Complétez les exercices suivants.",
      exercises: parts.map((p, i) => {
        const firstLine = (p.split("\n").find((l) => l.trim().length > 0) ?? `Exercice ${i + 1}`).trim().slice(0, 80);
        return {
          title: firstLine || `Exercice ${i + 1}`,
          description: p.slice(0, 3000),
          starterCode: todoBlock(language),
          points: basePts + (i < extra ? 1 : 0),
        };
      }),
      tests: [],
      correctionNotes: correction ? "Correction de référence fournie (utilisée comme guide, non affichée aux étudiants). " + correction.slice(0, 800) : "Aucune clé IA configurée (GEMINI_API_KEY/OPENAI_API_KEY) : décomposition heuristique. Ajoutez une clé pour une décomposition plus précise.",
    };
  }

  const exercises: SuggestedExercise[] = parsed.exercises
    .filter((e: any) => e && typeof e === "object")
    .slice(0, 12)
    .map((e: any, i: number) => ({
      title: String(e.title ?? `Exercice ${i + 1}`).slice(0, 120),
      description: String(e.description ?? "").slice(0, 4000),
      starterCode: String(e.starterCode ?? ""),
      points: Math.max(0, Number(e.points) || 0),
    }));

  const allowed: JavaMatchMode[] = ["contains", "lines", "exact", "regex", "compile_only"];
  const tests: SuggestedTest[] = Array.isArray(parsed.tests)
    ? parsed.tests
        .filter((t: any) => t && typeof t === "object")
        .slice(0, 20)
        .map((t: any, i: number) => ({
          name: String(t.name ?? `Test ${i + 1}`).slice(0, 120),
          mainClass: String(t.mainClass ?? "Main").slice(0, 200),
          expectedOutput: String(t.expectedOutput ?? ""),
          matchMode: (allowed.includes(t.matchMode) ? t.matchMode : "contains") as JavaMatchMode,
          stdin: String(t.stdin ?? ""),
          points: Math.max(0, Number(t.points) || 1),
          forbidTodo: Boolean(t.forbidTodo ?? true),
        }))
    : [];

  const source = raw
    ? (process.env.GEMINI_API_KEY ? "gemini" : "openai")
    : "heuristic";

  return NextResponse.json({
    title: String(parsed.title ?? "").slice(0, 200),
    description: String(parsed.description ?? "").slice(0, 2000),
    exercises,
    tests: language === "java" ? tests : [],
    correctionNotes: String(parsed.correctionNotes ?? "").slice(0, 4000),
    source,
  });
}
