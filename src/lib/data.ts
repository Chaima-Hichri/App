import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { assessRisk } from "@/lib/analysis/risk";
import { checkBalancedDelimiters, checkJavaScriptSyntax } from "@/lib/analysis/ast";
import {
  DEFAULT_SETTINGS,
  type AiDetectionReport,
  type Assignment,
  type AssignmentType,
  type CheatEvent,
  type CheatEventType,
  type ClassRoom,
  type CodeLanguage,
  type EventSeverity,
  type ExamIntegrityReport,
  type ExamSession,
  type JavaGradeReport,
  type JavaTestCase,
  type MonitoringSettings,
  type Profile,
  type ProjectFile,
  type ReviewStatus,
  type RiskLevel,
  type SessionDetail,
  type SessionStatus,
  type StudentMonitoringRow,
  type TeacherGradeStatus,
} from "@/types/integrity";

function normalizeScoreOutOfTwenty(score: number | null | undefined, max: number | null | undefined): number | null {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return null;
  const numericScore = Number(score);
  const numericMax = Number(max ?? 20);
  if (!Number.isFinite(numericMax) || numericMax <= 0 || numericMax === 20) {
    return Math.max(0, Math.min(20, Math.round(numericScore * 100) / 100));
  }
  return Math.max(0, Math.min(20, Math.round(((numericScore / numericMax) * 20) * 100) / 100));
}

export interface DashboardFilters {
  classId?: string;
  assignmentId?: string;
  studentId?: string;
  riskLevel?: RiskLevel | "all";
}

export interface StudentExercise {
  id: string;
  title: string;
  description: string;
  starterCode: string;
  points: number;
}

export async function fetchDashboardRows(filters: DashboardFilters = {}): Promise<StudentMonitoringRow[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];

  const rows = await fetchSupabaseDashboard();

  return rows.filter((row) => {
    if (filters.classId && row.className !== filters.classId) return false;
    if (filters.assignmentId && row.assignmentId !== filters.assignmentId) return false;
    if (filters.studentId && row.studentId !== filters.studentId) return false;
    if (filters.riskLevel && filters.riskLevel !== "all" && row.riskLevel !== filters.riskLevel) return false;
    return true;
  });
}

