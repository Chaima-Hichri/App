"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Camera,
  Eye,
  EyeOff,
  Filter,
  LayoutDashboard,
  Loader2,
  Search,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { fetchDashboardRows, publishAssignmentGrades } from "@/lib/data";
import { AuthGuard } from "@/components/AuthGuard";
import {
  GradeVerificationBadge,
  RiskBadge,
  ReviewBadge,
  SectionHeading,
  StatCard,
} from "@/components/ui";
import { RISK_META } from "@/lib/analysis/risk";
import { formatDuration, formatDateTime, assignmentTypeLabel } from "@/lib/format";
import type { RiskLevel, StudentMonitoringRow } from "@/types/integrity";

function TeacherDashboardContent() {
  const [rows, setRows] = useState<StudentMonitoringRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [classFilter, setClassFilter] = useState("all");
  const [assignmentFilter, setAssignmentFilter] = useState("all");
  const [studentFilter, setStudentFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState<RiskLevel | "all">("all");
  const [search, setSearch] = useState("");
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await fetchDashboardRows();
      if (!cancelled) {
        setRows(loaded);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const classes = useMemo(
    () => [...new Set(rows.map((row) => row.className))].sort(),
    [rows],
  );
  const assignments = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) map.set(row.assignmentId, row.assignmentTitle);
    return [...map.entries()];
  }, [rows]);
  const students = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) map.set(row.studentId, row.studentName);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (classFilter !== "all" && row.className !== classFilter) return false;
      if (assignmentFilter !== "all" && row.assignmentId !== assignmentFilter) return false;
      if (studentFilter !== "all" && row.studentId !== studentFilter) return false;
      if (riskFilter !== "all" && row.riskLevel !== riskFilter) return false;
      if (search && !row.studentName.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [rows, classFilter, assignmentFilter, studentFilter, riskFilter, search]);

  const stats = useMemo(() => {
    const high = rows.filter((row) => row.riskLevel === "high").length;
    const medium = rows.filter((row) => row.riskLevel === "medium").length;
    const low = rows.filter((row) => row.riskLevel === "low").length;
    const tabs = rows.reduce((sum, row) => sum + row.tabSwitches, 0);
    const cameraAlerts = rows.reduce((sum, row) => sum + row.cameraAlerts, 0);
    const maxSimilarity = rows.reduce((max, row) => Math.max(max, row.similarityScore), 0);
    const maxAi = rows.reduce((max, row) => Math.max(max, row.aiSuspicionScore), 0);
    return { high, medium, low, tabs, cameraAlerts, maxSimilarity, maxAi };
  }, [rows]);

  const resetFilters = () => {
    setClassFilter("all");
    setAssignmentFilter("all");
    setStudentFilter("all");
    setRiskFilter("all");
    setSearch("");
  };

  const assignmentPublication = useMemo(() => {
    const map = new Map<string, { title: string; published: boolean }>();
    for (const row of rows) {
      if (!map.has(row.assignmentId)) {
        map.set(row.assignmentId, {
          title: row.assignmentTitle,
          published: row.gradesPublished,
        });
      }
    }
    return map;
  }, [rows]);

  const togglePublish = async (assignmentId: string, nextPublished: boolean) => {
    setPublishingId(assignmentId);
    setPublishError(null);
    try {
      await publishAssignmentGrades(assignmentId, nextPublished);
      setRows((previous) =>
        previous.map((row) =>
          row.assignmentId === assignmentId ? { ...row, gradesPublished: nextPublished } : row,
        ),
      );
    } catch (error) {
      setPublishError(
        error instanceof Error ? error.message : "Publication des notes impossible.",
      );
    } finally {
      setPublishingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <header className="card overflow-hidden">
        <div className="border-b border-[#e4e4e7] bg-gradient-to-r from-esprit-red/15 via-transparent to-esprit-ink/10 px-6 py-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-esprit-ink">
                <ShieldCheck className="h-4 w-4" />
                Espace enseignant
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                Surveillance et intégrité académique
              </h1>
              <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">
                Vue d'ensemble des sessions surveillées. Chaque indicateur est accompagné de son
                contexte et d'un niveau de confiance. Aucune sanction n'est appliquée
                automatiquement.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Faible {stats.low}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Moyen {stats.medium}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700">
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                Élevé {stats.high}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 py-4 sm:px-6 sm:py-5 lg:grid-cols-4">
          <StatCard label="Sessions suivies" value={rows.length} hint={`${filtered.length} après filtrage`} />
          <StatCard label="Changements d'onglet" value={stats.tabs} tone="warning" hint="Toutes sessions confondues" />
          <StatCard label="Alertes caméra" value={stats.cameraAlerts} tone="danger" hint="Visage, regard, visages multiples" />
          <StatCard
            label="Similarité max."
            value={`${Math.round(stats.maxSimilarity * 100)} %`}
            hint={`Indice IA max. ${Math.round(stats.maxAi)}/100`}
          />
        </div>
      </header>

      <section className="card p-5">
        <SectionHeading
          title="Filtres"
          description="Affinez par classe, évaluation, étudiant ou niveau de risque. Les notes restent masquées aux étudiants jusqu'à publication."
          right={
            assignmentFilter !== "all" ? (
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const info = assignmentPublication.get(assignmentFilter);
                  const published = Boolean(info?.published);
                  const busy = publishingId === assignmentFilter;
                  return (
                    <button
                      type="button"
                      className={`btn ${published ? "btn-secondary" : "btn-primary"}`}
                      onClick={() => void togglePublish(assignmentFilter, !published)}
                      disabled={busy}
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : published ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                      {published ? "Masquer les notes" : "Publier les notes"}
                    </button>
                  );
                })()}
                <Link href={`/teacher/settings/${assignmentFilter}`} className="btn btn-secondary">
                  <Settings2 className="h-4 w-4" />
                  Configurer les seuils
                </Link>
              </div>
            ) : undefined
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <div>
            <label className="label">Classe</label>
            <select className="input" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
              <option value="all">Toutes les classes</option>
              {classes.map((className) => (
                <option key={className} value={className}>
                  {className}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Examen / TD</label>
            <select
              className="input"
              value={assignmentFilter}
              onChange={(event) => setAssignmentFilter(event.target.value)}
            >
              <option value="all">Toutes les évaluations</option>
              {assignments.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Étudiant</label>
            <select
              className="input"
              value={studentFilter}
              onChange={(event) => setStudentFilter(event.target.value)}
            >
              <option value="all">Tous les étudiants</option>
              {students.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Niveau de risque</label>
            <select
              className="input"
              value={riskFilter}
              onChange={(event) => setRiskFilter(event.target.value as RiskLevel | "all")}
            >
              <option value="all">Tous les niveaux</option>
              <option value="low">Faible</option>
              <option value="medium">Moyen</option>
              <option value="high">Élevé</option>
            </select>
          </div>
          <div>
            <label className="label">Recherche</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
              <input
                className="input pl-9"
                placeholder="Nom de l'étudiant"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-[#6b7280]">
            <Filter className="mr-1 inline h-3.5 w-3.5" />
            {filtered.length} session(s) affichée(s) sur {rows.length}
          </p>
          <button type="button" className="text-xs text-esprit-red hover:underline" onClick={resetFilters}>
            Réinitialiser les filtres
          </button>
        </div>

        {assignmentPublication.size > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#f1f2f4] pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">
              Publication des notes :
            </span>
            {[...assignmentPublication.entries()].map(([id, info]) => (
              <button
                key={id}
                type="button"
                onClick={() => void togglePublish(id, !info.published)}
                disabled={publishingId === id}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  info.published
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : "border-[#e4e4e7] bg-[#fafafa] text-[#3f3f46] hover:border-esprit-red/50 hover:text-esprit-red"
                }`}
                title={info.published ? "Cliquer pour masquer aux étudiants" : "Cliquer pour publier aux étudiants"}
              >
                {publishingId === id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : info.published ? (
                  <Eye className="h-3 w-3" />
                ) : (
                  <EyeOff className="h-3 w-3" />
                )}
                {info.title} : {info.published ? "Publiées" : "Masquées"}
              </button>
            ))}
          </div>
        )}

        {publishError && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {publishError}
          </p>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e4e7] px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <LayoutDashboard className="h-4 w-4 text-esprit-red" />
            Sessions par étudiant
          </h2>
          <p className="text-[11px] text-[#6b7280]">
            Ouvrez une session pour consulter le détail chronologique.
          </p>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-[#6b7280]">Chargement des sessions…</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#6b7280]">
            Aucune session ne correspond aux filtres sélectionnés.
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#f1f2f4] lg:hidden">
              {filtered.map((row) => (
                <div key={row.sessionId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-esprit-red/15 text-xs font-bold text-esprit-red">
                        {row.studentName
                          .split(" ")
                          .map((part) => part[0])
                          .slice(0, 2)
                          .join("")}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#18181b]">
                          {row.studentName}
                        </p>
                        <p className="truncate text-[11px] text-[#6b7280]">
                          {row.className} · {row.assignmentTitle}
                        </p>
                        <p className="text-[10px] text-[#9ca3af]">
                          {assignmentTypeLabel(row.assignmentType)} · {formatDateTime(row.startedAt)}
                        </p>
                      </div>
                    </div>
                    <RiskBadge level={row.riskLevel} score={row.riskScore} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#e4e4e7] bg-[#fafafa] p-2.5 text-center text-[11px]">
                    <div>
                      <p className="text-[#6b7280]">Onglets</p>
                      <p className="font-mono font-bold text-[#18181b]">{row.tabSwitches}</p>
                    </div>
                    <div>
                      <p className="text-[#6b7280]">Caméra</p>
                      <p className="font-mono font-bold text-[#18181b]">{row.cameraAlerts}</p>
                    </div>
                    <div>
                      <p className="text-[#6b7280]">Note / 20</p>
                      <p
                        className={`font-mono font-bold ${
                          row.sessionStatus === "terminated" ? "text-red-700" : "text-[#18181b]"
                        }`}
                      >
                        {row.gradeScore !== null
                          ? `${row.gradeScore} / 20`
                          : row.sessionStatus === "terminated"
                            ? "0 / 20"
                            : "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ReviewBadge status={row.reviewStatus} />
                      {row.gradeScore !== null && (
                        <GradeVerificationBadge status={row.teacherGradeStatus} />
                      )}
                    </div>
                    <Link
                      href={`/teacher/sessions/${row.sessionId}`}
                      className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[#e4e4e7] px-3 py-2 text-xs font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red sm:w-auto"
                    >
                      Détail
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#e4e4e7] text-[11px] uppercase tracking-wider text-[#6b7280]">
                  <th className="px-5 py-3 font-semibold">Étudiant</th>
                  <th className="px-4 py-3 font-semibold">Évaluation</th>
                  <th className="px-4 py-3 font-semibold">Onglets</th>
                  <th className="px-4 py-3 font-semibold">Hors page</th>
                  <th className="px-4 py-3 font-semibold">Caméra</th>
                  <th className="px-4 py-3 font-semibold">Visages</th>
                  <th className="px-4 py-3 font-semibold">Similarité</th>
                  <th className="px-4 py-3 font-semibold">IA</th>
                  <th className="px-4 py-3 font-semibold">Note / 20</th>
                  <th className="px-4 py-3 font-semibold">Risque</th>
                  <th className="px-4 py-3 font-semibold">Revue</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row.sessionId}
                    className="border-b border-[#f1f2f4] transition hover:bg-[#fafafa]"
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-esprit-red/15 text-xs font-bold text-esprit-red">
                          {row.studentName
                            .split(" ")
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join("")}
                        </span>
                        <div>
                          <p className="font-semibold text-[#18181b]">{row.studentName}</p>
                          <p className="text-[11px] text-[#6b7280]">{row.className}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="max-w-[220px] truncate text-xs font-medium text-[#3f3f46]">
                        {row.assignmentTitle}
                      </p>
                      <p className="text-[11px] text-[#6b7280]">
                        {assignmentTypeLabel(row.assignmentType)} ·{" "}
                        {formatDateTime(row.startedAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm">{row.tabSwitches}</td>
                    <td className="px-4 py-3 font-mono text-sm">{formatDuration(row.awaySeconds)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-sm ${
                          row.cameraAlerts > 0 ? "text-amber-700" : "text-[#6b7280]"
                        }`}
                      >
                        <Camera className="h-3.5 w-3.5" />
                        {row.cameraAlerts}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm">{row.multipleFaceEvents}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#f1f2f4]">
                          <div
                            className={`h-full rounded-full ${
                              row.similarityScore >= 0.8
                                ? "bg-red-500"
                                : row.similarityScore >= 0.5
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.round(row.similarityScore * 100)}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs">{Math.round(row.similarityScore * 100)}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-mono text-xs ${
                          row.aiSuspicionScore >= 70
                            ? "text-red-700"
                            : row.aiSuspicionScore >= 40
                              ? "text-amber-700"
                              : "text-[#6b7280]"
                        }`}
                      >
                        {Math.round(row.aiSuspicionScore)}/100
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {row.sessionStatus === "terminated" ? (
                        <div className="space-y-1">
                          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-mono text-xs font-bold text-red-700">
                            {row.gradeScore ?? 0} / 20 · Triche
                          </span>
                          <div>
                            <GradeVerificationBadge status={row.teacherGradeStatus} />
                          </div>
                        </div>
                      ) : row.gradeScore !== null ? (
                        <div className="space-y-1">
                          <span className="font-mono text-xs font-bold text-[#18181b]">
                            {row.gradeScore} / 20
                          </span>
                          <div>
                            <GradeVerificationBadge status={row.teacherGradeStatus} />
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-[#9ca3af]">— / 20</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <RiskBadge level={row.riskLevel} score={row.riskScore} />
                    </td>
                    <td className="px-4 py-3">
                      <ReviewBadge status={row.reviewStatus} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/teacher/sessions/${row.sessionId}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                      >
                        Détail
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {(["low", "medium", "high"] as RiskLevel[]).map((level) => (
          <div key={level} className="card p-5">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${RISK_META[level].dot}`} />
              <h3 className="text-sm font-semibold">{RISK_META[level].label}</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#6b7280]">{RISK_META[level].description}</p>
          </div>
        ))}
      </section>

      <div className="flex items-start gap-2 rounded-xl border border-[#e4e4e7] bg-white/70 p-4 text-xs text-[#6b7280]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        <p>
          Rappel : un changement d'onglet, un regard hors écran ou un score de similarité n'est pas
          une preuve de triche. Chaque alerte doit être examinée avec son motif, son horodatage et
          son niveau de confiance, en tenant compte des conditions matérielles et des situations
          particulières (handicap, lunettes, éclairage, erreurs de détection).
        </p>
      </div>
    </div>
  );
}

export default function TeacherDashboardPage() {
  return (
    <AuthGuard role="teacher">
      <TeacherDashboardContent />
    </AuthGuard>
  );
}
