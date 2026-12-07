import { NextResponse } from "next/server";
import { runJavaProject } from "@/lib/server/codeRunner";
import type { JavaTestCase, ProjectFile } from "@/types/integrity";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const mode = body?.mode === "grade" ? "grade" : "run";
  const mainClass = String(body?.mainClass ?? "").trim();
  const stdin = String(body?.stdin ?? "");
  const rawFiles = Array.isArray(body?.files) ? (body.files as ProjectFile[]) : [];
  const testCases = Array.isArray(body?.testCases) ? (body.testCases as JavaTestCase[]) : [];

  const { status, payload } = await runJavaProject({
    mode,
    rawFiles,
    testCases,
    mainClass,
    stdin,
  });
  return NextResponse.json(payload, { status });
}