async function fetchSupabaseDashboard(): Promise<StudentMonitoringRow[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];

  try {
    const { data: sessions, error } = await sb
      .from("exam_sessions")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    if (!sessions || sessions.length === 0) return [];

    const sessionIds = sessions.map((session) => session.id);
    const assignmentIds = [...new Set(sessions.map((session) => session.assignment_id))];
    const studentIds = [...new Set(sessions.map((session) => session.student_id))];

    const [{ data: assignments }, { data: profiles }, { data: integrity }, { data: events }, { data: monitoringRows }] =
      await Promise.all([
        sb.from("assignments").select("*").in("id", assignmentIds),
        sb.from("profiles").select("*").in("id", studentIds),
        sb.from("exam_integrity_reports").select("*").in("session_id", sessionIds),
        sb.from("cheat_events").select("*").in("session_id", sessionIds),
        sb.from("exam_monitoring_settings").select("*").in("assignment_id", assignmentIds),
      ]);

    const { data: submissions } = await sb
      .from("submissions")
      .select("*")
      .in("assignment_id", assignmentIds)
      .in("student_id", studentIds);

    const submissionIds = (submissions ?? []).map((submission) => submission.id);
    const [{ data: similarity }, { data: aiReports }] = await Promise.all([
      submissionIds.length > 0
        ? sb.from("code_similarity_reports").select("*").in("submission_id", submissionIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      submissionIds.length > 0
        ? sb.from("ai_detection_reports").select("*").in("submission_id", submissionIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    const classIds = [
      ...new Set((assignments ?? []).map((a) => a.class_id).filter((id): id is string => Boolean(id))),
    ];
    const { data: classes } = classIds.length > 0
      ? await sb.from("classes").select("id, name").in("id", classIds)
      : { data: [] as Array<{ id: string; name: string }> };
    const classMap = new Map((classes ?? []).map((classRoom) => [classRoom.id, classRoom.name]));

    const assignmentMap = new Map((assignments ?? []).map((a) => [a.id, a]));
    const settingsMap = new Map(
      (monitoringRows ?? []).map((row) => [
        row.assignment_id as string,
        {
          ...DEFAULT_SETTINGS,
          ...row,
          similarity_alert_threshold: Number(row.similarity_alert_threshold ?? DEFAULT_SETTINGS.similarity_alert_threshold),
          ai_suspicion_threshold: Number(row.ai_suspicion_threshold ?? DEFAULT_SETTINGS.ai_suspicion_threshold),
        } as MonitoringSettings,
      ]),
    );
    const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
    const integrityMap = new Map((integrity ?? []).map((r) => [r.session_id, r]));
    const submissionByStudentAssignment = new Map(
      (submissions ?? []).map((s) => [`${s.student_id}:${s.assignment_id}`, s]),
    );
    const similarityBySubmission = new Map<string, number>();
    for (const report of similarity ?? []) {
      const current = similarityBySubmission.get(report.submission_id as string) ?? 0;
      similarityBySubmission.set(
        report.submission_id as string,
        Math.max(current, Number(report.similarity_score)),
      );
    }
    const aiBySubmission = new Map<string, number>();
    for (const report of aiReports ?? []) {
      aiBySubmission.set(report.submission_id as string, Number(report.suspicion_score));
    }
    const eventsBySession = new Map<string, Array<Record<string, unknown>>>();
    for (const event of events ?? []) {
      const list = eventsBySession.get(event.session_id as string) ?? [];
      list.push(event);
      eventsBySession.set(event.session_id as string, list);
    }

    return sessions.map((session) => {
      const assignment = assignmentMap.get(session.assignment_id);
      const profile = profileMap.get(session.student_id);
      const report = integrityMap.get(session.id);
      const submission = submissionByStudentAssignment.get(`${session.student_id}:${session.assignment_id}`);
      const sessionEvents = eventsBySession.get(session.id) ?? [];
      const eventTabSwitches = sessionEvents.filter((event) => event.event_type === "tab_hidden").length;
      const eventAwaySeconds = sessionEvents
        .filter((event) => event.event_type === "tab_visible" || event.event_type === "window_focus")
        .reduce(
          (sum, event) =>
            sum + Number(((event.metadata as Record<string, unknown> | null) ?? {}).away_seconds ?? 0),
          0,
        );
      const eventCameraAlerts = sessionEvents.filter((event) =>
        ["face_missing", "gaze_off_screen", "multiple_faces", "camera_off"].includes(
          String(event.event_type),
        ),
      ).length;
      const multipleFaceEvents = sessionEvents.filter(
        (event) => event.event_type === "multiple_faces",
      ).length;
      const tabSwitches = Math.max(Number(report?.total_tab_switches ?? 0), eventTabSwitches);
      const awaySeconds = Math.max(Number(report?.total_away_seconds ?? 0), eventAwaySeconds);
      const cameraAlerts = Math.max(Number(report?.total_camera_alerts ?? 0), eventCameraAlerts);
      const similarityScore = submission ? similarityBySubmission.get(submission.id) ?? 0 : 0;
      const aiSuspicionScore = submission ? aiBySubmission.get(submission.id) ?? 0 : 0;
      const settings = settingsMap.get(session.assignment_id) ?? defaultSettings(session.assignment_id);
      const computedRisk = assessRisk({
        tabSwitches,
        awaySeconds,
        cameraAlerts,
        multipleFaceEvents,
        similarityScore,
        aiSuspicionScore,
        settings,
      });
      const sessionStatus = (session.status as SessionStatus) ?? "in_progress";
      const tabCheated =
        sessionStatus === "terminated" || (tabSwitches >= 1 && settings.tab_monitoring_enabled);
      const riskLevel: RiskLevel = tabCheated
        ? "high"
        : (report?.risk_level as RiskLevel) ?? computedRisk.level;
      const riskScore = tabCheated
        ? 100
        : report
          ? Number(report.risk_score ?? 0)
          : computedRisk.score;
      const normalizedGrade = submission
        ? normalizeScoreOutOfTwenty(submission.grade_score, submission.grade_max)
        : null;
      const gradeScore = tabCheated && normalizedGrade === null ? 0 : normalizedGrade;
      const rawAiGrade = submission
        ? normalizeScoreOutOfTwenty(submission.ai_grade_score, 20)
        : null;
      const aiGradeScore = rawAiGrade ?? (tabCheated ? 0 : gradeScore);
      const teacherGradeStatus =
        (submission?.teacher_grade_status as TeacherGradeStatus | undefined) ?? "pending";

      return {
        sessionId: session.id,
        sessionStatus,
        studentId: session.student_id,
        studentName: profile?.full_name || "Étudiant",
        className: assignment?.class_id ? classMap.get(assignment.class_id) ?? assignment.class_id : "—",
        assignmentId: session.assignment_id,
        assignmentTitle: assignment?.title ?? "Affectation",
        assignmentType: assignment?.type ?? "exam",
        gradesPublished: Boolean(assignment?.grades_published),
        gradeScore,
        gradeMax: 20,
        aiGradeScore,
        teacherGradeStatus,
        tabSwitches,
        awaySeconds,
        cameraAlerts,
        multipleFaceEvents,
        similarityScore,
        aiSuspicionScore,
        riskLevel,
        riskScore,
        reviewStatus: (report?.teacher_review_status as ReviewStatus) ?? "pending",
        startedAt: session.started_at,
        endedAt: session.ended_at,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchSessionDetail(sessionId: string): Promise<SessionDetail | null> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return null;

  try {
    const { data: session, error } = await sb
      .from("exam_sessions")
      .select("*")
      .eq("id", sessionId)
      .single();
    if (error || !session) throw error ?? new Error("Session introuvable");

    const [{ data: assignment }, { data: profile }, { data: events }, { data: integrity }] =
      await Promise.all([
        sb.from("assignments").select("*").eq("id", session.assignment_id).single(),
        sb.from("profiles").select("*").eq("id", session.student_id).single(),
        sb.from("cheat_events").select("*").eq("session_id", sessionId).order("event_timestamp"),
        sb.from("exam_integrity_reports").select("*").eq("session_id", sessionId).maybeSingle(),
      ]);

    let className = assignment?.class_id ?? "—";
    if (assignment?.class_id) {
      const { data: classRoom } = await sb
        .from("classes")
        .select("name")
        .eq("id", assignment.class_id)
        .maybeSingle();
      if (classRoom?.name) className = classRoom.name;
    }

    const { data: submission } = await sb
      .from("submissions")
      .select("*")
      .eq("assignment_id", session.assignment_id)
      .eq("student_id", session.student_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let similarityReports: SessionDetail["similarityReports"] = [];
    let aiReport: AiDetectionReport | null = null;
    if (submission) {
      const [{ data: similarities }, { data: ai }] = await Promise.all([
        sb.from("code_similarity_reports").select("*").eq("submission_id", submission.id),
        sb.from("ai_detection_reports").select("*").eq("submission_id", submission.id).maybeSingle(),
      ]);
      similarityReports = (similarities ?? []) as SessionDetail["similarityReports"];
      aiReport = (ai as AiDetectionReport | null) ?? null;
    }

    const eventList = (events ?? []) as CheatEvent[];
    const tabSwitches = eventList.filter((event) => event.event_type === "tab_hidden").length;
    const awaySeconds = eventList
      .filter((event) => event.event_type === "tab_visible" || event.event_type === "window_focus")
      .reduce((sum, event) => sum + Number(event.metadata?.away_seconds ?? 0), 0);
    const cameraAlerts = eventList.filter((event) =>
      ["face_missing", "gaze_off_screen", "multiple_faces", "camera_off"].includes(event.event_type),
    ).length;
    const maxSimilarity = similarityReports.reduce((max, report) => Math.max(max, report.similarity_score), 0);
    const settings = await fetchSettings(session.assignment_id);
    const risk = assessRisk({
      tabSwitches,
      awaySeconds,
      cameraAlerts,
      multipleFaceEvents: eventList.filter((event) => event.event_type === "multiple_faces").length,
      similarityScore: maxSimilarity,
      aiSuspicionScore: aiReport?.suspicion_score ?? 0,
      settings,
    });

    const fallbackIntegrity: ExamIntegrityReport = {
      id: "computed",
      session_id: sessionId,
      student_id: session.student_id,
      risk_level: risk.level,
      risk_score: risk.score,
      total_tab_switches: tabSwitches,
      total_away_seconds: awaySeconds,
      total_camera_alerts: cameraAlerts,
      total_similarity_alerts: similarityReports.filter(
        (report) => report.similarity_score >= settings.similarity_alert_threshold,
      ).length,
      total_ai_alerts: (aiReport?.suspicion_score ?? 0) >= settings.ai_suspicion_threshold ? 1 : 0,
      teacher_review_status: "pending",
      teacher_comment: null,
      created_at: session.started_at,
    };

    const resolvedIntegrity = (integrity as ExamIntegrityReport | null) ?? fallbackIntegrity;
    const isTabCheated =
      session.status === "terminated" || (tabSwitches >= 1 && settings.tab_monitoring_enabled);
    const effectiveIntegrity: ExamIntegrityReport = isTabCheated
      ? {
          ...resolvedIntegrity,
          risk_level: "high",
          risk_score: 100,
          total_tab_switches: Math.max(resolvedIntegrity.total_tab_switches, tabSwitches),
        }
      : resolvedIntegrity;
    const normalizedGrade = submission
      ? normalizeScoreOutOfTwenty(submission.grade_score, submission.grade_max)
      : null;
    const effectiveGradeScore =
      isTabCheated && normalizedGrade === null ? 0 : normalizedGrade;
    const rawAiGrade = submission
      ? normalizeScoreOutOfTwenty(submission.ai_grade_score as number | null | undefined, 20)
      : null;
    const effectiveAiScore = rawAiGrade ?? (isTabCheated ? 0 : effectiveGradeScore);
    const submissionFiles =
      submission?.files && typeof submission.files === "object"
        ? (submission.files as Record<string, string>)
        : undefined;

    return {
      session: session as ExamSession,
      student: {
        ...(profile ?? {
          id: session.student_id,
          role: "student",
          class_id: null,
        }),
        full_name: profile?.full_name || "Étudiant",
      } as Profile,
      assignment: assignment as Assignment,
      className,
      events: eventList,
      similarityReports,
      aiReport,
      integrity: effectiveIntegrity,
      behavior: {
        startedAt: session.started_at,
        endedAt: session.ended_at ?? undefined,
        perExerciseSeconds: {},
        compilations: eventList.filter((event) => event.event_type === "compilation").length,
        submissions: eventList.filter((event) => event.event_type === "submission").length,
        codeChanges: 0,
        tabSwitches,
        awaySeconds,
        cameraAlerts,
        versions: 0,
      },
      submissionCode: submission ? String(submission.code ?? "") : undefined,
      submissionFiles,
      submissionGrade: submission
        ? {
            submissionId: submission.id as string,
            score: effectiveGradeScore,
            maxScore: 20,
            aiScore: effectiveAiScore,
            aiFeedback: (submission.ai_grade_feedback as string | null) ?? null,
            aiGradedAt: (submission.ai_graded_at as string | null) ?? null,
            teacherGradeStatus:
              (submission.teacher_grade_status as TeacherGradeStatus | undefined) ?? "pending",
            teacherGradeComment: (submission.teacher_grade_comment as string | null) ?? null,
            teacherVerifiedAt: (submission.teacher_verified_at as string | null) ?? null,
            report: (submission.grade_report as JavaGradeReport | null) ?? null,
          }
        : null,
    };
  } catch {
    return null;
  }
}

export async function fetchCurrentProfile(): Promise<Profile | null> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return null;
  try {
    const { data: userData, error: userError } = await sb.auth.getUser();
    if (userError) throw userError;
    if (!userData.user) return null;
    const { data, error } = await sb
      .from("profiles")
      .select("*")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (error) throw error;
    return (data as Profile | null) ?? null;
  } catch {
    return null;
  }
}

function defaultSettings(assignmentId: string): MonitoringSettings {
  return { ...DEFAULT_SETTINGS, assignment_id: assignmentId };
}

export async function fetchStudentAssignments(): Promise<Assignment[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb.from("assignments").select("*").order("starts_at");
    if (error) throw error;
    return (data ?? []) as Assignment[];
  } catch {
    return [];
  }
}

export async function fetchAssignment(assignmentId: string): Promise<Assignment | null> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return null;
  try {
    const { data, error } = await sb.from("assignments").select("*").eq("id", assignmentId).single();
    if (error) throw error;
    return data as Assignment;
  } catch {
    return null;
  }
}

export async function fetchSettings(assignmentId: string): Promise<MonitoringSettings> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return defaultSettings(assignmentId);
  try {
    const { data, error } = await sb
      .from("exam_monitoring_settings")
      .select("*")
      .eq("assignment_id", assignmentId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return defaultSettings(assignmentId);
    return {
      ...data,
      similarity_alert_threshold: Number(data.similarity_alert_threshold),
      ai_suspicion_threshold: Number(data.ai_suspicion_threshold),
    } as MonitoringSettings;
  } catch {
    return defaultSettings(assignmentId);
  }
}

export async function fetchExercises(assignmentId: string): Promise<StudentExercise[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from("exercises")
      .select("id, title, description, starter_code, points")
      .eq("assignment_id", assignmentId)
      .order("position");
    if (error) throw error;
    return (data ?? []).map((exercise) => ({
      id: exercise.id as string,
      title: exercise.title as string,
      description: (exercise.description as string) ?? "",
      starterCode: (exercise.starter_code as string) ?? "",
      points: Number(exercise.points ?? 0),
    }));
  } catch {
    return [];
  }
}

export async function fetchStudents(): Promise<Profile[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb.from("profiles").select("*").eq("role", "student").order("full_name");
    if (error) throw error;
    return (data ?? []) as Profile[];
  } catch {
    return [];
  }
}

export interface CreateSessionInput {
  studentId: string;
  assignmentId: string;
  cameraPermission: ExamSession["camera_permission"];
}

export async function createExamSession(input: CreateSessionInput): Promise<ExamSession> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const now = new Date().toISOString();
  const { data, error } = await sb
    .from("exam_sessions")
    .insert({
      student_id: input.studentId,
      assignment_id: input.assignmentId,
      camera_permission: input.cameraPermission,
      started_at: now,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as ExamSession;
}

export interface RecordEventInput {
  sessionId: string;
  studentId: string;
  eventType: CheatEventType;
  severity: EventSeverity;
  description: string;
  timestamp?: string;
  metadata?: Record<string, unknown>;
  confidence?: number;
}

export async function recordCheatEvent(input: RecordEventInput): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb.from("cheat_events").insert({
    session_id: input.sessionId,
    student_id: input.studentId,
    event_type: input.eventType,
    severity: input.severity,
    event_description: input.description,
    event_timestamp: input.timestamp ?? new Date().toISOString(),
    metadata: input.metadata ?? {},
    confidence: input.confidence ?? 0.6,
  });
}

export async function saveCodeVersion(
  submissionId: string,
  versionNumber: number,
  code: string,
  source: "autosave" | "manual" | "submission" = "autosave",
): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb.from("code_versions").insert({
    submission_id: submissionId,
    version_number: versionNumber,
    code,
    source,
  });
}

export async function updateSessionStatus(
  sessionId: string,
  status: ExamSession["status"],
): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb
    .from("exam_sessions")
    .update({ status, ended_at: new Date().toISOString() })
    .eq("id", sessionId);
}

export async function saveTeacherReview(
  sessionId: string,
  status: ReviewStatus,
  comment: string,
): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb
    .from("exam_integrity_reports")
    .update({ teacher_review_status: status, teacher_comment: comment, updated_at: new Date().toISOString() })
    .eq("session_id", sessionId);
}

