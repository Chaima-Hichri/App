export type UserRole = "student" | "teacher";
export type AssignmentType = "exam" | "td" | "project";
export type SessionStatus = "in_progress" | "submitted" | "terminated";
export type CameraPermissionStatus = "granted" | "denied" | "unavailable" | "not_requested";
export type RiskLevel = "low" | "medium" | "high";
export type ReviewStatus = "pending" | "reviewed" | "cleared" | "needs_followup";
export type TeacherGradeStatus = "pending" | "accepted" | "modified";
export type CodeLanguage = "java" | "c" | "cpp" | "python" | "javascript";
export type EventSeverity = "info" | "warning" | "suspicious" | "critical";

export type CheatEventType =
  | "tab_hidden"
  | "tab_visible"
  | "window_blur"
  | "window_focus"
  | "camera_on"
  | "camera_off"
  | "camera_permission_denied"
  | "face_missing"
  | "face_returned"
  | "multiple_faces"
  | "gaze_off_screen"
  | "gaze_returned"
  | "fullscreen_exit"
  | "code_paste"
  | "code_version"
  | "compilation"
  | "submission";

export interface MonitoringSettings {
  id?: string;
  assignment_id: string;
  tab_monitoring_enabled: boolean;
  camera_monitoring_enabled: boolean;
  gaze_detection_enabled: boolean;
  ai_analysis_enabled: boolean;
  similarity_detection_enabled: boolean;
  max_tab_switches: number;
  tab_warning_threshold: number;
  tab_suspicious_threshold: number;
  tab_critical_threshold: number;
  gaze_alert_duration: number;
  face_missing_tolerance_seconds: number;
  camera_alert_threshold: number;
  similarity_alert_threshold: number;
  ai_suspicion_threshold: number;
  retention_days: number;
}

export const DEFAULT_SETTINGS: Omit<MonitoringSettings, "assignment_id"> = {
  tab_monitoring_enabled: true,
  camera_monitoring_enabled: true,
  gaze_detection_enabled: true,
  ai_analysis_enabled: true,
  similarity_detection_enabled: true,
  max_tab_switches: 5,
  tab_warning_threshold: 1,
  tab_suspicious_threshold: 3,
  tab_critical_threshold: 5,
  gaze_alert_duration: 8,
  face_missing_tolerance_seconds: 5,
  camera_alert_threshold: 5,
  similarity_alert_threshold: 0.8,
  ai_suspicion_threshold: 70,
  retention_days: 180,
};

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  class_id: string | null;
  created_at?: string;
}

export interface ClassRoom {
  id: string;
  name: string;
  teacher_id: string;
  created_at?: string;
}

export interface ProjectFile {
  path: string;
  content: string;
  editable: boolean;
}

export type JavaMatchMode = "contains" | "exact" | "lines" | "regex" | "compile_only";

export interface JavaTestCase {
  id: string;
  name: string;
  mainClass: string;
  expectedOutput: string;
  matchMode: JavaMatchMode;
  stdin?: string;
  points: number;
  testCode?: string;
  requiredPatterns?: string[];
  forbidTodo?: boolean;
}

export interface JavaTestResult {
  testId: string;
  name: string;
  mainClass: string;
  passed: boolean;
  pointsEarned: number;
  pointsMax: number;
  actualOutput: string;
  expectedOutput: string;
  error?: string;
  durationMs: number;
}

export interface JavaGradeReport {
  compiled: boolean;
  compileOutput: string;
  score: number;
  maxScore: number;
  rawScore?: number;
  rawMaxScore?: number;
  cheatingZero?: boolean;
  cheatReason?: string;
  passedCount: number;
  totalCount: number;
  results: JavaTestResult[];
  mode: "jdk" | "remote" | "local";
}

