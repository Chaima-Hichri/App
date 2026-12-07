import type { CodeLanguage } from "@/types/integrity";

export type TokenKind = "identifier" | "keyword" | "number" | "string" | "operator" | "punctuation";

export interface Token {
  kind: TokenKind;
  value: string;
}

const KEYWORDS: Record<CodeLanguage, Set<string>> = {
  java: new Set([
    "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class",
    "const", "continue", "default", "do", "double", "else", "enum", "extends", "final",
    "finally", "float", "for", "if", "implements", "import", "instanceof", "int",
    "interface", "long", "native", "new", "package", "private", "protected", "public",
    "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this",
    "throw", "throws", "transient", "try", "void", "volatile", "while", "true", "false",
    "null", "var", "record", "sealed", "permits", "yield",
  ]),
  c: new Set([
    "auto", "break", "case", "char", "const", "continue", "default", "do", "double",
    "else", "enum", "extern", "float", "for", "goto", "if", "inline", "int", "long",
    "register", "restrict", "return", "short", "signed", "sizeof", "static", "struct",
    "switch", "typedef", "union", "unsigned", "void", "volatile", "while", "true", "false", "NULL",
  ]),
  cpp: new Set([
    "alignas", "alignof", "and", "asm", "auto", "bool", "break", "case", "catch", "char",
    "class", "const", "constexpr", "continue", "decltype", "default", "delete", "do",
    "double", "else", "enum", "explicit", "export", "extern", "false", "float", "for",
    "friend", "goto", "if", "inline", "int", "long", "mutable", "namespace", "new",
    "noexcept", "nullptr", "operator", "or", "private", "protected", "public", "return",
    "short", "signed", "sizeof", "static", "struct", "switch", "template", "this",
    "throw", "true", "try", "typedef", "typename", "union", "unsigned", "using",
    "virtual", "void", "volatile", "while",
  ]),
  python: new Set([
    "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
    "elif", "else", "except", "False", "finally", "for", "from", "global", "if", "import",
    "in", "is", "lambda", "None", "nonlocal", "not", "or", "pass", "raise", "return",
    "True", "try", "while", "with", "yield",
  ]),
  javascript: new Set([
    "async", "await", "break", "case", "catch", "class", "const", "continue", "debugger",
    "default", "delete", "do", "else", "export", "extends", "false", "finally", "for",
    "function", "if", "import", "in", "instanceof", "let", "new", "null", "of", "return",
    "static", "super", "switch", "this", "throw", "true", "try", "typeof", "undefined",
    "var", "void", "while", "with", "yield",
  ]),
};

export function stripComments(code: string, language: CodeLanguage): string {
  if (language === "python") {
    return code
      .split("\n")
      .map((line) => line.replace(/(^|[^\\])#.*$/, "$1"))
      .join("\n");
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

const IDENTIFIER_START = /[A-Za-z_$]/;
const IDENTIFIER_PART = /[A-Za-z0-9_$]/;
const OPERATOR_CHARS = "+-*/%=<>!&|^~?:.";
const PUNCTUATION_CHARS = "(){}[];,";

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

    if (IDENTIFIER_START.test(c)) {
      let value = "";
      while (i < clean.length && IDENTIFIER_PART.test(clean[i])) { value += clean[i]; i += 1; }
      tokens.push({ kind: keywords.has(value) ? "keyword" : "identifier", value });
      continue;
    }

    if (PUNCTUATION_CHARS.includes(c)) {
      tokens.push({ kind: "punctuation", value: c });
      i += 1;
      continue;
    }

    if (OPERATOR_CHARS.includes(c)) {
      let value = c;
      i += 1;
      while (i < clean.length && OPERATOR_CHARS.includes(clean[i]) && clean[i] !== ".") {
        value += clean[i];
        i += 1;
      }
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
  if (sequence.length < k) {
    grams.add(sequence.join("\u0001"));
    return grams;
  }
  for (let i = 0; i <= sequence.length - k; i += 1) {
    grams.add(sequence.slice(i, i + k).join("\u0001"));
  }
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

export function sharedFragments(a: Token[], b: Token[], k: number, limit = 5): string[] {
  const seqA = a.map((token) => token.value);
  const seqB = b.map((token) => token.value);
  const gramsB = kGrams(seqB, k);
  const found = new Set<string>();
  for (let i = 0; i <= seqA.length - k; i += 1) {
    const gram = seqA.slice(i, i + k).join("\u0001");
    if (gramsB.has(gram)) found.add(gram);
    if (found.size >= limit) break;
  }
  return [...found].map((gram) => gram.split("\u0001").join(" "));
}