export async function upsertMonitoringSettings(settings: MonitoringSettings): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb.from("exam_monitoring_settings").upsert(settings, { onConflict: "assignment_id" });
}

export interface CreateSubmissionInput {
  assignmentId: string;
  studentId: string;
  language: CodeLanguage;
  code: string;
}

export async function createSubmission(input: CreateSubmissionInput): Promise<{ id: string }> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { data, error } = await sb
    .from("submissions")
    .insert({
      assignment_id: input.assignmentId,
      student_id: input.studentId,
      language: input.language,
      code: input.code,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id as string };
}

export async function updateSubmissionCode(
  submissionId: string,
  code: string,
  extra?: {
    files?: Record<string, string>;
    gradeReport?: JavaGradeReport | null;
    gradeScore?: number | null;
    gradeMax?: number | null;
    aiGradeScore?: number | null;
    aiGradeFeedback?: string | null;
    aiGradedAt?: string | null;
    teacherGradeStatus?: TeacherGradeStatus;
    status?: SessionStatus;
  },
): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb || submissionId.startsWith("local-")) return;
  const payload: Record<string, unknown> = {
    code,
    updated_at: new Date().toISOString(),
  };
  if (extra?.files) payload.files = extra.files;
  if (extra?.status) payload.status = extra.status;
  if (extra?.gradeReport) {
    payload.grade_score = normalizeScoreOutOfTwenty(
      extra.gradeReport.score,
      extra.gradeReport.maxScore,
    );
    payload.grade_max = 20;
    payload.grade_report = extra.gradeReport;
  }
  if (extra?.gradeScore !== undefined) {
    payload.grade_score =
      extra.gradeScore === null ? null : normalizeScoreOutOfTwenty(extra.gradeScore, extra.gradeMax ?? 20);
    payload.grade_max = extra.gradeMax ?? 20;
  }
  if (extra?.aiGradeScore !== undefined) {
    payload.ai_grade_score =
      extra.aiGradeScore === null ? null : normalizeScoreOutOfTwenty(extra.aiGradeScore, 20);
  }
  if (extra?.aiGradeFeedback !== undefined) payload.ai_grade_feedback = extra.aiGradeFeedback;
  if (extra?.aiGradedAt !== undefined) payload.ai_graded_at = extra.aiGradedAt;
  if (extra?.teacherGradeStatus !== undefined) {
    payload.teacher_grade_status = extra.teacherGradeStatus;
  }
  await sb.from("submissions").update(payload).eq("id", submissionId);
}

