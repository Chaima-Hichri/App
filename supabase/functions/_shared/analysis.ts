// Shared, dependency-free analysis used by Supabase Edge Functions.
// Runs on Deno. Kept self-contained so it can be deployed without bundling the Next app.

export type CodeLanguage = "java" | "c" | "cpp" | "python" | "javascript";

export interface Token {
  kind: "identifier" | "keyword" | "number" | "string" | "operator" | "punctuation";
  value: string;
}

const KEYWORDS: Record<CodeLanguage, Set<string>> = {
  java: new Set(["abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default", "do", "double", "else", "enum", "extends", "final", "finally", "float", "for", "if", "implements", "import", "instanceof", "int", "interface", "long", "new", "package", "private", "protected", "public", "return", "short", "static", "super", "switch", "synchronized", "this", "throw", "throws", "try", "void", "volatile", "while", "true", "false", "null"]),
  c: new Set(["auto", "break", "case", "char", "const", "continue", "default", "do", "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline", "int", "long", "register", "restrict", "return", "short", "signed", "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned", "void", "volatile", "while"]),
  cpp: new Set(["auto", "bool", "break", "case", "catch", "char", "class", "const", "constexpr", "continue", "default", "delete", "do", "double", "else", "enum", "explicit", "extern", "false", "float", "for", "friend", "if", "inline", "int", "long", "namespace", "new", "nullptr", "operator", "private", "protected", "public", "return", "short", "signed", "sizeof", "static", "struct", "switch", "template", "this", "throw", "true", "try", "typedef", "typename", "union", "unsigned", "using", "virtual", "void", "volatile", "while"]),
  python: new Set(["and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "False", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "None", "nonlocal", "not", "or", "pass", "raise", "return", "True", "try", "while", "with", "yield"]),
  javascript: new Set(["async", "await", "break", "case", "catch", "class", "const", "continue", "default", "delete", "do", "else", "export", "extends", "false", "finally", "for", "function", "if", "import", "in", "instanceof", "let", "new", "null", "return", "static", "super", "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "yield"]),
};

export function stripComments(code: string, language: CodeLanguage): string {
  if (language === "python") {
    return code.split("\n").map((line) => line.replace(/(^|[^\\])#.*$/, "$1")).join("\n");
  }
  let out = "";
  let i = 0;
  let inBlock = false;
  let inLine = false;
  let quote: string | null = null;
  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1];
    if (inBlock) {
      if (c === "*" && next === "/") { inBlock = false; i += 2; continue; }
      i += 1; continue;
    }
    if (inLine) {
      if (c === "\n") { inLine = false; out += c; }
      i += 1; continue;
    }
    if (quote) {
      out += c;
      if (c === "\\") { out += code[i + 1] ?? ""; i += 2; continue; }
      if (c === quote) quote = null;
      i += 1; continue;
    }
    if (c === "/" && next === "/") { inLine = true; i += 2; continue; }
    if (c === "/" && next === "*") { inBlock = true; i += 2; continue; }
    if (c === '"' || c === "'" || c === "`") { quote = c; out += c; i += 1; continue; }
    out += c;
    i += 1;
  }
  return out;
}

export function tokenize(code: string, language: CodeLanguage): Token[] {
  const clean = stripComments(code, language);
  const keywords = KEYWORDS[language];
  const tokens: Token[] = [];
  let i = 0;
  while (i < clean.length) {
    const c = clean[i];
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      let value = quote;
      i += 1;
      while (i < clean.length) {
        const ch = clean[i];
        value += ch;
        if (ch === "\\") { value += clean[i + 1] ?? ""; i += 2; continue; }
        i += 1;
        if (ch === quote) break;
      }
      tokens.push({ kind: "string", value });
      continue;
    }
    if (/[0-9]/.test(c)) {
      let value = "";
      while (i < clean.length && /[0-9a-fA-FxX._]/.test(clean[i])) { value += clean[i]; i += 1; }
      tokens.push({ kind: "number", value });
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let value = "";
      while (i < clean.length && /[A-Za-z0-9_$]/.test(clean[i])) { value += clean[i]; i += 1; }
      tokens.push({ kind: keywords.has(value) ? "keyword" : "identifier", value });
      continue;
    }
    if ("(){}[];,.".includes(c)) {
      tokens.push({ kind: "punctuation", value: c });
      i += 1;
      continue;
    }
    if ("+-*/%=<>!&|^~?:".includes(c)) {
      let value = c;
      i += 1;
      while (i < clean.length && "+-*/%=<>!&|^~?:".includes(clean[i])) { value += clean[i]; i += 1; }
      tokens.push({ kind: "operator", value });
      continue;
    }
    i += 1;
  }
  return tokens;
}

export function structuralTokens(tokens: Token[]): string[] {
  return tokens.map((token) => {
    if (token.kind === "identifier") return "ID";
    if (token.kind === "number") return "NUM";
    if (token.kind === "string") return "STR";
    return token.value;
  });
}

export function kGrams(sequence: string[], k: number): Set<string> {
  const grams = new Set<string>();
  if (sequence.length === 0) return grams;
  if (sequence.length < k) { grams.add(sequence.join("\u0001")); return grams; }
  for (let i = 0; i <= sequence.length - k; i += 1) grams.add(sequence.slice(i, i + k).join("\u0001"));
  return grams;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) if (large.has(item)) intersection += 1;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface ComparisonResult {
  tokenSimilarity: number;
  normalizedSimilarity: number;
  structuralSimilarity: number;
  overallSimilarity: number;
  method: string;
  confidence: number;
  sharedFragments: string[];
}

export function compareCode(a: string, b: string, language: CodeLanguage): ComparisonResult {
  const tokensA = tokenize(a, language);
  const tokensB = tokenize(b, language);
  const rawA = tokensA.map((token) => `${token.kind}:${token.value}`);
  const rawB = tokensB.map((token) => `${token.kind}:${token.value}`);
  const seqA = structuralTokens(tokensA);
  const seqB = structuralTokens(tokensB);

  const tokenSimilarity = jaccard(kGrams(rawA, 5), kGrams(rawB, 5));
  const normalizedSimilarity = jaccard(kGrams(seqA, 5), kGrams(seqB, 5));

  const depthA: string[] = [];
  let depth = 0;
  for (const token of seqA) {
    if (token === "{") depth += 1;
    depthA.push(`${depth}:${token}`);
    if (token === "}") depth = Math.max(0, depth - 1);
  }
  const depthB: string[] = [];
  depth = 0;
  for (const token of seqB) {
    if (token === "{") depth += 1;
    depthB.push(`${depth}:${token}`);
    if (token === "}") depth = Math.max(0, depth - 1);
  }
  const structuralSimilarity = jaccard(kGrams(depthA, 6), kGrams(depthB, 6));
  const overallSimilarity = tokenSimilarity * 0.5 + normalizedSimilarity * 0.3 + structuralSimilarity * 0.2;
  const minTokens = Math.min(seqA.length, seqB.length);

  const valuesA = tokensA.map((token) => token.value);
  const valuesB = tokensB.map((token) => token.value);
  const gramsB = kGrams(valuesB, 5);
  const shared: string[] = [];
  for (let i = 0; i <= valuesA.length - 5; i += 1) {
    const gram = valuesA.slice(i, i + 5).join("\u0001");
    if (gramsB.has(gram) && !shared.includes(gram)) shared.push(gram);
    if (shared.length >= 5) break;
  }

  return {
    tokenSimilarity: Number(tokenSimilarity.toFixed(4)),
    normalizedSimilarity: Number(normalizedSimilarity.toFixed(4)),
    structuralSimilarity: Number(structuralSimilarity.toFixed(4)),
    overallSimilarity: Number(overallSimilarity.toFixed(4)),
    method: "token+structural",
    confidence: Number(Math.max(0.15, Math.min(0.98, minTokens / 120)).toFixed(3)),
    sharedFragments: shared.map((gram) => gram.split("\u0001").join(" ")),
  };
}

export interface AiIndicator {
  code: string;
  label: string;
  detail: string;
  weight: number;
}

export function analyzeAiIndicators(code: string, language: CodeLanguage) {
  const indicators: AiIndicator[] = [];
  const lineCount = code.split("\n").length;

  const commentMatches: string[] = [];
  if (language === "python") {
    for (const line of code.split("\n")) {
      const index = line.indexOf("#");
      if (index >= 0) commentMatches.push(line.slice(index + 1));
    }
  } else {
    const block = /\/\*([\s\S]*?)\*\//g;
    let match: RegExpExecArray | null;
    while ((match = block.exec(code)) !== null) commentMatches.push(match[1]);
    const lineComment = /\/\/([^\n]*)/g;
    while ((match = lineComment.exec(code)) !== null) commentMatches.push(match[1]);
  }
  const commentChars = commentMatches.join("").length;
  const commentDensity = code.length > 0 ? commentChars / code.length : 0;

  const phrases: Array<[RegExp, string, string, number]> = [
    [/\bas an ai\b|\ben tant qu'?ia\b/i, "Mention d'IA", "Le code mentionne une IA.", 30],
    [/\bhere(?:'s| is)\b|\bvoici\b/i, "Formule de réponse", "Formulation typique d'une réponse générée.", 14],
    [/\bcertainly\b|\bsure[,!]|\bbien sûr\b/i, "Formule conversationnelle", "Marqueur conversationnel.", 12],
    [/\bthe following (?:code|function|program)\b|\ble code suivant\b/i, "Commentaire explicatif générique", "Commentaire introductif typique.", 12],
    [/\bnote that\b|\bnotez que\b|\bimportant\s*:/i, "Commentaire pédagogique", "Explications détaillées ajoutées.", 8],
    [/\bstep\s*\d\b|\bétape\s*\d\b|\bexplanation\s*:|\bexplication\s*:/i, "Structure pas à pas", "Explication structurée en étapes.", 12],
    [/\btime complexity\b|\bspace complexity\b|\bcomplexité\b/i, "Analyse de complexité", "Analyse de complexité en commentaire.", 10],
    [/```/, "Délimiteurs Markdown", "Délimiteurs Markdown copiés depuis un chat.", 22],
    [/[“”‘’—]/, "Ponctuation non ASCII", "Ponctuation typographique.", 10],
  ];

  for (const [pattern, label, detail, weight] of phrases) {
    if (pattern.test(commentMatches.join("\n")) || pattern.test(code)) {
      indicators.push({ code: "ai_phrase", label, detail, weight });
    }
  }

  if (commentDensity > 0.5) {
    indicators.push({ code: "comment_density_very_high", label: "Densité de commentaires très élevée", detail: `${Math.round(commentDensity * 100)} % du code est commenté.`, weight: 18 });
  } else if (commentDensity > 0.3) {
    indicators.push({ code: "comment_density_high", label: "Densité de commentaires élevée", detail: `${Math.round(commentDensity * 100)} % du code est commenté.`, weight: 10 });
  }

  if (commentMatches.some((comment) => comment.trim().length > 80)) {
    indicators.push({ code: "long_explanatory_comments", label: "Commentaires explicatifs longs", detail: "Un commentaire dépasse 80 caractères.", weight: 8 });
  }

  const indents = code.split("\n").filter((line) => line.trim().length > 0).map((line) => line.match(/^[ \t]*/)?.[0].length ?? 0);
  const nonZero = indents.filter((value) => value > 0);
  const regularity = nonZero.length > 0 ? nonZero.filter((value) => value % 2 === 0).length / nonZero.length : 0;
  if (regularity > 0.95 && lineCount > 12) {
    indicators.push({ code: "uniform_formatting", label: "Formatage très uniforme", detail: "Indentation régulière sur tout le fichier.", weight: 5 });
  }

  if (lineCount > 15 && !/\b(TODO|FIXME|XXX)\b/i.test(code) && !/[ \t]+$/m.test(code)) {
    indicators.push({ code: "polished_output", label: "Code particulièrement poli", detail: "Aucun TODO ni espace de fin de ligne.", weight: 5 });
  }

  const suspicionScore = Math.min(100, indicators.reduce((sum, indicator) => sum + indicator.weight, 0));
  return {
    suspicionScore,
    indicators: indicators.sort((a, b) => b.weight - a.weight),
    details: {
      commentDensity: Number(commentDensity.toFixed(3)),
      structuralRegularity: Number(regularity.toFixed(3)),
      lineCount,
      notes: "Score purement indicatif. Les détecteurs de code IA sont imparfaits et ne constituent jamais une preuve.",
    },
  };
}

export interface Settings {
  tab_warning_threshold: number;
  tab_suspicious_threshold: number;
  tab_critical_threshold: number;
  similarity_alert_threshold: number;
  ai_suspicion_threshold: number;
}

export function assessRisk(input: {
  tabSwitches: number;
  awaySeconds: number;
  cameraAlerts: number;
  multipleFaceEvents: number;
  similarityScore: number;
  aiSuspicionScore: number;
  settings: Settings;
}) {
  const { tabSwitches, awaySeconds, cameraAlerts, multipleFaceEvents, similarityScore, aiSuspicionScore, settings } = input;
  let score = 0;
  const reasons: string[] = [];

  if (tabSwitches >= 1) {
    score = 100;
    reasons.push(`${tabSwitches} changement(s) d'onglet détecté(s) — triche avérée (note 0 / 20).`);
  }

  if (awaySeconds >= 120) score += 10;
  else if (awaySeconds >= 60) score += 6;
  else if (awaySeconds >= 30) score += 3;

  if (cameraAlerts > 0) { score += Math.min(25, cameraAlerts * 4); reasons.push(`${cameraAlerts} alerte(s) caméra.`); }
  if (multipleFaceEvents > 0) { score += Math.min(10, multipleFaceEvents * 5); reasons.push(`${multipleFaceEvents} détection(s) de plusieurs visages.`); }

  if (similarityScore >= settings.similarity_alert_threshold) {
    const ratio = (similarityScore - settings.similarity_alert_threshold) / Math.max(0.0001, 1 - settings.similarity_alert_threshold);
    score += Math.min(25, 8 + ratio * 17);
    reasons.push(`Similarité de ${Math.round(similarityScore * 100)} %.`);
  } else if (similarityScore > 0.5) {
    score += similarityScore * 10;
  }

  if (aiSuspicionScore >= settings.ai_suspicion_threshold) {
    const ratio = (aiSuspicionScore - settings.ai_suspicion_threshold) / Math.max(1, 100 - settings.ai_suspicion_threshold);
    score += Math.min(20, 8 + ratio * 12);
    reasons.push(`Indice IA de ${Math.round(aiSuspicionScore)}/100.`);
  } else if (aiSuspicionScore > 30) {
    score += aiSuspicionScore * 0.1;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  let level: "low" | "medium" | "high" = score >= 55 ? "high" : score >= 25 ? "medium" : "low";
  if (tabSwitches >= 1) level = "high";
  else if (tabSwitches >= settings.tab_critical_threshold) level = "high";
  else if (tabSwitches >= settings.tab_suspicious_threshold && level === "low") level = "medium";
  if (multipleFaceEvents >= 2) level = "high";

  return { score, level, reasons };
}
