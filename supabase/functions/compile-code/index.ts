// Supabase Edge Function: compile-code
// Compilers are not bundled in Supabase Edge Functions. When SANDBOX_URL is
// configured, the request is proxied to the institution's isolated sandbox.
// Otherwise a safe local syntax validation is returned (never executes code).
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPPORTED = new Set(["java", "c", "cpp", "python", "javascript"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function checkDelimiters(code: string): { ok: boolean; message?: string } {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let inString: string | null = null;
  for (let i = 0; i < code.length; i += 1) {
    const char = code[i];
    if (inString) {
      if (char === "\\") { i += 1; continue; }
      if (char === inString) inString = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") { inString = char; continue; }
    if (char === "(" || char === "[" || char === "{") stack.push(char);
    else if (char === ")" || char === "]" || char === "}") {
      if (stack.pop() !== pairs[char]) return { ok: false, message: `Délimiteur ${char} non apparié.` };
    }
  }
  if (stack.length > 0) return { ok: false, message: "Délimiteur ouvrant non fermé." };
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const language = String(body?.language ?? "");
    const code = String(body?.code ?? "");

    if (!SUPPORTED.has(language)) {
      return json({ ok: false, output: `Langage non pris en charge : ${language}`, mode: "validation-only" });
    }
    if (!code.trim()) {
      return json({ ok: false, output: "Le code est vide.", mode: "validation-only" });
    }

    const sandboxUrl = Deno.env.get("SANDBOX_URL");
    if (sandboxUrl) {
      const response = await fetch(`${sandboxUrl.replace(/\/$/, "")}/compile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(Deno.env.get("SANDBOX_TOKEN")
            ? { Authorization: `Bearer ${Deno.env.get("SANDBOX_TOKEN")}` }
            : {}),
        },
        body: JSON.stringify({ language, code }),
      });
      if (!response.ok) {
        return json({ ok: false, output: `Service de compilation indisponible (${response.status}).`, mode: "remote" });
      }
      const result = await response.json();
      return json({ ok: Boolean(result.ok), output: String(result.output ?? ""), mode: "remote" });
    }

    const validation = checkDelimiters(code);
    return json({
      ok: validation.ok,
      output: validation.ok
        ? `Vérification syntaxique terminée pour ${language}. L'exécution réelle nécessite le bac à sable configuré par l'établissement.`
        : `Erreur de validation : ${validation.message}`,
      mode: "validation-only",
    });
  } catch (error) {
    return json({ ok: false, output: error instanceof Error ? error.message : String(error), mode: "validation-only" });
  }
});