export interface AiGradeResult {
  score: number;
  maxScore: number;
  feedback: string;
  source: "gemini" | "openai" | "local-analyzer";
  gradeReport: JavaGradeReport | null;
  perTodoResults?: Array<{ label: string; passed: boolean; reason: string; compiled: boolean; output: string }>;
}

export async function gradeSubmissionWithAi(input: {
  assignmentTitle: string;
  assignmentDescription?: string;
  language: CodeLanguage;
  exercises?: Array<{ title?: string; description?: string; starterCode?: string; studentCode?: string }>;
  code: string;
  projectFiles?: ProjectFile[];
  testCases?: JavaTestCase[];
  mainClass?: string;
  existingGradeReport?: JavaGradeReport | null;
}): Promise<AiGradeResult> {
  try {
    const response = await fetch("/api/ai-grade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await response.json();
    const maxScore = Number(data?.maxScore ?? 20) || 20;
    const rawScore = Number(data?.score ?? 0);
    const score = maxScore === 20
      ? (normalizeScoreOutOfTwenty(rawScore, 20) ?? 0)
      : Math.max(0, Math.min(maxScore, Math.round(rawScore * 100) / 100));
    return {
      score,
      maxScore,
      feedback: String(data?.feedback ?? "Évaluation IA enregistrée."),
      source: (data?.source as AiGradeResult["source"]) ?? "local-analyzer",
      gradeReport: (data?.gradeReport as JavaGradeReport | null) ?? input.existingGradeReport ?? null,
      perTodoResults: Array.isArray(data?.perTodoResults) ? data.perTodoResults : undefined,
    };
  } catch {
    return {
      score: 0,
      maxScore: 20,
      feedback: "Évaluation IA temporairement indisponible — à noter par l'enseignant.",
      source: "local-analyzer",
      gradeReport: input.existingGradeReport ?? null,
    };
  }
}

export interface AnalysisSummary {
  similarityScore: number;
  aiSuspicionScore: number;
  indicators: string[];
  comparedStudentName?: string;
}

export async function analyzeSubmissionRemote(
  submissionId: string,
): Promise<AnalysisSummary | null> {
  const sb = getSupabaseBrowserClient();
  if (!sb || submissionId.startsWith("local-")) return null;
  try {
    const { data, error } = await sb.functions.invoke("analyze-code", {
      body: { submission_id: submissionId },
    });
    if (error) throw error;
    return data as AnalysisSummary;
  } catch {
    return null;
  }
}

export interface CompileResult {
  ok: boolean;
  compiled: boolean;
  output: string;
  mode: "remote" | "local";
}

export interface JavaCompileResponse {
  ok: boolean;
  compiled: boolean;
  compileOutput: string;
  stdout: string;
  stderr: string;
  output: string;
  exitCode: number;
  durationMs: number;
  mode: "jdk" | "remote" | "local";
}

export async function compileJavaProject(input: {
  files: ProjectFile[];
  mainClass?: string;
  stdin?: string;
}): Promise<JavaCompileResponse> {
  const response = await fetch("/api/java/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "run",
      files: input.files,
      mainClass: input.mainClass ?? "",
      stdin: input.stdin ?? "",
    }),
  });
  const data = await response.json();
  return {
    ok: Boolean(data.ok),
    compiled: Boolean(data.compiled),
    compileOutput: String(data.compileOutput ?? ""),
    stdout: String(data.stdout ?? ""),
    stderr: String(data.stderr ?? ""),
    output: String(data.output ?? data.compileOutput ?? ""),
    exitCode: Number(data.exitCode ?? (data.ok ? 0 : 1)),
    durationMs: Number(data.durationMs ?? 0),
    mode: (data.mode as JavaCompileResponse["mode"]) ?? "local",
  };
}

