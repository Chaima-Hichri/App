"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2, LockKeyhole, Mail } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { fetchCurrentProfile } from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const { user, profile, loading, configured, signOut } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    if (profile) {
      router.replace(profile.role === "teacher" ? "/teacher" : "/student");
    }
  }, [loading, user, profile, router]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase n'est pas configuré. Renseignez les variables d'environnement.");
      return;
    }
    setSubmitting(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setSubmitting(false);
      setError(
        signInError.message.toLowerCase().includes("invalid login")
          ? "Email ou mot de passe incorrect."
          : signInError.message,
      );
      return;
    }
    const current = await fetchCurrentProfile();
    setSubmitting(false);
    if (!current) {
      await signOut();
      setError("Profil introuvable. Vérifiez que la migration Supabase a été exécutée.");
      return;
    }
    router.replace(current.role === "teacher" ? "/teacher" : "/student");
  };

  const resetPassword = async () => {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError("Saisissez votre email pour recevoir le lien de réinitialisation.");
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase n'est pas configuré.");
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/`,
    });
    if (resetError) {
      setError(resetError.message);
      return;
    }
    setNotice("Un email de réinitialisation vient d'être envoyé.");
  };

  return (
    <div className="flex min-h-[calc(100vh-2rem)] items-center justify-center py-6">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#e4e4e7] bg-white p-6 shadow-[0_24px_80px_rgba(24,24,27,0.10)] sm:p-10">
        <div className="mb-8 flex items-center">
          <Image src="/esprit-logo.png" alt="ESPRIT" width={225} height={120} className="h-14 w-auto" priority />
        </div>

        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-esprit-red">
          Espace sécurisé
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Connexion</h1>
        <p className="mt-2 text-sm text-[#6b7280]">
          Utilisez votre compte ESPRIT pour accéder à votre espace.
        </p>

        {!configured && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="flex items-center gap-2 font-semibold">
              <AlertCircle className="h-4 w-4" />
              Supabase non configuré
            </p>
            <p className="mt-1 text-xs leading-relaxed">
              Ajoutez <code className="rounded bg-white px-1">NEXT_PUBLIC_SUPABASE_URL</code> et{" "}
              <code className="rounded bg-white px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> dans{" "}
              <code className="rounded bg-white px-1">.env.local</code>, puis redémarrez.
            </p>
          </div>
        )}

        {user && !profile && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p className="font-semibold">Profil introuvable</p>
            <p className="mt-1 text-xs">
              Le compte est authentifié mais aucun profil n&apos;existe. Exécutez la migration Supabase
              ou contactez l&apos;administrateur.
            </p>
            <button type="button" className="btn btn-danger mt-3" onClick={() => void signOut()}>
              Se déconnecter
            </button>
          </div>
        )}

        <form className="mt-6 space-y-4" onSubmit={signIn}>
          <div>
            <label className="label" htmlFor="email">
              Adresse email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                className="input pl-10"
                placeholder="prenom.nom@esprit.tn"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="password">
              Mot de passe
            </label>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9ca3af]" />
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                className="input pl-10"
                placeholder="••••••••"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </div>

          {error && (
            <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </p>
          )}
          {notice && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {notice}
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary w-full"
            disabled={submitting || loading || !configured}
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            {submitting ? "Connexion…" : "Se connecter"}
          </button>
        </form>

        <button
          type="button"
          className="mt-4 text-xs font-medium text-esprit-red hover:underline"
          onClick={() => void resetPassword()}
        >
          Mot de passe oublié ?
        </button>
      </div>
    </div>
  );
}
