// Supabase Edge Function: create-students
// Crée les comptes étudiants à partir d'un fichier CSV d'emails et les
// rattache à une classe. Réservé à l'enseignant propriétaire de la classe.
// Utilise la clé service role pour l'API admin d'authentification.
// Envoie les identifiants par email via Mailtrap (template aux couleurs ESPRIT).
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

const DEFAULT_FROM_EMAIL = "chaima.hichri1@esprit.tn";
const DEFAULT_FROM_NAME = "ESPRIT Intégrité";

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildCredentialsHtml(input: {
  fullName: string;
  email: string;
  password: string;
  className: string;
  appUrl: string;
}): string {
  const raw: Record<string, unknown> = {
    fullName: input.fullName,
    email: input.email,
    password: input.password,
    className: input.className,
    appUrl: input.appUrl,
  };
  const invalid = Object.entries(raw)
    .filter(([, value]) => typeof value !== "string" || value === "")
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`);
  if (invalid.length > 0) {
    throw new Error(`Champs email invalides: ${invalid.join(", ")}`);
  }

  const fullName = escapeHtml(input.fullName);
  const email = escapeHtml(input.email);
  const password = escapeHtml(input.password);
  const className = escapeHtml(input.className);
  const loginUrl = escapeHtml(`${input.appUrl}/`);
  const logoUrl = escapeHtml(`${input.appUrl}/esprit-logo.png`);

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Vos identifiants ESPRIT</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="height:6px;background-color:#e30613;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td align="center" style="padding:28px 32px 20px;">
              <img src="${logoUrl}" alt="ESPRIT" width="150" style="display:block;border:0;max-width:150px;height:auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px;">
              <p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#e30613;font-weight:700;">Espace sécurisé</p>
              <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#18181b;">Votre compte étudiant est prêt</h1>
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#3f3f46;">Bonjour <strong>${fullName}</strong>,</p>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3f3f46;">
                Un compte vient d'être créé pour vous sur la plateforme <strong>ESPRIT Intégrité</strong>
                et rattaché à la classe <strong>${className}</strong>. Utilisez les identifiants ci-dessous pour vous connecter.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7f7f8;border:1px solid #e4e4e7;border-radius:12px;">
                <tr>
                  <td style="padding:8px 20px;">
                    <p style="margin:16px 0 4px;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:700;">Identifiant</p>
                    <p style="margin:0 0 4px;font-size:15px;color:#18181b;word-break:break-all;">${email}</p>
                    <div style="height:1px;background-color:#e4e4e7;margin:14px 0;"></div>
                    <p style="margin:0 0 4px;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:700;">Mot de passe</p>
                    <p style="margin:0 0 16px;font-family:'Courier New',Courier,monospace;font-size:16px;font-weight:700;color:#18181b;word-break:break-all;">${password}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 32px 8px;">
              <a href="${loginUrl}" style="display:inline-block;background-color:#e30613;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 30px;border-radius:10px;">Se connecter</a>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 24px;">
              <p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280;">
                Pour votre sécurité, modifiez votre mot de passe dès votre première connexion.
                Si vous n'êtes pas à l'origine de cette demande, contactez votre enseignant.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#f7f7f8;border-top:1px solid #e4e4e7;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280;text-align:center;">
                ESPRIT — École Supérieure Privée d'Ingénierie et de Technologies<br />
                Cet email a été envoyé automatiquement, merci de ne pas y répondre.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildCredentialsText(input: {
  fullName: string;
  email: string;
  password: string;
  className: string;
  appUrl: string;
}): string {
  return [
    `Bonjour ${input.fullName},`,
    "",
    `Un compte a été créé pour vous sur la plateforme ESPRIT Intégrité (classe ${input.className}).`,
    "",
    `Identifiant : ${input.email}`,
    `Mot de passe : ${input.password}`,
    "",
    `Connexion : ${input.appUrl}/`,
    "",
    "Pour votre sécurité, modifiez votre mot de passe dès votre première connexion.",
    "Cet email a été envoyé automatiquement, merci de ne pas y répondre.",
  ].join("\n");
}

async function sendCredentialsEmail(input: {
  apiKeyPublic: string | null;
  apiKeySecret: string | null;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  fullName: string;
  password: string;
  className: string;
  appUrl: string;
}): Promise<{ sent: boolean; error?: string }> {
  if (!input.apiKeyPublic || !input.apiKeySecret) {
    return { sent: false, error: "Mailjet non configuré (MAILJET_API_KEY / MAILJET_SECRET_KEY)." };
  }

  const credentials = {
    fullName: input.fullName,
    email: input.toEmail,
    password: input.password,
    className: input.className,
    appUrl: input.appUrl,
  };
  const html = buildCredentialsHtml(credentials);
  const text = buildCredentialsText(credentials);

  try {
    const response = await fetch("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${input.apiKeyPublic}:${input.apiKeySecret}`)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: input.fromEmail, Name: input.fromName },
            To: [{ Email: input.toEmail, Name: input.fullName }],
            ReplyTo: { Email: input.fromEmail, Name: input.fromName },
            Subject: "Vos identifiants ESPRIT Intégrité",
            HTMLPart: html,
            TextPart: text,
          },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return { sent: false, error: `Mailjet ${response.status}: ${detail.slice(0, 200)}` };
    }

    const payload = await response.json().catch(() => null);
    const status = payload?.Messages?.[0]?.Status;
    if (status && status !== "success") {
      return { sent: false, error: `Mailjet: ${status}` };
    }

    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function findUserByEmail(
  admin: ReturnType<typeof createClient>,
  email: string,
): Promise<{ id: string; email?: string; user_metadata?: Record<string, unknown> } | null> {
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const users = data?.users ?? [];
    const found = users.find((user) => user.email?.toLowerCase() === email);
    if (found) {
      return {
        id: found.id,
        email: found.email ?? undefined,
        user_metadata: (found.user_metadata ?? {}) as Record<string, unknown>,
      };
    }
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

    const mailjetPublicKey =
      Deno.env.get("MAILJET_API_KEY") ?? Deno.env.get("MJ_APIKEY_PUBLIC") ?? null;
    const mailjetSecretKey =
      Deno.env.get("MAILJET_SECRET_KEY") ?? Deno.env.get("MJ_APIKEY_SECRET") ?? null;
    const fromEmail = Deno.env.get("MAILJET_FROM_EMAIL") ?? DEFAULT_FROM_EMAIL;
    const fromName = Deno.env.get("MAILJET_FROM_NAME") ?? DEFAULT_FROM_NAME;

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
    const appUrl = String(Deno.env.get("APP_URL") ?? body?.app_url ?? "")
      .trim()
      .replace(/\/+$/, "");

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

    const loginBaseUrl = appUrl || "https://app-esprit-integrity.onrender.com";

    const results: Array<{
      email: string;
      status: "created" | "attached" | "skipped";
      password?: string;
      emailSent?: boolean;
      emailError?: string;
      reason?: string;
    }> = [];
    let created = 0;
    let attached = 0;
    let emailsSent = 0;

    for (const email of emails) {
      try {
        const existing = await findUserByEmail(admin, email);
        if (existing) {
          const existingMeta = existing.user_metadata ?? {};
          const { data: existingProfile } = await admin
            .from("profiles")
            .select("role, full_name")
            .eq("id", existing.id)
            .maybeSingle();
          const isTeacher =
            existingProfile?.role === "teacher" || existingMeta.role === "teacher";
          const alreadySent = existingMeta.credentials_sent === true;

          let password: string | undefined;
          let emailSent: boolean | undefined;
          let emailError: string | undefined;

          // Compte existant mais jamais onboardé (aucun identifiant envoyé) :
          // on régénère un mot de passe et on envoie les accès.
          if (!isTeacher && !alreadySent) {
            const newPassword = generatePassword();
            const fullName =
              String(existingMeta.full_name ?? existingProfile?.full_name ?? "") ||
              nameFromEmail(email);
            const { error: resetError } = await admin.auth.admin.updateUserById(existing.id, {
              password: newPassword,
              user_metadata: { ...existingMeta, role: "student", full_name: fullName },
            });
            if (resetError) {
              emailError = resetError.message;
            } else {
              password = newPassword;
              const outcome = await sendCredentialsEmail({
                apiKeyPublic: mailjetPublicKey,
                apiKeySecret: mailjetSecretKey,
                fromEmail,
                fromName,
                toEmail: email,
                fullName,
                password: newPassword,
                className: classRoom.name ?? "votre classe",
                appUrl: loginBaseUrl,
              });
              emailSent = outcome.sent;
              emailError = outcome.error;
              if (outcome.sent) {
                emailsSent += 1;
                await admin.auth.admin.updateUserById(existing.id, {
                  user_metadata: {
                    ...existingMeta,
                    role: "student",
                    full_name: fullName,
                    credentials_sent: true,
                  },
                });
              }
            }
          }

          const { error: updateError } = await admin
            .from("profiles")
            .update({ class_id: classId })
            .eq("id", existing.id);
          if (updateError) throw updateError;
          attached += 1;
          results.push({ email, status: "attached", password, emailSent, emailError });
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

        const emailOutcome = await sendCredentialsEmail({
          apiKeyPublic: mailjetPublicKey,
          apiKeySecret: mailjetSecretKey,
          fromEmail,
          fromName,
          toEmail: email,
          fullName,
          password,
          className: classRoom.name ?? "votre classe",
          appUrl: loginBaseUrl,
        });
        if (emailOutcome.sent) {
          emailsSent += 1;
          await admin.auth.admin.updateUserById(createdUser.user.id, {
            user_metadata: { role: "student", full_name: fullName, credentials_sent: true },
          });
        }

        created += 1;
        results.push({
          email,
          status: "created",
          password,
          emailSent: emailOutcome.sent,
          emailError: emailOutcome.error,
        });
      } catch (error) {
        results.push({
          email,
          status: "skipped",
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return json({
      created,
      attached,
      emailsSent,
      skipped: results.filter((r) => r.status === "skipped").length,
      results,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