export async function gradeJavaProject(input: {
  files: ProjectFile[];
  testCases: JavaTestCase[];
  mainClass?: string;
}): Promise<JavaGradeReport> {
  const response = await fetch("/api/java/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "grade",
      files: input.files,
      testCases: input.testCases,
      mainClass: input.mainClass ?? "",
    }),
  });
  const data = await response.json();
  if (typeof data.score === "number" && Array.isArray(data.results)) {
    return data as JavaGradeReport;
  }
  return {
    compiled: false,
    compileOutput: String(data.output ?? "Correction impossible."),
    score: 0,
    maxScore: 20,
    passedCount: 0,
    totalCount: input.testCases.length,
    results: [],
    mode: "local",
  };
}

export async function compileCode(
  language: CodeLanguage,
  code: string,
  stdin = "",
): Promise<CompileResult> {
  try {
    const response = await fetch("/api/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language, code, stdin }),
    });
    if (response.ok || response.status === 400) {
      const data = await response.json();
      if (data && typeof data.ok === "boolean") {
        return {
          ok: Boolean(data.ok),
          compiled: Boolean(data.compiled ?? data.ok),
          output: String(data.output ?? ""),
          mode: data.mode === "remote" ? "remote" : "local",
        };
      }
    }
  } catch {
    // fall through to Edge Function / local syntax check
  }

  const sb = getSupabaseBrowserClient();
  if (sb) {
    try {
      const { data, error } = await sb.functions.invoke("compile-code", {
        body: { language, code },
      });
      if (error) throw error;
      if (data && typeof data.ok === "boolean") {
        return { ok: data.ok, compiled: Boolean((data as { compiled?: boolean }).compiled ?? data.ok), output: String(data.output ?? ""), mode: "remote" };
      }
    } catch {
      // fall through to the local syntax check
    }
  }

  if (language === "javascript") {
    const result = checkJavaScriptSyntax(code);
    return {
      ok: result.ok,
      compiled: result.ok,
      output: result.ok
        ? "Vérification syntaxique JavaScript réussie (mode local)."
        : `Erreur de syntaxe : ${result.message}`,
      mode: "local",
    };
  }

  const result = checkBalancedDelimiters(code);
  return {
    ok: result.ok,
    compiled: result.ok,
    output: result.ok
      ? "Délimiteurs équilibrés (vérification locale). L'exécution réelle nécessite le service de compilation."
      : `Erreur : ${result.message}`,
    mode: "local",
  };
}

export async function fetchClasses(): Promise<ClassRoom[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb.from("classes").select("*").order("name");
    if (error) throw error;
    return (data ?? []) as ClassRoom[];
  } catch {
    return [];
  }
}

export async function fetchClass(classId: string): Promise<ClassRoom | null> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return null;
  try {
    const { data, error } = await sb.from("classes").select("*").eq("id", classId).single();
    if (error) throw error;
    return data as ClassRoom;
  } catch {
    return null;
  }
}

export async function createClass(input: { name: string }): Promise<ClassRoom> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error("Session expirée, reconnectez-vous.");
  const { data, error } = await sb
    .from("classes")
    .insert({
      name: input.name,
      teacher_id: userData.user.id,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as ClassRoom;
}

export async function fetchClassStudents(classId: string): Promise<Profile[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from("profiles")
      .select("*")
      .eq("class_id", classId)
      .eq("role", "student")
      .order("full_name");
    if (error) throw error;
    return (data ?? []) as Profile[];
  } catch {
    return [];
  }
}

export async function removeStudentFromClass(studentId: string): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return;
  await sb.from("profiles").update({ class_id: null }).eq("id", studentId);
}

