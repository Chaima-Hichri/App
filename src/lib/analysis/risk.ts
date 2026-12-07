import type {
  EventSeverity,
  MonitoringSettings,
  RiskAssessment,
  RiskLevel,
} from "@/types/integrity";

export interface RiskInput {
  tabSwitches: number;
  awaySeconds: number;
  cameraAlerts: number;
  multipleFaceEvents: number;
  similarityScore: number;
  aiSuspicionScore: number;
  settings: MonitoringSettings;
}

export function tabSwitchSeverity(count: number, settings: MonitoringSettings): EventSeverity {
  if (settings.tab_monitoring_enabled && count >= 1) return "critical";
  if (count >= settings.tab_critical_threshold) return "critical";
  if (count >= settings.tab_suspicious_threshold) return "suspicious";
  if (count >= settings.tab_warning_threshold) return "warning";
  return "info";
}

export function assessRisk(input: RiskInput): RiskAssessment {
  const reasons: string[] = [];
  let score = 0;

  const {
    tabSwitches,
    awaySeconds,
    cameraAlerts,
    multipleFaceEvents,
    similarityScore,
    aiSuspicionScore,
    settings,
  } = input;

  if (tabSwitches >= 1 && settings.tab_monitoring_enabled) {
    score = 100;
    reasons.push(`${tabSwitches} changement(s) d'onglet détecté(s) — triche avérée (note 0 / 20).`);
  } else if (tabSwitches >= settings.tab_critical_threshold) {
    score += 35;
    reasons.push(`${tabSwitches} changements d'onglet (seuil critique : ${settings.tab_critical_threshold}).`);
  } else if (tabSwitches >= settings.tab_suspicious_threshold) {
    score += 24;
    reasons.push(`${tabSwitches} changements d'onglet (seuil suspect : ${settings.tab_suspicious_threshold}).`);
  } else if (tabSwitches >= settings.tab_warning_threshold) {
    score += 12;
    reasons.push(`${tabSwitches} changement(s) d'onglet (seuil d'avertissement : ${settings.tab_warning_threshold}).`);
  }

  if (awaySeconds >= 120) {
    score += 10;
    reasons.push(`${Math.round(awaySeconds / 60)} minutes passées hors de la page d'examen.`);
  } else if (awaySeconds >= 60) {
    score += 6;
    reasons.push(`${Math.round(awaySeconds)} secondes passées hors de la page d'examen.`);
  } else if (awaySeconds >= 30) {
    score += 3;
  }

  if (cameraAlerts > 0) {
    const cameraScore = Math.min(25, cameraAlerts * 4);
    score += cameraScore;
    reasons.push(`${cameraAlerts} alerte(s) caméra enregistrée(s).`);
  }

  if (multipleFaceEvents > 0) {
    score += Math.min(10, multipleFaceEvents * 5);
    reasons.push(`${multipleFaceEvents} détection(s) de plusieurs visages.`);
  }

  if (similarityScore >= settings.similarity_alert_threshold) {
    const ratio = (similarityScore - settings.similarity_alert_threshold) / Math.max(0.0001, 1 - settings.similarity_alert_threshold);
    score += Math.min(25, 8 + ratio * 17);
    reasons.push(`Similarité maximale de ${Math.round(similarityScore * 100)} % avec un autre code.`);
  } else if (similarityScore > 0.5) {
    score += similarityScore * 10;
  }

  if (aiSuspicionScore >= settings.ai_suspicion_threshold) {
    const ratio = (aiSuspicionScore - settings.ai_suspicion_threshold) / Math.max(1, 100 - settings.ai_suspicion_threshold);
    score += Math.min(20, 8 + ratio * 12);
    reasons.push(`Indice de génération par IA de ${Math.round(aiSuspicionScore)} / 100.`);
  } else if (aiSuspicionScore > 30) {
    score += aiSuspicionScore * 0.1;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let level: RiskLevel = score >= 55 ? "high" : score >= 25 ? "medium" : "low";

  if (tabSwitches >= 1 && settings.tab_monitoring_enabled) level = "high";
  else if (tabSwitches >= settings.tab_critical_threshold) level = "high";
  else if (tabSwitches >= settings.tab_suspicious_threshold && level === "low") level = "medium";
  if (multipleFaceEvents >= 2) level = "high";

  if (reasons.length === 0) reasons.push("Aucun comportement inhabituel significatif détecté.");

  return { score, level, reasons };
}

export const RISK_META: Record<RiskLevel, { label: string; description: string; className: string; dot: string }> = {
  low: {
    label: "Faible",
    description: "Aucun comportement inhabituel significatif.",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  medium: {
    label: "Moyen",
    description: "Plusieurs événements nécessitent une vérification.",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
  },
  high: {
    label: "Élevé",
    description: "Plusieurs indicateurs convergents nécessitent une analyse approfondie.",
    className: "bg-red-50 text-red-700 border-red-200",
    dot: "bg-red-500",
  },
};

export const SEVERITY_META: Record<EventSeverity, { label: string; className: string }> = {
  info: { label: "Information", className: "bg-slate-100 text-slate-700 border-slate-200" },
  warning: { label: "Avertissement", className: "bg-amber-50 text-amber-700 border-amber-200" },
  suspicious: { label: "Suspect", className: "bg-orange-50 text-orange-700 border-orange-200" },
  critical: { label: "Alerte importante", className: "bg-red-50 text-red-700 border-red-200" },
};
