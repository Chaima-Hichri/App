"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  Fingerprint,
  Loader2,
  MonitorCheck,
  Save,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { fetchAssignment, fetchSettings, upsertMonitoringSettings } from "@/lib/data";
import { AuthGuard } from "@/components/AuthGuard";
import type { Assignment, MonitoringSettings } from "@/types/integrity";

function TeacherSettingsContent() {
  const params = useParams<{ assignmentId: string }>();
  const assignmentId = params.assignmentId;

  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [settings, setSettings] = useState<MonitoringSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedAssignment, loadedSettings] = await Promise.all([
        fetchAssignment(assignmentId),
        fetchSettings(assignmentId),
      ]);
      if (!cancelled) {
        setAssignment(loadedAssignment);
        setSettings(loadedSettings);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [assignmentId]);

  const update = <K extends keyof MonitoringSettings>(key: K, value: MonitoringSettings[K]) => {
    setSettings((previous) => (previous ? { ...previous, [key]: value } : previous));
    setSaved(false);
  };

  const updateNumber = (key: keyof MonitoringSettings, value: string) => {
    const parsed = Number(value);
    update(key, (Number.isFinite(parsed) ? parsed : 0) as never);
  };

  const invalidThresholds =
    Boolean(settings) &&
    settings !== null &&
    !(
      settings.tab_warning_threshold <= settings.tab_suspicious_threshold &&
      settings.tab_suspicious_threshold <= settings.tab_critical_threshold
    );

  const save = async () => {
    if (!settings || invalidThresholds) {
      setError("Les seuils doivent être ordonnés : avertissement ≤ suspect ≤ critique.");
      return;
    }
    setSaving(true);
    setError(null);
    await upsertMonitoringSettings(settings);
    setSaving(false);
    setSaved(true);
  };

  if (loading) {
    return (
      <div className="card p-10 text-center text-sm text-[#6b7280]">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-esprit-red" />
        Chargement des paramètres…
      </div>
    );
  }

  if (!settings || !assignment) {
    return (
      <div className="card p-10 text-center">
        <p className="text-sm text-[#6b7280]">Évaluation introuvable ou accès non autorisé.</p>
        <Link href="/teacher" className="btn btn-secondary mt-4">
          Retour au tableau de bord
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/teacher" className="inline-flex items-center gap-2 text-sm text-[#6b7280] hover:text-[#18181b]">
          <ArrowLeft className="h-4 w-4" />
          Retour à la surveillance
        </Link>
        <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={save} disabled={saving || invalidThresholds}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Enregistrer
        </button>
      </div>

      <header className="card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-esprit-ink">
          Paramètres de surveillance
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{assignment.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-[#6b7280]">
          Activez les fonctionnalités et ajustez les seuils selon le contexte pédagogique. Les
          seuils déterminent les niveaux d'alerte, jamais une sanction automatique.
        </p>
      </header>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {saved && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <Check className="h-4 w-4" />
          Paramètres enregistrés.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ShieldCheck className="h-4 w-4 text-esprit-red" />
            Fonctionnalités
          </h2>
          <div className="mt-4 space-y-3">
            <Toggle
              icon={<MonitorCheck className="h-4 w-4" />}
              label="Surveillance des onglets et du focus"
              description="visibilitychange, window.blur et window.focus."
              checked={settings.tab_monitoring_enabled}
              onChange={(value) => update("tab_monitoring_enabled", value)}
            />
            <Toggle
              icon={<Camera className="h-4 w-4" />}
              label="Surveillance caméra"
              description="Présence du visage et visages multiples, traitement local."
              checked={settings.camera_monitoring_enabled}
              onChange={(value) => update("camera_monitoring_enabled", value)}
            />
            <Toggle
              icon={<Eye className="h-4 w-4" />}
              label="Détection du regard"
              description="Estimation locale de la direction du regard (MediaPipe)."
              checked={settings.gaze_detection_enabled}
              onChange={(value) => update("gaze_detection_enabled", value)}
            />
            <Toggle
              icon={<Fingerprint className="h-4 w-4" />}
              label="Similarité entre codes"
              description="Comparaison tokens et structures/AST entre soumissions."
              checked={settings.similarity_detection_enabled}
              onChange={(value) => update("similarity_detection_enabled", value)}
            />
            <Toggle
              icon={<ShieldCheck className="h-4 w-4" />}
              label="Analyse des indices d'IA"
              description="Score indicatif basé sur des signaux du code source."
              checked={settings.ai_analysis_enabled}
              onChange={(value) => update("ai_analysis_enabled", value)}
            />
          </div>
        </section>

        <section className="card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Timer className="h-4 w-4 text-amber-500" />
            Seuils des changements d&apos;onglet
          </h2>
          <p className="mt-1 text-xs text-[#6b7280]">
            Règle active : lorsque la surveillance des onglets est activée, dès le 1er changement
            d&apos;onglet, l&apos;examen est immédiatement arrêté pour tricherie avec la note 0 / 20.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberField
              label="Avertissement à partir de"
              value={settings.tab_warning_threshold}
              onChange={(value) => updateNumber("tab_warning_threshold", value)}
              min={1}
            />
            <NumberField
              label="Suspect à partir de"
              value={settings.tab_suspicious_threshold}
              onChange={(value) => updateNumber("tab_suspicious_threshold", value)}
              min={1}
            />
            <NumberField
              label="Alerte importante à partir de"
              value={settings.tab_critical_threshold}
              onChange={(value) => updateNumber("tab_critical_threshold", value)}
              min={1}
            />
            <NumberField
              label="Maximum recommandé"
              value={settings.max_tab_switches}
              onChange={(value) => updateNumber("max_tab_switches", value)}
              min={1}
            />
          </div>
          {invalidThresholds && (
            <p className="mt-3 text-xs text-red-700">
              Les seuils doivent être ordonnés : avertissement ≤ suspect ≤ critique.
            </p>
          )}
        </section>

        <section className="card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Camera className="h-4 w-4 text-esprit-ink" />
            Seuils caméra et regard
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberField
              label="Regard hors écran (secondes)"
              value={settings.gaze_alert_duration}
              onChange={(value) => updateNumber("gaze_alert_duration", value)}
              min={1}
            />
            <NumberField
              label="Visage absent (secondes)"
              value={settings.face_missing_tolerance_seconds}
              onChange={(value) => updateNumber("face_missing_tolerance_seconds", value)}
              min={1}
            />
            <NumberField
              label="Alertes caméra avant revue"
              value={settings.camera_alert_threshold}
              onChange={(value) => updateNumber("camera_alert_threshold", value)}
              min={1}
            />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#6b7280]">
            Les mouvements naturels, les lunettes, l'éclairage, les handicaps et les erreurs de
            détection sont pris en compte. Aucune identification faciale n'est effectuée.
          </p>
        </section>

        <section className="card p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Fingerprint className="h-4 w-4 text-esprit-red" />
            Seuils similarité, IA et conservation
          </h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NumberField
              label="Similarité (0 à 1)"
              value={settings.similarity_alert_threshold}
              onChange={(value) => updateNumber("similarity_alert_threshold", value)}
              min={0}
              max={1}
              step={0.05}
            />
            <NumberField
              label="Indice IA (0 à 100)"
              value={settings.ai_suspicion_threshold}
              onChange={(value) => updateNumber("ai_suspicion_threshold", value)}
              min={0}
              max={100}
            />
            <NumberField
              label="Conservation (jours)"
              value={settings.retention_days}
              onChange={(value) => updateNumber("retention_days", value)}
              min={1}
            />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#6b7280]">
            Un score de similarité ou d'IA est un indicateur, jamais une preuve. Présentez toujours
            les éléments qui justifient l'alerte et laissez l'enseignant conclure.
          </p>
        </section>
      </div>

      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || invalidThresholds}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Enregistrer les paramètres
        </button>
      </div>
    </div>
  );
}

function Toggle({
  icon,
  label,
  description,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-3">
      <span className="mt-0.5 text-[#6b7280]">{icon}</span>
      <span className="flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-[#6b7280]">{description}</span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[#e30613]"
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
}: {
  label: string;
  value: number;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        className="input"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export default function TeacherSettingsPage() {
  return (
    <AuthGuard role="teacher">
      <TeacherSettingsContent />
    </AuthGuard>
  );
}
