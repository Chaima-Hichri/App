import { NextResponse } from "next/server";
import { runSingleFileCode } from "@/lib/server/codeRunner";
import type { CodeLanguage } from "@/types/integrity";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const language = String(body?.language ?? "") as CodeLanguage;
  const code = String(body?.code ?? "");
  const stdin = String(body?.stdin ?? "");

  const { status, payload } = await runSingleFileCode(language, code, stdin);
  return NextResponse.json(payload, { status });
}
