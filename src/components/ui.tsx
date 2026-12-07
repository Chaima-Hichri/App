import type { EventSeverity, ReviewStatus, RiskLevel, TeacherGradeStatus } from "@/types/integrity";
import { RISK_META, SEVERITY_META } from "@/lib/analysis/risk";

export function RiskBadge({ level, score }: { level: RiskLevel; score?: number }) {
  const meta = RISK_META[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${meta.className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
      {typeof score === "number" && <span className="opacity-70">· {Math.round(score)}</span>}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: EventSeverity }) {
  const meta = SEVERITY_META[severity];
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.className}`}>
      {meta.label}
    </span>
  );
}

const REVIEW_LABEL: Record<ReviewStatus, string> = {
  pending: "En attente",
  reviewed: "Examiné",
  cleared: "Sans suite",
  needs_followup: "Vérification demandée",
};

const REVIEW_CLASS: Record<ReviewStatus, string> = {
  pending: "border-slate-200 bg-slate-100 text-slate-700",
  reviewed: "border-red-200 bg-red-50 text-red-700",
  cleared: "border-emerald-200 bg-emerald-50 text-emerald-700",
  needs_followup: "border-amber-200 bg-amber-50 text-amber-700",
};

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${REVIEW_CLASS[status]}`}>
      {REVIEW_LABEL[status]}
    </span>
  );
}

const VERIFICATION_LABEL: Record<TeacherGradeStatus, string> = {
  pending: "À vérifier (IA)",
  accepted: "Note IA acceptée",
  modified: "Note modifiée",
};

const VERIFICATION_CLASS: Record<TeacherGradeStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  accepted: "border-emerald-200 bg-emerald-50 text-emerald-700",
  modified: "border-blue-200 bg-blue-50 text-blue-700",
};

export function GradeVerificationBadge({ status }: { status: TeacherGradeStatus }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${VERIFICATION_CLASS[status]}`}
    >
      {VERIFICATION_LABEL[status]}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "warning" | "danger" | "success";
}) {
  const toneClass =
    tone === "danger"
      ? "text-red-600"
      : tone === "warning"
        ? "text-amber-600"
        : tone === "success"
          ? "text-emerald-600"
          : "text-[#18181b]";
  return (
    <div className="card p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6b7280]">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${toneClass}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-[#6b7280]">{hint}</p>}
    </div>
  );
}

export function SectionHeading({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-1 max-w-3xl text-sm text-[#6b7280]">{description}</p>}
      </div>
      {right}
    </div>
  );
}

export function ProgressBar({ value, tone = "blue" }: { value: number; tone?: "blue" | "amber" | "rose" | "emerald" }) {
  const color =
    tone === "rose"
      ? "bg-red-500"
      : tone === "amber"
        ? "bg-amber-500"
        : tone === "emerald"
          ? "bg-emerald-500"
          : "bg-esprit-red";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f1f2f4]">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