export interface Assignment {
  id: string;
  title: string;
  description: string;
  type: AssignmentType;
  class_id: string | null;
  teacher_id: string;
  language: CodeLanguage;
  starts_at: string | null;
  ends_at: string | null;
  duration_minutes: number;
  project_files?: ProjectFile[];
  test_cases?: JavaTestCase[];
  grades_published?: boolean;
  grades_published_at?: string | null;
  created_at?: string;
}

export interface ExamSession {
  id: string;
  student_id: string;
  assignment_id: string;
  started_at: string;
  ended_at: string | null;
  status: SessionStatus;
  camera_permission: CameraPermissionStatus;
  created_at?: string;
}

export interface CheatEvent {
  id: string;
  session_id: string;
  student_id: string;
  event_type: CheatEventType;
  severity: EventSeverity;
  event_description: string;
  event_timestamp: string;
  metadata: Record<string, unknown>;
  confidence: number;
  created_at?: string;
}

export interface CodeSimilarityReport {
  id: string;
  submission_id: string;
  compared_submission_id: string;
  similarity_score: number;
  analysis_details: {
    compared_student_name?: string;
    token_similarity?: number;
    normalized_similarity?: number;
    ast_similarity?: number;
    shared_fragments?: string[];
    notes?: string;
  };
  created_at: string;
}

export interface AiDetectionReport {
  id: string;
  submission_id: string;
  suspicion_score: number;
  indicators: Array<{
    code: string;
    label: string;
    detail: string;
    weight: number;
  }>;
  analysis_details: {
    comment_density?: number;
    identifier_entropy?: number;
    structural_regularity?: number;
    notes?: string;
  };
  created_at: string;
}

export interface ExamIntegrityReport {
  id: string;
  session_id: string;
  student_id: string;
  risk_level: RiskLevel;
  risk_score: number;
  total_tab_switches: number;
  total_away_seconds: number;
  total_camera_alerts: number;
  total_similarity_alerts: number;
  total_ai_alerts: number;
  teacher_review_status: ReviewStatus;
  teacher_comment: string | null;
  created_at: string;
  updated_at?: string;
}

export interface MonitoringEvent {
  id: string;
  type: CheatEventType;
  severity: EventSeverity;
  description: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
  confidence: number;
}

export interface SessionDetail {
  session: ExamSession;
  student: Profile;
  assignment: Assignment;
  className: string;
  events: CheatEvent[];
  similarityReports: CodeSimilarityReport[];
  aiReport: AiDetectionReport | null;
  integrity: ExamIntegrityReport;
  behavior: BehaviorSummary;
  submissionCode?: string;
  submissionFiles?: Record<string, string>;
  submissionGrade?: {
    submissionId?: string;
    score: number | null;
    maxScore: number;
    aiScore: number | null;
    aiFeedback: string | null;
    aiGradedAt: string | null;
    teacherGradeStatus: TeacherGradeStatus;
    teacherGradeComment: string | null;
    teacherVerifiedAt: string | null;
    report: JavaGradeReport | null;
  } | null;
}

export interface BehaviorSummary {
  startedAt: string;
  endedAt?: string;
  perExerciseSeconds: Record<string, number>;
  compilations: number;
  submissions: number;
  codeChanges: number;
  tabSwitches: number;
  awaySeconds: number;
  cameraAlerts: number;
  versions: number;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  reasons: string[];
}

export interface StudentMonitoringRow {
  sessionId: string;
  sessionStatus: SessionStatus;
  studentId: string;
  studentName: string;
  className: string;
  assignmentId: string;
  assignmentTitle: string;
  assignmentType: AssignmentType;
  gradesPublished: boolean;
  gradeScore: number | null;
  gradeMax: number;
  aiGradeScore: number | null;
  teacherGradeStatus: TeacherGradeStatus;
  tabSwitches: number;
  awaySeconds: number;
  cameraAlerts: number;
  multipleFaceEvents: number;
  similarityScore: number;
  aiSuspicionScore: number;
  riskLevel: RiskLevel;
  riskScore: number;
  reviewStatus: ReviewStatus;
  startedAt: string;
  endedAt: string | null;
}
