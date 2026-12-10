"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  FolderCode,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  School,
  ShieldCheck,
  WandSparkles,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isLogin = pathname === "/";

  if (isLogin) {
    return <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>;
  }

  const isTeacher = profile?.role === "teacher";
  const isStudent = profile?.role === "student";
  const displayName = profile?.full_name || user?.email || "";

  const logout = async () => {
    await signOut();
    router.replace("/");
  };

  if (isTeacher) {
    const teacherNav = [
      {
        href: "/teacher",
        label: "Surveillance",
        icon: LayoutDashboard,
        active:
          pathname === "/teacher" ||
          pathname.startsWith("/teacher/sessions") ||
          pathname.startsWith("/teacher/settings"),
      },
      {
        href: "/teacher/classes",
        label: "Classes",
        icon: School,
        active: pathname.startsWith("/teacher/classes"),
      },
      {
        href: "/teacher/assignments",
        label: "Projets & Tests",
        icon: FolderCode,
        active: pathname.startsWith("/teacher/assignments"),
      },
      {
        href: "/teacher/exam-builder",
        label: "Générateur IA",
        icon: WandSparkles,
        active: pathname.startsWith("/teacher/exam-builder"),
      },
      {
        href: "/teacher/grades",
        label: "Notes",
        icon: Award,
        active: pathname.startsWith("/teacher/grades"),
      },
    ];

    const sidebar = (
      <>
        <Link href="/teacher" className="flex items-center gap-3 px-5 pb-4 pt-5">
          <Image
            src="/esprit-logo.png"
            alt="ESPRIT"
            width={225}
            height={120}
            className="h-10 w-auto"
            priority
          />
        </Link>
        <p className="px-5 pb-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9ca3af]">
          Module 9 · Intégrité académique
        </p>
        <nav className="flex-1 space-y-1 px-3">
          {teacherNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                item.active
                  ? "bg-red-50 text-esprit-red"
                  : "text-[#52525b] hover:bg-[#f4f4f5] hover:text-[#18181b]"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-[#e4e4e7] p-3">
          <div className="flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-esprit-red/15 text-xs font-bold text-esprit-red">
              {displayName
                .split(" ")
                .map((part) => part[0])
                .slice(0, 2)
                .join("")
                .toUpperCase() || "?"}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{displayName || "Enseignant"}</p>
              <p className="truncate text-[11px] text-[#6b7280]">{user?.email}</p>
            </div>
            <button
              type="button"
              className="rounded-lg p-2 text-[#6b7280] transition hover:bg-[#f1f2f4] hover:text-[#18181b]"
              onClick={() => void logout()}
              title="Déconnexion"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </>
    );

    return (
      <div className="min-h-screen bg-[#fafafa]">
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div
              className="absolute inset-0 bg-black/40"
              onClick={() => setSidebarOpen(false)}
            />
            <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
              <button
                type="button"
                className="absolute right-3 top-3 rounded-lg p-2 text-[#6b7280] hover:bg-[#f1f2f4]"
                onClick={() => setSidebarOpen(false)}
                title="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
              {sidebar}
            </aside>
          </div>
        )}

        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-[#e4e4e7] bg-white lg:flex">
          {sidebar}
        </aside>

        <div className="lg:pl-64">
          <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#e4e4e7] bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
            <button
              type="button"
              className="rounded-lg p-2 text-[#52525b] transition hover:bg-[#f1f2f4]"
              onClick={() => setSidebarOpen(true)}
              title="Menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Image src="/esprit-logo.png" alt="ESPRIT" width={225} height={120} className="h-9 w-auto" />
            <button
              type="button"
              className="rounded-lg p-2 text-[#6b7280] transition hover:bg-[#f1f2f4] hover:text-[#18181b]"
              onClick={() => void logout()}
              title="Déconnexion"
              aria-label="Déconnexion"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </header>
          <main className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8 lg:px-8">{children}</main>
          <footer className="mx-auto max-w-7xl px-3 pb-8 text-xs text-[#6b7280] sm:px-6 lg:px-8">
            <span className="flex items-start gap-1.5">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-esprit-red" />
              <span>
                Outil d&apos;aide à la décision. Aucune sanction automatique. Les alertes sont indicatives et
                doivent être examinées par un enseignant.
              </span>
            </span>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-[#e4e4e7] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-3 sm:px-6">
          <Link href={isStudent ? "/student" : "/"} className="flex min-w-0 items-center gap-3">
            <Image
              src="/esprit-logo.png"
              alt="ESPRIT"
              width={225}
              height={120}
              className="h-9 w-auto sm:h-11"
              priority
            />
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-semibold tracking-tight">Intégrité académique</span>
              <span className="block text-[11px] text-[#6b7280]">Surveillance des évaluations</span>
            </span>
          </Link>

          <nav className="flex items-center gap-1 text-sm">
            {isStudent && (
              <div className="hidden items-center gap-1 sm:flex">
                <Link
                  href="/student"
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 transition ${
                    pathname === "/student" ||
                    pathname.startsWith("/student/prep") ||
                    pathname.startsWith("/student/exam")
                      ? "bg-red-50 text-esprit-red"
                      : "text-[#6b7280] hover:bg-[#f1f2f4] hover:text-[#18181b]"
                  }`}
                >
                  <GraduationCap className="h-4 w-4" />
                  <span>Évaluations</span>
                </Link>
                <Link
                  href="/student/grades"
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 transition ${
                    pathname.startsWith("/student/grades")
                      ? "bg-red-50 text-esprit-red"
                      : "text-[#6b7280] hover:bg-[#f1f2f4] hover:text-[#18181b]"
                  }`}
                >
                  <Award className="h-4 w-4" />
                  <span>Mes notes</span>
                </Link>
              </div>
            )}
            {user && (
              <div className="flex items-center gap-2 sm:ml-2 sm:border-l sm:border-[#e4e4e7] sm:pl-3">
                <span className="hidden max-w-[180px] truncate text-xs text-[#6b7280] md:inline">
                  {displayName}
                </span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#6b7280] transition hover:bg-[#f1f2f4] hover:text-[#18181b]"
                  onClick={() => void logout()}
                >
                  <LogOut className="h-4 w-4" />
                  <span>Déconnexion</span>
                </button>
              </div>
            )}
          </nav>
        </div>

        {isStudent && (
          <nav className="grid grid-cols-2 gap-1.5 border-t border-[#f1f2f4] px-3 py-2 text-xs sm:hidden">
            <Link
              href="/student"
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
                pathname === "/student" ||
                pathname.startsWith("/student/prep") ||
                pathname.startsWith("/student/exam")
                  ? "bg-red-50 text-esprit-red"
                  : "bg-[#fafafa] text-[#52525b]"
              }`}
            >
              <GraduationCap className="h-4 w-4" />
              Évaluations
            </Link>
            <Link
              href="/student/grades"
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 font-semibold transition ${
                pathname.startsWith("/student/grades")
                  ? "bg-red-50 text-esprit-red"
                  : "bg-[#fafafa] text-[#52525b]"
              }`}
            >
              <Award className="h-4 w-4" />
              Mes notes
            </Link>
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-6 sm:py-8">{children}</main>
      <footer className="mx-auto max-w-7xl px-3 pb-8 text-xs text-[#6b7280] sm:px-6">
        <span className="flex items-start gap-1.5">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-esprit-red" />
          <span>
            Outil d&apos;aide à la décision. Aucune sanction automatique. Les alertes sont indicatives et
            doivent être examinées par un enseignant.
          </span>
        </span>
      </footer>
    </div>
  );
}
