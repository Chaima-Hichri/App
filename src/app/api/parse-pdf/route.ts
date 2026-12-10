import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Fichier PDF manquant." }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "Le fichier PDF est vide." }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    // Use internal build to avoid pdf-parse v1 debug test-file side effect in bundled runtimes.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (
      b: Buffer,
      options?: unknown,
    ) => Promise<{ text: string; numpages: number }>;
    const result = await pdfParse(buffer);
    const text = String(result?.text ?? "").replace(/\r\n/g, "\n").trim();
    if (!text) {
      return NextResponse.json(
        { error: "Aucun texte extrait du PDF. Si c'est un scan/image, utilisez un PDF texte ou collez l'énoncé." },
        { status: 422 },
      );
    }
    return NextResponse.json({ text, pages: result?.numpages ?? 0, name: file.name });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lecture du PDF impossible.";
    const friendly = msg.includes("test/data") ? "PDF invalide ou illisible." : msg;
    return NextResponse.json({ error: friendly }, { status: 500 });
  }
}