export async function fetchClassAssignments(classId: string): Promise<Assignment[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from("assignments")
      .select("*")
      .eq("class_id", classId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Assignment[];
  } catch {
    return [];
  }
}

export async function fetchTeacherAssignments(): Promise<Assignment[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from("assignments")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Assignment[];
  } catch {
    return [];
  }
}

export async function deleteAssignment(assignmentId: string): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { error } = await sb.from("assignments").delete().eq("id", assignmentId);
  if (error) throw error;
}

export interface CreateAssignmentInput {
  title: string;
  description: string;
  type: AssignmentType;
  classId?: string | null;
  language: CodeLanguage;
  durationMinutes: number;
  projectFiles?: ProjectFile[];
  testCases?: JavaTestCase[];
}

export async function createAssignment(input: CreateAssignmentInput): Promise<Assignment> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw userError;
  if (!userData.user) throw new Error("Session expirée, reconnectez-vous.");
  const payload: Record<string, unknown> = {
    title: input.title,
    description: input.description,
    type: input.type,
    class_id: input.classId ? input.classId : null,
    teacher_id: userData.user.id,
    language: input.language,
    duration_minutes: input.durationMinutes,
  };
  if (input.projectFiles && input.projectFiles.length > 0) {
    payload.project_files = input.projectFiles;
  }
  if (input.testCases && input.testCases.length > 0) {
    payload.test_cases = input.testCases;
  }
  const { data, error } = await sb
    .from("assignments")
    .insert(payload)
    .select("*")
    .single();
  if (error) {
    if (error.message?.includes("project_files") || error.message?.includes("test_cases")) {
      throw new Error(
        "Migration SQL requise : exécutez supabase/migrations/0004_java_projects_and_autograding.sql sur Supabase.",
      );
    }
    throw new Error(error.message || "Création de l'affectation impossible.");
  }
  return data as Assignment;
}

export async function assignAssignmentToClass(
  assignmentId: string,
  classId: string | null,
): Promise<Assignment> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { data, error } = await sb
    .from("assignments")
    .update({ class_id: classId ? classId : null })
    .eq("id", assignmentId)
    .select("*")
    .single();
  if (error) throw error;
  return data as Assignment;
}

export async function duplicateAssignment(
  assignmentId: string,
  targetClassId: string | null = null,
): Promise<Assignment> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");

  const { data: source, error: sourceError } = await sb
    .from("assignments")
    .select("*")
    .eq("id", assignmentId)
    .single();
  if (sourceError || !source) {
    throw sourceError ?? new Error("Test introuvable.");
  }

  const original = source as Assignment;
  const copiedTitle =
    targetClassId === null ? `${original.title} (copie)` : original.title;

  const created = await createAssignment({
    title: copiedTitle,
    description: original.description,
    type: original.type,
    classId: targetClassId,
    language: original.language,
    durationMinutes: original.duration_minutes,
    projectFiles: original.project_files,
    testCases: original.test_cases,
  });

  const { data: exercises } = await sb
    .from("exercises")
    .select("title, description, starter_code, points, position")
    .eq("assignment_id", assignmentId)
    .order("position");

  if (exercises && exercises.length > 0) {
    await Promise.all(
      exercises.map((exercise, idx) =>
        createExercise({
          assignmentId: created.id,
          title: exercise.title as string,
          description: (exercise.description as string) ?? "",
          starterCode: (exercise.starter_code as string) ?? "",
          points: Number(exercise.points ?? 20),
          position: Number(exercise.position ?? idx),
        }),
      ),
    );
  }

  return created;
}

export interface CreateExerciseInput {
  assignmentId: string;
  title: string;
  description: string;
  starterCode: string;
  points: number;
  position: number;
}

export async function createExercise(input: CreateExerciseInput): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { error } = await sb.from("exercises").insert({
    assignment_id: input.assignmentId,
    title: input.title,
    description: input.description,
    starter_code: input.starterCode,
    points: input.points,
    position: input.position,
  });
  if (error) throw error;
}

export interface ImportStudentsResult {
  created: number;
  attached: number;
  emailsSent: number;
  skipped: number;
  results: Array<{
    email: string;
    status: "created" | "attached" | "skipped";
    password?: string;
    emailSent?: boolean;
    emailError?: string;
    reason?: string;
  }>;
}

export async function importStudentsFromCsv(input: {
  classId: string;
  emails: string[];
}): Promise<ImportStudentsResult> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { data, error } = await sb.functions.invoke("create-students", {
    body: {
      class_id: input.classId,
      emails: input.emails,
      app_url: typeof window !== "undefined" ? window.location.origin : undefined,
    },
  });
  if (error) {
    throw new Error(
      "Impossible de créer les comptes. Vérifiez que la fonction create-students est déployée sur Supabase.",
    );
  }
  if (data?.error) throw new Error(String(data.error));
  return data as ImportStudentsResult;
}

export interface StudentAssignmentOutcome {
  assignmentId: string;
  completed: boolean;
  cheated: boolean;
  sessionStatus: SessionStatus | null;
  activeSession: ExamSession | null;
  activeSubmission: {
    id: string;
    code: string;
    files: Record<string, string>;
  } | null;
  gradeScore: number | null;
  gradeMax: number;
}

function emptyOutcome(assignmentId: string): StudentAssignmentOutcome {
  return {
    assignmentId,
    completed: false,
    cheated: false,
    sessionStatus: null,
    activeSession: null,
    activeSubmission: null,
    gradeScore: null,
    gradeMax: 20,
  };
}

