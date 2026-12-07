"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Loader2,
  Plus,
  School,
  Users,
} from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { SectionHeading } from "@/components/ui";
import {
  createClass,
  fetchClasses,
  fetchStudentAssignments,
  fetchStudents,
} from "@/lib/data";
import type { Assignment, ClassRoom, Profile } from "@/types/integrity";

function ClassesContent() {
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [students, setStudents] = useState<Profile[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");

  const load = async () => {
    const [loadedClasses, loadedStudents, loadedAssignments] = await Promise.all([
      fetchClasses(),
      fetchStudents(),
      fetchStudentAssignments(),
    ]);
    setClasses(loadedClasses);
    setStudents(loadedStudents);
    setAssignments(loadedAssignments);
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const studentsByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const student of students) {
      if (!student.class_id) continue;
      map.set(student.class_id, (map.get(student.class_id) ?? 0) + 1);
    }
    return map;
  }, [students]);

  const assignmentsByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const assignment of assignments) {
      if (!assignment.class_id) continue;
      map.set(assignment.class_id, (map.get(assignment.class_id) ?? 0) + 1);
    }
    return map;
  }, [assignments]);

  const unassigned = students.filter((student) => !student.class_id).length;

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Le nom de la classe est obligatoire.");
      return;
    }
    setCreating(true);
    try {
      await createClass({ name: name.trim() });
      setName("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création impossible.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">Espace enseignant</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">Gestion des classes</h1>
        <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">
          Créez vos classes et importez les étudiants depuis un fichier CSV. Les projets et tests
          sont gérés dans l&apos;onglet Projets &amp; Tests.
        </p>
      </header>

      <section className="card p-5">
        <SectionHeading
          title="Nouvelle classe"
          description="Créez une classe puis importez ses étudiants depuis un fichier CSV."
        />
        <form className="grid gap-3 md:grid-cols-[1fr_auto]" onSubmit={submit}>
          <div>
            <label className="label" htmlFor="class-name">
              Nom de la classe
            </label>
            <input
              id="class-name"
              className="input"
              placeholder="3A-SE-01"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn btn-primary w-full md:w-auto" disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Créer
            </button>
          </div>
        </form>
        {error && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
      </section>

      {loading ? (
        <div className="card p-10 text-center text-sm text-[#6b7280]">Chargement des classes…</div>
      ) : classes.length === 0 ? (
        <div className="card p-10 text-center text-sm text-[#6b7280]">
          Aucune classe pour le moment. Créez votre première classe ci-dessus.
        </div>
      ) : (
        <section>
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="text-lg font-semibold tracking-tight">Mes classes</h2>
            {unassigned > 0 && (
              <p className="text-xs text-[#6b7280]">{unassigned} étudiant(s) sans classe</p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {classes.map((classRoom) => (
              <Link
                key={classRoom.id}
                href={`/teacher/classes/${classRoom.id}`}
                className="card card-hover group flex flex-col p-5 transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-esprit-red/15 text-esprit-red">
                    <School className="h-5 w-5" />
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#9ca3af] transition group-hover:translate-x-0.5 group-hover:text-esprit-red" />
                </div>
                <h3 className="mt-3 text-base font-semibold">{classRoom.name}</h3>
                <div className="mt-4 flex gap-4 border-t border-[#f1f2f4] pt-3 text-xs text-[#6b7280]">
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5" />
                    {studentsByClass.get(classRoom.id) ?? 0} étudiant(s)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5" />
                    {assignmentsByClass.get(classRoom.id) ?? 0} affectation(s)
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function TeacherClassesPage() {
  return (
    <AuthGuard role="teacher">
      <ClassesContent />
    </AuthGuard>
  );
}
