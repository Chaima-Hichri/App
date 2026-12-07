import type { CodeLanguage } from "@/types/integrity";

export interface AiIndicator {
  code: string;
  label: string;
  detail: string;
  weight: number;
}

export interface AiAnalysis {
  suspicionScore: number;
  indicators: AiIndicator[];
  details: {
    commentDensity: number;
    identifierEntropy: number;
    structuralRegularity: number;
    lineCount: number;
    notes: string;
  };
}

const AI_PHRASES: Array<{ pattern: RegExp; label: string; detail: string; weight: number }> = [
  { pattern: /\bas an ai\b|\ben tant qu'?ia\b/i, label: "Mention d'IA", detail: "Le code ou ses commentaires mentionnent une IA.", weight: 30 },
  { pattern: /\bhere(?:'s| is)\b|\bvoici\b/i, label: "Formule de réponse", detail: "Formulation typique d'une réponse générée (\"Here is...\", \"Voici...\").", weight: 14 },
  { pattern: /\bcertainly\b|\bsure[,!]|\bbien sûr\b/i, label: "Formule conversationnelle", detail: "Marqueur conversationnel peu fréquent dans du code étudiant.", weight: 12 },
  { pattern: /\bthe following (?:code|function|program)\b|\ble code suivant\b/i, label: "Commentaire explicatif générique", detail: "Commentaire introductif typique d'un assistant.", weight: 12 },
  { pattern: /\bnote that\b|\bnotez que\b|\bimportant\s*:/i, label: "Commentaire pédagogique", detail: "Explications détaillées ajoutées au code.", weight: 8 },
  { pattern: /\bstep\s*\d\b|\bétape\s*\d\b|\bexplanation\s*:|\bexplication\s*:/i, label: "Structure pas à pas", detail: "Le code contient une explication structurée en étapes.", weight: 12 },
  { pattern: /\btime complexity\b|\bspace complexity\b|\bcomplexité\b/i, label: "Analyse de complexité", detail: "Analyse de complexité ajoutée en commentaire, typique d'une génération IA.", weight: 10 },
  { pattern: /```/, label: "Délimiteurs Markdown", detail: "Le code contient des délimiteurs Markdown (```), souvent copiés depuis un chat.", weight: 22 },
  { pattern: /[“”‘’—]/, label: "Ponctuation non ASCII", detail: "Guillemets ou tirets typographiques, fréquents dans un copier-coller.", weight: 10 },
  { pattern: /[\u{1F300}-\u{1FAFF}]/u, label: "Emoji", detail: "Présence d'emoji dans le code ou les commentaires.", weight: 10 },
];

function extractComments(code: string, language: CodeLanguage): { comments: string[]; commentChars: number } {
  const comments: string[] = [];
  let commentChars = 0;

  if (language === "python") {
    for (const line of code.split("\n")) {
      const index = line.indexOf("#");
      if (index >= 0) {
        const comment = line.slice(index + 1);
        comments.push(comment);
        commentChars += comment.length;
      }
    }
    return { comments, commentChars };
  }

  const block = /\/\*([\s\S]*?)\*\//g;
  let match: RegExpExecArray | null;
  while ((match = block.exec(code)) !== null) {
    comments.push(match[1]);
    commentChars += match[1].length;
  }
  const lineComment = /\/\/([^\n]*)/g;
  while ((match = lineComment.exec(code)) !== null) {
    comments.push(match[1]);
    commentChars += match[1].length;
  }
  return { comments, commentChars };
}

function identifierStats(code: string): { averageLength: number; entropy: number; count: number } {
  const identifiers = code.match(/[A-Za-z_$][A-Za-z0-9_$]{2,}/g) ?? [];
  if (identifiers.length === 0) return { averageLength: 0, entropy: 0, count: 0 };
  const unique = new Set(identifiers);
  const averageLength = identifiers.reduce((sum, id) => sum + id.length, 0) / identifiers.length;
  const ratio = unique.size / identifiers.length;
  return { averageLength, entropy: ratio, count: identifiers.length };
}

function indentationRegularity(code: string): number {
  const lines = code.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length < 4) return 0;
  const indents = lines.map((line) => line.match(/^[ \t]*/)?.[0].length ?? 0);
  const nonZero = indents.filter((value) => value > 0);
  if (nonZero.length === 0) return 0;
  const multiplesOfTwo = nonZero.filter((value) => value % 2 === 0).length / nonZero.length;
  return multiplesOfTwo;
}

export function analyzeAiIndicators(code: string, language: CodeLanguage): AiAnalysis {
  const indicators: AiIndicator[] = [];
  const lineCount = code.split("\n").length;
  const { comments, commentChars } = extractComments(code, language);
  const commentDensity = code.length > 0 ? commentChars / code.length : 0;
  const { averageLength, entropy } = identifierStats(code);
  const structuralRegularity = indentationRegularity(code);

  const joinedComments = comments.join("\n");
  for (const phrase of AI_PHRASES) {
    if (phrase.pattern.test(joinedComments) || phrase.pattern.test(code)) {
      indicators.push({ code: "ai_phrase", label: phrase.label, detail: phrase.detail, weight: phrase.weight });
    }
  }

  if (commentDensity > 0.5) {
    indicators.push({
      code: "comment_density_very_high",
      label: "Densité de commentaires très élevée",
      detail: `${Math.round(commentDensity * 100)} % du code est commenté.`,
      weight: 18,
    });
  } else if (commentDensity > 0.3) {
    indicators.push({
      code: "comment_density_high",
      label: "Densité de commentaires élevée",
      detail: `${Math.round(commentDensity * 100)} % du code est commenté.`,
      weight: 10,
    });
  }

  if (comments.some((comment) => comment.trim().length > 80)) {
    indicators.push({
      code: "long_explanatory_comments",
      label: "Commentaires explicatifs longs",
      detail: "Un ou plusieurs commentaires dépassent 80 caractères.",
      weight: 8,
    });
  }

  if (averageLength > 12 && entropy > 0.6) {
    indicators.push({
      code: "descriptive_identifiers",
      label: "Identifiants très descriptifs",
      detail: `Longueur moyenne des identifiants : ${averageLength.toFixed(1)} caractères.`,
      weight: 7,
    });
  }

  if (structuralRegularity > 0.95 && lineCount > 12) {
    indicators.push({
      code: "uniform_formatting",
      label: "Formatage très uniforme",
      detail: "Indentation régulière sur l'ensemble du fichier.",
      weight: 5,
    });
  }

  if (lineCount > 15 && !/\b(TODO|FIXME|XXX)\b/i.test(code) && !/[ \t]+$/m.test(code)) {
    indicators.push({
      code: "polished_output",
      label: "Code particulièrement poli",
      detail: "Aucun TODO, FIXME ni espace de fin de ligne détecté.",
      weight: 5,
    });
  }

  if (/\b(public|private|protected)\s+(static\s+)?(void|int|String|boolean|double|float|char|long)\b/.test(code) && /\/\*\*[\s\S]*?@param/.test(code)) {
    indicators.push({
      code: "javadoc_complete",
      label: "Documentation Javadoc complète",
      detail: "Javadoc structurée avec balises @param.",
      weight: 7,
    });
  }

  const suspicionScore = Math.min(
    100,
    indicators.reduce((sum, indicator) => sum + indicator.weight, 0),
  );

  return {
    suspicionScore,
    indicators: indicators.sort((a, b) => b.weight - a.weight),
    details: {
      commentDensity: Number(commentDensity.toFixed(3)),
      identifierEntropy: Number(entropy.toFixed(3)),
      structuralRegularity: Number(structuralRegularity.toFixed(3)),
      lineCount,
      notes:
        "Score purement indicatif. Les détecteurs de code généré par IA sont imparfaits et ne constituent jamais une preuve. Aucune sanction ne doit être prise sur ce seul indicateur.",
    },
  };
}
