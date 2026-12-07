"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Copy,
  FolderCode,
  Loader2,
  Send,
  Settings2,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { SectionHeading } from "@/components/ui";
import {
  assignAssignmentToClass,
  fetchClass,
  fetchClassStudents,
  fetchTeacherAssignments,
  importStudentsFromCsv,
  removeStudentFromClass,
  type ImportStudentsResult,
} from "@/lib/data";
import { assignmentTypeLabel } from "@/lib/format";
import type { Assignment, ClassRoom, Profile } from "@/types/integrity";

function extractEmails(text: string): string[] {
  const matches = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return [...new Set(matches.map((email) => email.toLowerCase()))];
}

function ClassDetailContent() {
  const params = useParams<{ classId: string }>();
  const classId = params.classId;

  const [classRoom, setClassRoom] = useState<ClassRoom | null>(null);
  const [students, setStudents] = useState<Profile[]>([]);
  const [allAssignments, setAllAssignments] = useState<Assignment[]>([]);
  const [selectedReserveId, setSelectedReserveId] = useState("");
  const [assigningTest, setAssigningTest] = useState(false);
  const [assignTestError, setAssignTestError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [importText, setImportText] = useState("");
  const [importFileName, setImportFileName] = useState("");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportStudentsResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [loadedClass, loadedStudents, loadedAssignments] = await Promise.all([
      fetchClass(classId),
      fetchClassStudents(classId),
      fetchTeacherAssignments(),
    ]);
    setClassRoom(loadedClass);
    setStudents(loadedStudents);
    setAllAssignments(loadedAssignments);
    setLoading(false);
  }, [classId]);

  const classAssignments = useMemo(
    () => allAssignments.filter((item) => item.class_id === classId),
    [allAssignments, classId],
  );
  const reserveAssignments = useMemo(
    () => allAssignments.filter((item) => !item.class_id),
    [allAssignments],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const parsedEmails = useMemo(() => extractEmails(importText), [importText]);

  const handleCsvFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setImportText((previous) => (previous.trim() ? `${previous}\n${content}` : content));
    setImportFileName(file.name);
    setImportError(null);
    setImportResult(null);
    event.target.value = "";
  };

  const runImport = async () => {
    setImportError(null);
    setImportResult(null);
    if (parsedEmails.length === 0) {
      setImportError("Aucun email valide détecté dans le fichier fourni.");
      return;
    }
    setImporting(true);
    try {
      const result = await importStudentsFromCsv({
        classId,
        emails: parsedEmails,
      });
      setImportResult(result);
      setImportText("");
      await load();
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Import impossible.");
    } finally {
      setImporting(false);
    }
  };

  const removeStudent = async (student: Profile) => {
    if (!window.confirm(`Retirer ${student.full_name || "cet étudiant"} de la classe ?`)) return;
    await removeStudentFromClass(student.id);
    setStudents((previous) => previous.filter((item) => item.id !== student.id));
  };

  const assignReserveTest = async () => {
    if (!selectedReserveId) return;
    setAssigningTest(true);
    setAssignTestError(null);
    try {
      const updated = await assignAssignmentToClass(selectedReserveId, classId);
      setAllAssignments((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSelectedReserveId("");
    } catch (error) {
      setAssignTestError(error instanceof Error ? error.message : "Affectation impossible.");
    } finally {
      setAssigningTest(false);
    }
  };

  const unassignTestFromClass = async (assignment: Assignment) => {
    if (
      !window.confirm(
        `Retirer « ${assignment.title} » de ${classRoom?.name ?? "cette classe"} et le remettre en réserve ?`,
      )
    ) {
      return;
    }
    setAssigningTest(true);
    setAssignTestError(null);
    try {
      const updated = await assignAssignmentToClass(assignment.id, null);
      setAllAssignments((previous) =>
        previous.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (error) {
      setAssignTestError(error instanceof Error ? error.message : "Mise en réserve impossible.");
    } finally {
      setAssigningTest(false);
    }
  };

  if (loading) {
    return (
      <div className="card p-10 text-center text-sm text-[#6b7280]">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
        Chargement de la classe…
      </div>
    );
  }

  if (!classRoom) {
    return (
      <div className="card p-10 text-center">
        <p className="text-sm text-[#6b7280]">Classe introuvable ou accès non autorisé.</p>
        <Link href="/teacher/classes" className="btn btn-secondary mt-4">
          Retour aux classes
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Link
        href="/teacher/classes"
        className="inline-flex items-center gap-2 text-sm text-[#6b7280] hover:text-[#18181b]"
      >
        <ArrowLeft className="h-4 w-4" />
        Retour aux classes
      </Link>

      <header className="card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">Classe</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">{classRoom.name}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-[#6b7280]">
            <Users className="h-4 w-4" />
            {students.length} étudiant(s)
          </p>
        </div>
        <Link href={`/teacher/assignments?classId=${classId}`} className="btn btn-secondary">
          <FolderCode className="h-4 w-4" />
          Projets &amp; Tests
        </Link>
      </header>

      <section className="card p-5">
        <SectionHeading
          title="Import des étudiants"
          description="Importez le fichier CSV des étudiants ou collez leur liste d'emails : les adresses sont extraites une par une, puis les comptes étudiants sont créés et rattachés à cette classe."
        />

        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_280px]">
          <div>
            <label className="label" htmlFor="import-csv">
              Fichier CSV des étudiants
            </label>
            <input
              id="import-csv"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={(event) => void handleCsvFile(event)}
              className="input cursor-pointer text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-esprit-red/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-esprit-red"
            />
            {importFileName && (
              <p className="mt-1 text-[11px] text-[#6b7280]">Fichier chargé : {importFileName}</p>
            )}
            <label className="label mt-3" htmlFor="import-emails">
              Emails des étudiants (liste collée)
            </label>
            <textarea
              id="import-emails"
              className="input min-h-[140px] font-mono text-xs"
              placeholder={"prenom.nom@esprit.tn\nautre.etudiant@esprit.tn, ..."}
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
            />
            <p className="mt-1 text-[11px] text-[#6b7280]">
              {parsedEmails.length} email(s) valide(s) détecté(s)
              {parsedEmails.length > 0 && ` : ${parsedEmails.slice(0, 3).join(", ")}${parsedEmails.length > 3 ? "…" : ""}`}
            </p>
            {parsedEmails.length > 0 && (
              <div className="mt-2 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                {parsedEmails.map((email) => (
                  <span
                    key={email}
                    className="rounded-full border border-[#e4e4e7] bg-[#f7f7f8] px-2 py-0.5 text-[11px] text-[#3f3f46]"
                  >
                    {email}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col justify-end gap-3">
            <p className="text-[11px] leading-relaxed text-[#6b7280]">
              Un mot de passe aléatoire est généré pour chaque compte créé et envoyé par email à
              l&apos;étudiant avec ses identifiants de connexion. Les mots de passe restent affichés
              ci-dessous une seule fois, en secours.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void runImport()}
              disabled={importing || parsedEmails.length === 0}
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Créer les comptes
            </button>
          </div>
        </div>

        {importError && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {importError}
          </p>
        )}
        {importResult && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            <p className="font-semibold">
              {importResult.created} compte(s) créé(s), {importResult.attached} rattaché(s),{" "}
              {importResult.skipped} ignoré(s).
            </p>
            {importResult.created > 0 && (
              <p className="mt-0.5 text-xs">
                {importResult.emailsSent}/{importResult.created} email(s) d&apos;identifiants
                envoyé(s).
              </p>
            )}
            {importResult.results.filter((item) => item.status === "created" && item.password).length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-semibold">
                  Mots de passe générés (à communiquer aux étudiants) :
                </p>
                <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto font-mono text-xs">
                  {importResult.results
                    .filter((item) => item.status === "created" && item.password)
                    .map((item) => (
                      <li
                        key={item.email}
                        className="flex flex-col gap-1.5 rounded bg-white/70 px-2 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2"
                      >
                        <span className="truncate">{item.email}</span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              item.emailSent
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-amber-100 text-amber-700"
                            }`}
                            title={item.emailError ?? undefined}
                          >
                            {item.emailSent ? "Email envoyé" : "Email non envoyé"}
                          </span>
                          <code className="rounded bg-white px-1.5 py-0.5">{item.password}</code>
                          <button
                            type="button"
                            className="rounded p-1 text-emerald-700 transition hover:bg-emerald-100"
                            title="Copier email + mot de passe"
                            onClick={() =>
                              void navigator.clipboard.writeText(`${item.email} / ${item.password}`)
                            }
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      </li>
                    ))}
                </ul>
                <p className="mt-1 text-[11px]">
                  Ces mots de passe ne seront plus affichés après avoir quitté cette page.
                </p>
              </div>
            )}
            {importResult.results.filter((item) => item.status === "skipped").length > 0 && (
              <ul className="mt-1 list-inside list-disc text-xs">
                {importResult.results
                  .filter((item) => item.status === "skipped")
                  .slice(0, 10)
                  .map((item) => (
                    <li key={item.email}>
                      {item.email} : {item.reason ?? "ignoré"}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4e4e7] px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <FolderCode className="h-4 w-4 text-esprit-red" />
            Tests &amp; Projets affectés à {classRoom.name}
          </h2>
          <span className="text-[11px] text-[#6b7280]">{classAssignments.length} au total</span>
        </div>

        {reserveAssignments.length > 0 && (
          <div className="flex flex-col gap-2 border-b border-[#f1f2f4] bg-[#fafafa] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs font-medium text-[#3f3f46]">
              Affecter un test en réserve ({reserveAssignments.length} disponible(s)) :
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Choisir un test en réserve"
                className="input w-full text-xs sm:w-64"
                value={selectedReserveId}
                onChange={(event) => setSelectedReserveId(event.target.value)}
              >
                <option value="">Choisir un test en réserve…</option>
                {reserveAssignments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} ({assignmentTypeLabel(item.type)} · {item.duration_minutes} min)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={assigningTest || !selectedReserveId}
                onClick={() => void assignReserveTest()}
                className="btn btn-primary py-2 text-xs"
              >
                {assigningTest ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Affecter à la classe
              </button>
            </div>
          </div>
        )}

        {assignTestError && (
          <p className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {assignTestError}
          </p>
        )}

        {classAssignments.length === 0 ? (
          <p className="p-6 text-center text-sm text-[#6b7280]">
            Aucun test affecté à cette classe pour le moment. Créez-en un ou affectez un test depuis
            la réserve.
          </p>
        ) : (
          <ul className="divide-y divide-[#f1f2f4]">
            {classAssignments.map((assignment) => (
              <li
                key={assignment.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{assignment.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#6b7280]">
                    <span className="rounded-full border border-[#e4e4e7] px-2 py-0.5">
                      {assignmentTypeLabel(assignment.type)}
                    </span>
                    <span className="rounded-full border border-[#e4e4e7] px-2 py-0.5 uppercase">
                      {assignment.language === "cpp" ? "C++" : assignment.language}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {assignment.duration_minutes} min
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/teacher/settings/${assignment.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Surveillance
                  </Link>
                  <Link
                    href={`/student/prep/${assignment.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#3f3f46] transition hover:border-esprit-red/60 hover:text-esprit-red"
                  >
                    Aperçu
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    disabled={assigningTest}
                    onClick={() => void unassignTestFromClass(assignment)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#6b7280] transition hover:border-amber-300 hover:text-amber-800"
                    title="Remettre en réserve"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Mettre en réserve
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[#e4e4e7] px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Users className="h-4 w-4 text-esprit-red" />
            Étudiants de la classe
          </h2>
          <span className="text-[11px] text-[#6b7280]">{students.length} au total</span>
        </div>
        {students.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#6b7280]">
            Aucun étudiant. Importez un fichier CSV ci-dessus.
          </p>
        ) : (
          <ul className="divide-y divide-[#f1f2f4]">
            {students.map((student) => (
              <li key={student.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-esprit-red/15 text-xs font-bold text-esprit-red">
                    {(student.full_name || "?")
                      .split(" ")
                      .map((part) => part[0])
                      .slice(0, 2)
                      .join("")}
                  </span>
                  <p className="text-sm font-medium">{student.full_name || "Étudiant"}</p>
                </div>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e4e4e7] px-2.5 py-1.5 text-[11px] font-semibold text-[#6b7280] transition hover:border-red-300 hover:text-red-700"
                  onClick={() => void removeStudent(student)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function TeacherClassDetailPage() {
  return (
    <AuthGuard role="teacher">
      <ClassDetailContent />
    </AuthGuard>
  );
}