export async function fetchStudentAssignmentOutcomes(): Promise<Record<string, StudentAssignmentOutcome>> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return {};
  try {
    const { data: userData } = await sb.auth.getUser();
    if (!userData.user) return {};
    const studentId = userData.user.id;

    const [{ data: sessions }, { data: submissions }] = await Promise.all([
      sb
        .from("exam_sessions")
        .select("*")
        .eq("student_id", studentId)
        .order("started_at", { ascending: false }),
      sb
        .from("submissions")
        .select("id, assignment_id, code, files, status, grade_score, grade_max, grade_report, created_at")
        .eq("student_id", studentId)
        .order("created_at", { ascending: false }),
    ]);

    const sessionsByAssignment = new Map<string, ExamSession[]>();
    for (const s of (sessions ?? []) as ExamSession[]) {
      const list = sessionsByAssignment.get(s.assignment_id) ?? [];
      list.push(s);
      sessionsByAssignment.set(s.assignment_id, list);
    }

    const submissionsByAssignment = new Map<string, Array<Record<string, unknown>>>();
    for (const sub of submissions ?? []) {
      const aId = sub.assignment_id as string;
      const list = submissionsByAssignment.get(aId) ?? [];
      list.push(sub);
      submissionsByAssignment.set(aId, list);
    }

    const assignmentIds = new Set<string>([
      ...sessionsByAssignment.keys(),
      ...submissionsByAssignment.keys(),
    ]);

    const outcomes: Record<string, StudentAssignmentOutcome> = {};
    for (const assignmentId of assignmentIds) {
      const sList = sessionsByAssignment.get(assignmentId) ?? [];
      const subList = submissionsByAssignment.get(assignmentId) ?? [];
      const terminated = sList.find((s) => s.status === "terminated");
      const submitted = sList.find((s) => s.status === "submitted");
      const finishedSub = subList.find(
        (sub) => sub.status === "terminated" || sub.status === "submitted",
      );
      const inProgress = sList.find((s) => s.status === "in_progress") ?? null;
      const latestSub = finishedSub ?? subList[0] ?? null;

      const cheated = Boolean(
        terminated ||
          finishedSub?.status === "terminated" ||
          (latestSub?.grade_report as JavaGradeReport | null)?.cheatingZero,
      );
      const completed = Boolean(terminated || submitted || finishedSub);
      const sessionStatus: SessionStatus | null = terminated
        ? "terminated"
        : submitted
          ? "submitted"
          : finishedSub
            ? (finishedSub.status as SessionStatus)
            : inProgress?.status ?? null;

      const normalizedGrade = latestSub
        ? normalizeScoreOutOfTwenty(
            latestSub.grade_score as number | null | undefined,
            latestSub.grade_max as number | null | undefined,
          )
        : null;

      outcomes[assignmentId] = {
        assignmentId,
        completed,
        cheated,
        sessionStatus,
        activeSession: completed ? null : inProgress,
        activeSubmission:
          !completed && latestSub
            ? {
                id: latestSub.id as string,
                code: String(latestSub.code ?? ""),
                files:
                  latestSub.files && typeof latestSub.files === "object"
                    ? (latestSub.files as Record<string, string>)
                    : {},
              }
            : null,
        gradeScore: normalizedGrade ?? (cheated ? 0 : null),
        gradeMax: 20,
      };
    }

    return outcomes;
  } catch {
    return {};
  }
}

export async function fetchStudentAssignmentOutcome(
  assignmentId: string,
): Promise<StudentAssignmentOutcome> {
  const outcomes = await fetchStudentAssignmentOutcomes();
  return outcomes[assignmentId] ?? emptyOutcome(assignmentId);
}

export async function publishAssignmentGrades(
  assignmentId: string,
  published: boolean,
): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const { error } = await sb
    .from("assignments")
    .update({
      grades_published: published,
      grades_published_at: published ? new Date().toISOString() : null,
    })
    .eq("id", assignmentId);
  if (error) {
    if (error.message?.includes("grades_published")) {
      throw new Error(
        "Migration SQL requise : exécutez supabase/migrations/0005_publish_grades_and_single_attempt.sql sur Supabase.",
      );
    }
    throw error;
  }
}

export async function updateSubmissionGrade(submissionId: string, score: number): Promise<void> {
  return verifyTeacherGrade({
    submissionId,
    decision: "modified",
    score,
  });
}

export async function verifyTeacherGrade(input: {
  submissionId: string;
  decision: "accepted" | "modified";
  score: number;
  comment?: string;
}): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const clamped = Math.max(0, Math.min(20, Math.round(Number(input.score) * 100) / 100));
  const payload: Record<string, unknown> = {
    grade_score: clamped,
    grade_max: 20,
    teacher_grade_status: input.decision,
    teacher_verified_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (input.comment !== undefined) {
    payload.teacher_grade_comment = input.comment;
  }
  const { error } = await sb.from("submissions").update(payload).eq("id", input.submissionId);
  if (error) throw error;
}

