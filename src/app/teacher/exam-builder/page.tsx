"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles, Trash2, Plus, CheckCircle2 } from "lucide-react";
import { AuthGuard } from "@/components/AuthGuard";
import { CodeEditor } from "@/components/CodeEditor";
import { SectionHeading } from "@/components/ui";
import { createAssignment, createExercise, fetchClasses } from "@/lib/data";
import type { AssignmentType, ClassRoom, CodeLanguage } from "@/types/integrity";

type McqItem = {
  kind: "mcq";
  title: string;
  question: string;
  options: string[];
  correctIndex: number;
  points: number;
  explanation: string;
};
type CodeItem = {
  kind: "code";
  title: string;
  description: string;
  starterCode: string;
  points: number;
};
type Item = McqItem | CodeItem;

const LANGUAGES: Array<{ value: CodeLanguage; label: string }> = [
  { value: "java", label: "Java" },
  { value: "c", label: "C" },
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
  { value: "javascript", label: "JavaScript" },
];

function ExamBuilderContent() {
  const router = useRouter();
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [classId, setClassId] = useState("");
  const [type, setType] = useState<AssignmentType>("exam");
  const [language, setLanguage] = useState<CodeLanguage>("java");
  const [duration, setDuration] = useState("60");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("4 questions QCM sur la POO Java + 1 problème de programmation sur les collections.");
  const [items, setItems] = useState<Item[]>([]);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => { void fetchClasses().then(setClasses); }, []);

  const totalPoints = useMemo(() => items.reduce((s, it) => s + (Number(it.points) || 0), 0), [items]);

  const generate = async () => {
    if (!prompt.trim()) { setError("Saisissez un prompt."); return; }
    setGenerating(true); setError(null); setNotice(null);
    try {
      const res = await fetch("/api/generate-exam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Génération impossible.");
      setTitle(String(data.title ?? ""));
      setDescription(String(data.description ?? ""));
      const mapped: Item[] = (Array.isArray(data.items) ? data.items : []).map((it: any) =>
        it.kind === "mcq"
          ? {
              kind: "mcq",
              title: String(it.title ?? ""),
              question: String(it.question ?? ""),
              options: Array.isArray(it.options) ? it.options.map((o: any) => String(o)) : ["A)", "B)", "C)", "D)"],
              correctIndex: Math.max(0, Number(it.correctIndex) || 0),
              points: Math.max(0, Number(it.points) || 1),
              explanation: String(it.explanation ?? ""),
            }
          : {
              kind: "code",
              title: String(it.title ?? ""),
              description: String(it.description ?? ""),
              starterCode: String(it.starterCode ?? ""),
              points: Math.max(0, Number(it.points) || 1),
            },
      );
      setItems(mapped);
      setNotice(`Examen généré (${mapped.length} éléments). Vérifiez puis enregistrez.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Génération impossible.");
    } finally { setGenerating(false); }
  };

  const updateItem = (idx: number, patch: Partial<Item>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? ({ ...it, ...patch } as Item) : it)));
  };
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));
  const addMcq = () => setItems((prev) => [...prev, { kind: "mcq", title: `QCM ${prev.filter(p=>p.kind==="mcq").length+1}`, question: "", options: ["A) ", "B) ", "C) ", "D) "], correctIndex: 0, points: 1, explanation: "" }]);
  const addCode = () => setItems((prev) => [...prev, { kind: "code", title: `Problème ${prev.filter(p=>p.kind==="code").length+1}`, description: "", starterCode: "", points: 5 }]);

  const save = async () => {
    setError(null); setNotice(null);
    if (!title.trim()) { setError("Titre obligatoire."); return; }
    if (items.length === 0) { setError("Aucun élément. Générez ou ajoutez des questions."); return; }
    setSaving(true);
    try {
      const assignment = await createAssignment({
        title: title.trim(),
        description: description.trim(),
        type,
        classId: classId || null,
        language,
        durationMinutes: Number(duration) > 0 ? Number(duration) : 60,
      });
      await Promise.all(items.map((it, idx) => {
        if (it.kind === "mcq") {
          const payload = {
            __kind: "mcq",
            question: it.question,
            options: it.options,
            correctIndex: it.correctIndex,
            explanation: it.explanation,
            shuffleQuestions,
            shuffleOptions,
          };
          return createExercise({
            assignmentId: assignment.id,
            title: `QCM ${idx + 1}`,
            description: it.question,
            starterCode: JSON.stringify(payload),
            points: it.points || 0,
            position: idx,
          });
        }
        return createExercise({
          assignmentId: assignment.id,
          title: it.title || `Problème ${idx + 1}`,
          description: it.description,
          starterCode: it.starterCode,
          points: it.points || 0,
          position: idx,
        });
      }));
      setNotice("Examen créé.");
      router.push(`/teacher/assignments${classId ? `?classId=${classId}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-esprit-red">IA</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#18181b]">Générateur d&apos;examen</h1>
        <p className="mt-1 text-sm text-[#6b7280]">Décrivez l&apos;examen souhaité (ex. « 4 QCM + 1 problème Java ») — l&apos;IA le génère, vous validez, puis vous l&apos;affectez.</p>
      </div>

      <section className="card p-5 space-y-4">
        <SectionHeading title="Prompt" description="Indiquez le type et le contenu (QCM, problèmes, langage, niveau, thèmes)." />
        <textarea className="input min-h-[100px]" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Ex: 4 questions QCM sur la POO en Java (héritage, polymorphisme) + 1 problème de programmation sur les collections (20 points)" />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Langage (code)</label>
            <select className="input" value={language} onChange={(e) => setLanguage(e.target.value as CodeLanguage)}>
              {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-[#e4e4e7] bg-white px-3 py-2 text-xs text-[#3f3f46]">
            <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
            Mélanger l&apos;ordre des QCM (par étudiant)
          </label>
          <label className="inline-flex items-center gap-2 rounded-lg border border-[#e4e4e7] bg-white px-3 py-2 text-xs text-[#3f3f46]">
            <input type="checkbox" checked={shuffleOptions} onChange={(e) => setShuffleOptions(e.target.checked)} />
            Mélanger les réponses
          </label>
          <button type="button" onClick={() => void generate()} disabled={generating} className="btn btn-primary">
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Générer avec l&apos;IA
          </button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
        {notice && <p className="text-xs text-emerald-700">{notice}</p>}
      </section>

      {items.length > 0 && (
        <section className="card p-5 space-y-4">
          <SectionHeading title={`Aperçu (${items.length} éléments · ${totalPoints} pts)`} description="Modifiez, puis enregistrez l'examen." />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="xl:col-span-2">
              <label className="label">Titre</label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <label className="label">Classe</label>
              <select className="input" value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="">Sans classe</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Type</label>
              <select className="input" value={type} onChange={(e) => setType(e.target.value as AssignmentType)}>
                <option value="exam">Examen</option>
                <option value="td">TD évalué</option>
                <option value="project">Projet</option>
              </select>
            </div>
            <div>
              <label className="label">Durée (min)</label>
              <input type="number" className="input" value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">Consigne générale</label>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="space-y-3">
            {items.map((it, idx) => (
              <div key={idx} className="rounded-lg border border-[#e4e4e7] bg-[#fafafa] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${it.kind === "mcq" ? "bg-blue-100 text-blue-700" : "bg-amber-100 text-amber-800"}`}>
                      {it.kind === "mcq" ? "QCM" : "Code"}
                    </span>
                    {it.kind === "mcq" ? (
                      <span className="text-xs font-semibold text-[#3f3f46]">QCM {items.slice(0, idx + 1).filter((x) => x.kind === "mcq").length}</span>
                    ) : (
                      <input className="input !py-1 !text-xs font-semibold w-72 max-w-full" value={it.title} onChange={(e) => updateItem(idx, { title: e.target.value })} />
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-[#6b7280]">Pts</label>
                    <input type="number" className="input !py-1 !w-20 !text-xs" value={it.points} onChange={(e) => updateItem(idx, { points: Number(e.target.value) || 0 })} />
                    <button type="button" onClick={() => removeItem(idx)} className="rounded border border-[#e4e4e7] p-1.5 text-[#6b7280] hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>

                {it.kind === "mcq" ? (
                  <div className="space-y-2">
                    <textarea className="input min-h-[60px] text-xs" placeholder="Question" value={it.question} onChange={(e) => updateItem(idx, { question: e.target.value })} />
                    <div className="space-y-1.5">
                      {it.options.map((opt, oi) => (
                        <label key={oi} className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${it.correctIndex === oi ? "border-emerald-300 bg-emerald-50" : "border-[#e4e4e7] bg-white"}`}>
                          <input type="radio" name={`correct-${idx}`} checked={it.correctIndex === oi} onChange={() => updateItem(idx, { correctIndex: oi })} />
                          <input className="flex-1 bg-transparent outline-none" value={opt} onChange={(e) => {
                            const opts = [...it.options]; opts[oi] = e.target.value; updateItem(idx, { options: opts });
                          }} />
                          {it.correctIndex === oi && <span className="text-[10px] font-semibold text-emerald-700">Correcte</span>}
                        </label>
                      ))}
                    </div>
                    <p className="text-[11px] text-[#6b7280]">Cochez la bonne réponse.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <textarea className="input min-h-[70px] text-xs" placeholder="Énoncé du problème" value={it.description} onChange={(e) => updateItem(idx, { description: e.target.value })} />
                    <div>
                      <p className="label mb-1">Code de départ (sans solution)</p>
                      <div className="overflow-hidden rounded-lg border border-[#e4e4e7] bg-white">
                        <CodeEditor language={language} value={it.starterCode} onChange={(v) => updateItem(idx, { starterCode: v })} height="160px" />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={addMcq} className="btn btn-secondary !py-1.5 !text-xs"><Plus className="h-3.5 w-3.5" /> Ajouter un QCM</button>
            <button type="button" onClick={addCode} className="btn btn-secondary !py-1.5 !text-xs"><Plus className="h-3.5 w-3.5" /> Ajouter un problème</button>
            <div className="flex-1" />
            <button type="button" onClick={() => void save()} disabled={saving} className="btn btn-primary">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Enregistrer l&apos;examen
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export default function ExamBuilderPage() {
  return (
    <AuthGuard role="teacher">
      <Suspense fallback={<div className="p-8 text-sm text-[#6b7280]">Chargement…</div>}>
        <ExamBuilderContent />
      </Suspense>
    </AuthGuard>
  );
}
