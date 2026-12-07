import { parse } from "acorn";
import * as walk from "acorn-walk";
import type { CodeLanguage } from "@/types/integrity";
import { jaccard, kGrams, structuralTokens, tokenize } from "./tokenize";

export interface StructuralSignature {
  supported: boolean;
  method: "ast" | "structural" | "none";
  sequence: string[];
  nodeCount: number;
}

function jsSignature(code: string): StructuralSignature {
  const attempts: Array<{ sourceType: "module" | "script" }> = [{ sourceType: "module" }, { sourceType: "script" }];
  for (const attempt of attempts) {
    try {
      const ast = parse(code, {
        ecmaVersion: "latest",
        sourceType: attempt.sourceType,
        allowReturnOutsideFunction: true,
        allowAwaitOutsideFunction: true,
      });
      const sequence: string[] = [];
      walk.full(ast as unknown as Parameters<typeof walk.full>[0], (node) => {
        sequence.push((node as { type: string }).type);
      });
      return { supported: true, method: "ast", sequence, nodeCount: sequence.length };
    } catch {
      // try the next source type
    }
  }
  return { supported: false, method: "none", sequence: [], nodeCount: 0 };
}

function braceStructuralSignature(code: string, language: CodeLanguage): StructuralSignature {
  const tokens = structuralTokens(tokenize(code, language));
  const sequence: string[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token === "{") depth += 1;
    sequence.push(`${depth}:${token}`);
    if (token === "}") depth = Math.max(0, depth - 1);
  }
  return { supported: sequence.length > 0, method: "structural", sequence, nodeCount: sequence.length };
}

function pythonStructuralSignature(code: string): StructuralSignature {
  const tokens = structuralTokens(tokenize(code, "python"));
  const sequence: string[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (token === ":") depth += 1;
    sequence.push(`${depth}:${token}`);
  }
  return { supported: sequence.length > 0, method: "structural", sequence, nodeCount: sequence.length };
}

export function structuralSignature(code: string, language: CodeLanguage): StructuralSignature {
  if (!code.trim()) return { supported: false, method: "none", sequence: [], nodeCount: 0 };
  if (language === "javascript") return jsSignature(code);
  if (language === "python") return pythonStructuralSignature(code);
  return braceStructuralSignature(code, language);
}

export function signatureSimilarity(a: StructuralSignature, b: StructuralSignature): number {
  if (!a.supported || !b.supported) return 0;
  const gramsA = kGrams(a.sequence, 6);
  const gramsB = kGrams(b.sequence, 6);
  return jaccard(gramsA, gramsB);
}

export function checkJavaScriptSyntax(code: string): { ok: boolean; message?: string } {
  try {
    parse(code, {
      ecmaVersion: "latest",
      sourceType: "module",
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Erreur de syntaxe" };
  }
}

export function checkBalancedDelimiters(code: string): { ok: boolean; message?: string } {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let inString: string | null = null;
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (inString) {
      if (c === "\\") { i += 1; continue; }
      if (c === inString) inString = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { inString = c; continue; }
    if (c === "(" || c === "[" || c === "{") stack.push(c);
    else if (c === ")" || c === "]" || c === "}") {
      if (stack.pop() !== pairs[c]) return { ok: false, message: `Délimiteur ${c} non apparié` };
    }
  }
  if (stack.length > 0) return { ok: false, message: "Délimiteur ouvrant non fermé" };
  return { ok: true };
}