export async function saveAiGradeForSubmission(input: {
  submissionId: string;
  aiResult: AiGradeResult;
  overwriteFinal?: boolean;
}): Promise<void> {
  const sb = getSupabaseBrowserClient();
  if (!sb) throw new Error("Supabase n'est pas configuré.");
  const payload: Record<string, unknown> = {
    ai_grade_score: input.aiResult.score,
    ai_grade_feedback: input.aiResult.feedback,
    ai_graded_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (input.aiResult.gradeReport) {
    payload.grade_report = input.aiResult.gradeReport;
  }
  if (input.overwriteFinal) {
    payload.grade_score = input.aiResult.score;
    payload.grade_max = 20;
    payload.teacher_grade_status = "pending";
  }
  const { error } = await sb.from("submissions").update(payload).eq("id", input.submissionId);
  if (error) throw error;
}

export interface TeacherGradeRow {
  studentId: string;
  studentName: string;
  className: string;
  sessionId: string | null;
  sessionStatus: SessionStatus | null;
  submissionId: string | null;
  cheated: boolean;
  gradeScore: number | null;
  gradeMax: number;
  aiGradeScore: number | null;
  aiFeedback: string | null;
  teacherGradeStatus: TeacherGradeStatus;
  teacherGradeComment: string | null;
  teacherVerifiedAt: string | null;
  passedTests: number | null;
  totalTests: number | null;
  submittedAt: string | null;
}

export interface TeacherAssignmentGrades {
  assignment: Assignment;
  className: string;
  rows: TeacherGradeRow[];
}

export async function fetchTeacherGradesData(): Promise<TeacherAssignmentGrades[]> {
  const sb = getSupabaseBrowserClient();
  if (!sb) return [];

  try {
    const [{ data: assignments, error }, { data: classes }, { data: students }] = await Promise.all([
      sb.from("assignments").select("*").order("created_at", { ascending: false }),
      sb.from("classes").select("*").order("name"),
      sb.from("profiles").select("*").eq("role", "student").order("full_name"),
    ]);
    if (error) throw error;
    const assignmentList = (assignments ?? []) as Assignment[];
    if (assignmentList.length === 0) return [];

    const assignmentIds = assignmentList.map((a) => a.id);
    const [{ data: sessions }, { data: submissions }] = await Promise.all([
      sb
        .from("exam_sessions")
        .select("*")
        .in("assignment_id", assignmentIds)
        .order("started_at", { ascending: false }),
      sb
        .from("submissions")
        .select("*")
        .in("assignment_id", assignmentIds)
        .order("created_at", { ascending: false }),
    ]);

    const sessionIds = (sessions ?? []).map((s) => s.id as string);
    const { data: tabEvents } =
      sessionIds.length > 0
        ? await sb
            .from("cheat_events")
            .select("session_id")
            .in("session_id", sessionIds)
            .eq("event_type", "tab_hidden")
        : { data: [] as Array<{ session_id: string }> };

    const tabHiddenSessions = new Set((tabEvents ?? []).map((e) => e.session_id));
    const classMap = new Map(((classes ?? []) as ClassRoom[]).map((c) => [c.id, c.name]));
    const studentList = (students ?? []) as Profile[];
    const studentMap = new Map(studentList.map((s) => [s.id, s]));

    const sessionsByKey = new Map<string, ExamSession[]>();
    for (const session of (sessions ?? []) as ExamSession[]) {
      const key = `${session.assignment_id}:${session.student_id}`;
      const list = sessionsByKey.get(key) ?? [];
      list.push(session);
      sessionsByKey.set(key, list);
    }

    const submissionsByKey = new Map<string, Array<Record<string, unknown>>>();
    for (const sub of submissions ?? []) {
      const key = `${sub.assignment_id}:${sub.student_id}`;
      const list = submissionsByKey.get(key) ?? [];
      list.push(sub);
      submissionsByKey.set(key, list);
    }

    return assignmentList.map((assignment) => {
      const classStudents = assignment.class_id
        ? studentList.filter((s) => s.class_id === assignment.class_id)
        : [];
      const participantIds = new Set<string>(classStudents.map((s) => s.id));
      for (const session of (sessions ?? []) as ExamSession[]) {
        if (session.assignment_id === assignment.id) participantIds.add(session.student_id);
      }
      for (const sub of submissions ?? []) {
        if (sub.assignment_id === assignment.id) participantIds.add(sub.student_id as string);
      }

      const rows: TeacherGradeRow[] = [...participantIds]
        .map((studentId) => {
          const profile = studentMap.get(studentId);
          const key = `${assignment.id}:${studentId}`;
          const sList = sessionsByKey.get(key) ?? [];
          const subList = submissionsByKey.get(key) ?? [];

          const pickedSession =
            sList.find((s) => s.status === "terminated") ??
            sList.find((s) => s.status === "submitted") ??
            sList[0] ??
            null;
          const pickedSub =
            subList.find((s) => s.status === "terminated") ??
            subList.find((s) => s.status === "submitted") ??
            subList[0] ??
            null;

          const report = (pickedSub?.grade_report as JavaGradeReport | null) ?? null;
          const cheated = Boolean(
            pickedSession?.status === "terminated" ||
              pickedSub?.status === "terminated" ||
              (pickedSession && tabHiddenSessions.has(pickedSession.id)) ||
              report?.cheatingZero,
          );
          const normalizedGrade = pickedSub
            ? normalizeScoreOutOfTwenty(
                pickedSub.grade_score as number | null | undefined,
                pickedSub.grade_max as number | null | undefined,
              )
            : null;
          const gradeScore = normalizedGrade ?? (cheated ? 0 : null);
          const rawAiGrade = pickedSub
            ? normalizeScoreOutOfTwenty(
                pickedSub.ai_grade_score as number | null | undefined,
                20,
              )
            : null;
          const aiGradeScore = rawAiGrade ?? (cheated ? 0 : gradeScore);
          const teacherGradeStatus =
            (pickedSub?.teacher_grade_status as TeacherGradeStatus | undefined) ?? "pending";
          const sessionStatus: SessionStatus | null = cheated
            ? "terminated"
            : pickedSession?.status ??
              (pickedSub?.status === "submitted" ? "submitted" : null);

          return {
            studentId,
            studentName: profile?.full_name || "Étudiant",
            className:
              (profile?.class_id ? classMap.get(profile.class_id) : undefined) ??
              (assignment.class_id ? classMap.get(assignment.class_id) : undefined) ??
              "—",
            sessionId: pickedSession?.id ?? null,
            sessionStatus,
            submissionId: (pickedSub?.id as string) ?? null,
            cheated,
            gradeScore,
            gradeMax: 20,
            aiGradeScore,
            aiFeedback: (pickedSub?.ai_grade_feedback as string | null) ?? null,
            teacherGradeStatus,
            teacherGradeComment: (pickedSub?.teacher_grade_comment as string | null) ?? null,
            teacherVerifiedAt: (pickedSub?.teacher_verified_at as string | null) ?? null,
            passedTests: report && !report.cheatingZero ? report.passedCount : null,
            totalTests: report && !report.cheatingZero ? report.totalCount : null,
            submittedAt:
              pickedSession?.ended_at ??
              (pickedSub?.updated_at as string | undefined) ??
              pickedSession?.started_at ??
              null,
          };
        })
        .sort((a, b) => a.studentName.localeCompare(b.studentName));

      return {
        assignment,
        className: assignment.class_id ? classMap.get(assignment.class_id) ?? "—" : "Non affecté",
        rows,
      };
    });
  } catch {
    return [];
  }
}


