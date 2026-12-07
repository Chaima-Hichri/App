"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { UserRole } from "@/types/integrity";

export function AuthGuard({
  role,
  children,
}: {
  role?: UserRole;
  children: React.ReactNode;
}) {
  const { user, profile, loading, configured, refreshProfile, signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading || !configured) return;
    if (!user) {
      router.replace("/");
      return;
    }
    if (profile && role && profile.role !== role) {
      router.replace(profile.role === "teacher" ? "/teacher" : "/student");
    }
  }, [loading, configured, user, profile, role, router]);

  if (!configured) {
    return (
      <div className="card mx-auto max-w-xl p-8 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-esprit-red" />
        <h1 className="mt-3 text-lg font-semibold">Supabase non configuré</h1>
        <p className="mt-2 text-sm text-[#6b7280]">
          Renseignez <code className="rounded bg-[#f1f2f4] px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_URL</code> et{" "}
          <code className="rounded bg-[#f1f2f4] px-1.5 py-0.5">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> dans{" "}
          <code className="rounded bg-[#f1f2f4] px-1.5 py-0.5">.env.local</code>, puis redémarrez l'application.
        </p>
      </div>
    );
  }

  if (loading || !user) {
    return (
      <div className="card p-10 text-center text-sm text-[#6b7280]">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
        Vérification de la session…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="card mx-auto max-w-xl p-8 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-amber-500" />
        <h1 className="mt-3 text-lg font-semibold">Profil introuvable</h1>
        <p className="mt-2 text-sm text-[#6b7280]">
          Votre compte existe, mais aucun profil n'est associé. Vérifiez que la migration Supabase a
          bien été exécutée, puis réessayez.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => void refreshProfile()}>
            Réessayer
          </button>
          <button type="button" className="btn btn-danger" onClick={() => void signOut()}>
            Se déconnecter
          </button>
        </div>
      </div>
    );
  }

  if (role && profile.role !== role) {
    return null;
  }

  return <>{children}</>;
}
