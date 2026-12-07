import type { CodeLanguage } from "@/types/integrity";
import { signatureSimilarity, structuralSignature, type StructuralSignature } from "./ast";
import { jaccard, kGrams, sharedFragments, structuralTokens, tokenize } from "./tokenize";

export interface ComparisonResult {
  tokenSimilarity: number;
  normalizedSimilarity: number;
  structuralSimilarity: number;
  overallSimilarity: number;
  method: "token+ast" | "token+structural" | "token";
  confidence: number;
  sharedFragments: string[];
  tokenCountA: number;
  tokenCountB: number;
  notes: string;
}

const K_GRAM = 5;

export function compareCode(a: string, b: string, language: CodeLanguage): ComparisonResult {
  const tokensA = tokenize(a, language);
  const tokensB = tokenize(b, language);
  const rawA = tokensA.map((token) => `${token.kind}:${token.value}`);
  const rawB = tokensB.map((token) => `${token.kind}:${token.value}`);
  const seqA = structuralTokens(tokensA);
  const seqB = structuralTokens(tokensB);

  // Lexical similarity keeps identifiers: catches copied code, including renamed copies.
  const tokenSimilarity = jaccard(kGrams(rawA, K_GRAM), kGrams(rawB, K_GRAM));
  // Normalized similarity ignores identifiers: captures shared logic.
  const normalizedSimilarity = jaccard(kGrams(seqA, K_GRAM), kGrams(seqB, K_GRAM));

  const sigA: StructuralSignature = structuralSignature(a, language);
  const sigB: StructuralSignature = structuralSignature(b, language);
  const structuralSimilarity = signatureSimilarity(sigA, sigB);

  const hasStructure = sigA.supported && sigB.supported;
  const overallSimilarity = hasStructure
    ? tokenSimilarity * 0.5 + normalizedSimilarity * 0.3 + structuralSimilarity * 0.2
    : tokenSimilarity * 0.6 + normalizedSimilarity * 0.4;

  const minTokens = Math.min(seqA.length, seqB.length);
  const confidence = Math.max(0.15, Math.min(0.98, minTokens / 120));

  return {
    tokenSimilarity: Number(tokenSimilarity.toFixed(4)),
    normalizedSimilarity: Number(normalizedSimilarity.toFixed(4)),
    structuralSimilarity: Number(structuralSimilarity.toFixed(4)),
    overallSimilarity: Number(overallSimilarity.toFixed(4)),
    method: hasStructure
      ? sigA.method === "ast" && sigB.method === "ast"
        ? "token+ast"
        : "token+structural"
      : "token",
    confidence: Number(confidence.toFixed(3)),
    sharedFragments: sharedFragments(tokensA, tokensB, K_GRAM),
    tokenCountA: seqA.length,
    tokenCountB: seqB.length,
    notes:
      "La similarité est indicative. Deux codes peuvent se ressembler pour des raisons légitimes (consignes communes, code de départ, même algorithme imposé).",
  };
}

export interface BatchCandidate {
  id: string;
  studentName: string;
  code: string;
  language: CodeLanguage;
}

export interface BatchComparison {
  comparedId: string;
  comparedStudentName: string;
  result: ComparisonResult;
}

export function compareAgainstCohort(target: BatchCandidate, cohort: BatchCandidate[]): BatchComparison[] {
  return cohort
    .filter((candidate) => candidate.id !== target.id && candidate.language === target.language)
    .map((candidate) => ({
      comparedId: candidate.id,
      comparedStudentName: candidate.studentName,
      result: compareCode(target.code, candidate.code, target.language),
    }))
    .sort((a, b) => b.result.overallSimilarity - a.result.overallSimilarity);
}
