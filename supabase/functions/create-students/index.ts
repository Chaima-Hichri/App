// Supabase Edge Function: create-students
// Crée les comptes étudiants à partir d'un fichier CSV d'emails et les
// rattache à une classe. Réservé à l'enseignant propriétaire de la classe.
// Utilise la clé service role pour l'API admin d'authentification.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function generatePassword(length = 12): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$";
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join("");
}

function normalizeEmails(input: unknown): string[] {
  const raw = Array.isArray(input) ? input.map(String) : String(input ?? "").split(/[\s,;]+/);
  const seen = new Set<string>();
  for (const value of raw) {
    const email = value.trim().toLowerCase();
    if (email && EMAIL_REGEX.test(email)) seen.add(email);
  }
  return [...seen];
}

function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || email;
}

async function findUserByEmail(
  admin: ReturnType<typeof createClient>,
  email: string,
): Promise<{ id: string; email?: string } | null> {
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users ?? [];
    const found = users.find((user) => user.email?.toLowerCase() === email);
    if (found) return { id: found.id, email: found.email ?? undefined };
    if (users.length < 200) return null;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !serviceKey || !anonKey) {
      return json({ error: "Missing Supabase environment variables" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const admin = createClient(supabaseUrl, serviceKey);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const caller = userData.user;
    if (!caller) return json({ error: "Unauthorized" }, 401);

    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", caller.id)
      .maybeSingle();
    if (callerProfile?.role !== "teacher") return json({ error: "Forbidden" }, 403);

    const body = await req.json().catch(() => ({}));
    const classId = String(body?.class_id ?? "");
    const emails = normalizeEmails(body?.emails);

    if (!classId) return json({ error: "class_id is required" }, 400);
    if (emails.length === 0) return json({ error: "Aucun email valide fourni." }, 400);
    if (emails.length > 200) return json({ error: "Maximum 200 emails par import." }, 400);

    const { data: classRoom } = await admin
      .from("classes")
      .select("id, teacher_id, name")
      .eq("id", classId)
      .maybeSingle();
    if (!classRoom) return json({ error: "Classe introuvable." }, 404);
    if (classRoom.teacher_id !== caller.id) return json({ error: "Forbidden" }, 403);

    const results: Array<{
      email: string;
      status: "created" | "attached" | "skipped";
      password?: string;
      reason?: string;
    }> = [];
    let created = 0;
    let attached = 0;

    for (const email of emails) {
      try {
        const existing = await findUserByEmail(admin, email);
        if (existing) {
          const { error: updateError } = await admin
            .from("profiles")
            .update({ class_id: classId })
            .eq("id", existing.id);
          if (updateError) throw updateError;
          attached += 1;
          results.push({ email, status: "attached" });
          continue;
        }

        const fullName = nameFromEmail(email);
        const password = generatePassword();
        const { data: createdUser, error: createError } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { role: "student", full_name: fullName },
        });
        if (createError || !createdUser.user) {
          results.push({ email, status: "skipped", reason: createError?.message ?? "Création impossible." });
          continue;
        }

        const { error: profileError } = await admin.from("profiles").upsert(
          { id: createdUser.user.id, role: "student", full_name: fullName, class_id: classId },
          { onConflict: "id" },
        );
        if (profileError) throw profileError;

        created += 1;
        results.push({ email, status: "created", password });
      } catch (error) {
        results.push({
          email,
          status: "skipped",
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return json({ created, attached, skipped: results.filter((r) => r.status === "skipped").length, results });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
