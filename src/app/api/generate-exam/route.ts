import { NextResponse } from "next/server";
import type { CodeLanguage } from "@/types/integrity";

export const runtime = "nodejs";

interface Body {
  prompt?: string;
  language?: CodeLanguage;
}

function extractJson(raw: string): any | null {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

async function callGemini(prompt: string, key: string): Promise<string | null> {
  const models = [process.env.GEMINI_MODEL, "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash"].filter(Boolean) as string[];
  for (const model of models) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, responseMimeType: "application/json" },
          }),
        },
      );
      if (r.ok) {
        const d = await r.json();
        const text = String(d?.candidates?.[0]?.content?.parts?.[0]?.text ?? "");
        if (text.trim()) return text;
      }
    } catch { /* try next */ }
  }
  return null;
}

async function callLlm(prompt: string): Promise<string | null> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) { const t = await callGemini(prompt, geminiKey); if (t) return t; }
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
          temperature: 0.4,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "Tu es un enseignant. Réponds uniquement en JSON valide." },
            { role: "user", content: prompt },
          ],
        }),
      });
      if (r.ok) {
        const d = await r.json();
        const text = String(d?.choices?.[0]?.message?.content ?? "");
        if (text.trim()) return text;
      }
    } catch { /* */ }
  }
  return null;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const userPrompt = String(body.prompt ?? "").trim();
  const language = (body.language ?? "java") as CodeLanguage;
  if (!userPrompt) return NextResponse.json({ error: "Le prompt est requis." }, { status: 400 });

  const prompt = `Tu es un enseignant expert. Génère un examen selon la demande suivante.
DEMANDE: ${userPrompt}
Langage (pour les exercices code): ${language}.

Retourne UNIQUEMENT un JSON valide:
{
  "title": "titre de l'examen",
  "description": "consigne générale",
  "items": [
    {
      "kind": "mcq",
      "title": "QCM 1 - ...",
      "question": "énoncé de la question",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "correctIndex": 0,
      "points": 2,
      "explanation": "courte explication"
    },
    {
      "kind": "code",
      "title": "Problème 1 - ...",
      "description": "énoncé détaillé du problème",
      "starterCode": "code de départ minimal SANS solution et SANS indice (juste commentaire d'énoncé en tête + structure/classe vide)",
      "points": 8
    }
  ]
}

Règles:
- Respecte exactement la demande (nombre de QCM, problèmes, etc.). Si non précisé: 4 QCM + 1 problème.
- Somme des points = 20.
- kind = "mcq" ou "code".
- QCM: 3-5 options, correctIndex index 0-based de la bonne réponse.
- code: starterCode = uniquement un bloc commentaire d'énoncé en tête + structure vide. AUCUNE solution, AUCUN TODO-indice. Langage=${language}.
- Français, niveau universitaire.`;

  const raw = await callLlm(prompt);
  const parsed = raw ? extractJson(raw) : null;
  if (!parsed || !Array.isArray(parsed.items)) {
    return NextResponse.json({ error: "Génération IA impossible. Vérifiez la clé GEMINI/OPENAI." }, { status: 502 });
  }

  const items = parsed.items.slice(0, 30).map((it: any, i: number) => {
    const kind = it?.kind === "mcq" ? "mcq" : "code";
    if (kind === "mcq") {
      const options = Array.isArray(it.options) ? it.options.map((o: any) => String(o)).slice(0, 6) : [];
      const correctIndex = Math.max(0, Math.min(options.length - 1, Number(it.correctIndex) || 0));
      return {
        kind: "mcq" as const,
        title: String(it.title ?? `QCM ${i + 1}`).slice(0, 120),
        question: String(it.question ?? it.description ?? "").slice(0, 4000),
        options,
        correctIndex,
        points: Math.max(0, Number(it.points) || 1),
        explanation: String(it.explanation ?? "").slice(0, 1000),
      };
    }
    return {
      kind: "code" as const,
      title: String(it.title ?? `Problème ${i + 1}`).slice(0, 120),
      description: String(it.description ?? it.question ?? "").slice(0, 4000),
      starterCode: String(it.starterCode ?? ""),
      points: Math.max(0, Number(it.points) || 1),
    };
  });

  return NextResponse.json({
    title: String(parsed.title ?? "Examen").slice(0, 200),
    description: String(parsed.description ?? "").slice(0, 2000),
    items,
    source: process.env.GEMINI_API_KEY ? "gemini" : "openai",
  });
}
