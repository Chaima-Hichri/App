// Supabase Edge Function: analyze-code
// Computes code similarity against the cohort, AI-generation indicators and the
// aggregated integrity report for a submission. Runs with the service role.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  analyzeAiIndicators,
  assessRisk,
  compareCode,
  tokenize,
  type CodeLanguage,
  type Settings,
} from "../_shared/analysis.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_SETTINGS: Settings = {
  tab_warning_threshold: 1,
  tab_suspicious_threshold: 3,
  tab_critical_threshold: 5,
  similarity_alert_threshold: 0.8,
  ai_suspicion_threshold: 70,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !serviceKey || !anonKey) {
      return json({ error: "Missing Supabase environment variables" }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const admin = createClient(supabaseUrl, serviceKey);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData.user) return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const submissionId = body?.submission_id as string | undefined;
    if (!submissionId) return json({ error: "submission_id is required" }, 400);

    const { data: submission, error: submissionError } = await admin
      .from("submissions")
      .select("id, assignment_id, student_id, language, code")
      .eq("id", submissionId)
      .single();
    if (submissionError || !submission) return json({ error: "Submission not found" }, 404);

    const { data: assignment } = await admin
      .from("assignments")
      .select("id, teacher_id")
      .eq("id", submission.assignment_id)
      .single();
    if (!assignment) return json({ error: "Assignment not found" }, 404);

    const isOwner = submission.student_id === userData.user.id;
    const isTeacher = assignment.teacher_id === userData.user.id;
    if (!isOwner && !isTeacher) return json({ error: "Forbidden" }, 403);

    const { data: monitoring } = await admin
      .from("exam_monitoring_settings")
      .select("*")
      .eq("assignment_id", assignment.id)
      .maybeSingle();

    const settings: Settings = {
      tab_warning_threshold: monitoring?.tab_warning_threshold ?? DEFAULT_SETTINGS.tab_warning_threshold,
      tab_suspicious_threshold: monitoring?.tab_suspicious_threshold ?? DEFAULT_SETTINGS.tab_suspicious_threshold,
      tab_critical_threshold: monitoring?.tab_critical_threshold ?? DEFAULT_SETTINGS.tab_critical_threshold,
      similarity_alert_threshold: Number(monitoring?.similarity_alert_threshold ?? DEFAULT_SETTINGS.similarity_alert_threshold),
      ai_suspicion_threshold: Number(monitoring?.ai_suspicion_threshold ?? DEFAULT_SETTINGS.ai_suspicion_threshold),
    };

    const language = submission.language as CodeLanguage;
    let maxSimilarity = 0;
    let comparedStudentName: string | undefined;

    if (monitoring?.similarity_detection_enabled !== false) {
      const { data: cohort } = await admin
        .from("submissions")
        .select("id, student_id, code, language")
        .eq("assignment_id", submission.assignment_id)
        .neq("id", submission.id)
        .limit(100);

      const candidates = (cohort ?? []).filter((candidate) => candidate.language === language);
      const studentIds = [...new Set(candidates.map((candidate) => candidate.student_id))];
      const { data: profiles } = studentIds.length > 0
        ? await admin.from("profiles").select("id, full_name").in("id", studentIds)
        : { data: [] as Array<{ id: string; full_name: string }> };
      const nameMap = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name]));

      const comparisons = candidates
        .map((candidate) => ({
          candidate,
          result: compareCode(submission.code, candidate.code, language),
        }))
        .sort((a, b) => b.result.overallSimilarity - a.result.overallSimilarity)
        .slice(0, 10);

      await admin.from("code_similarity_reports").delete().eq("submission_id", submission.id);

      if (comparisons.length > 0) {
        const rows = comparisons.map(({ candidate, result }) => ({
          submission_id: submission.id,
          compared_submission_id: candidate.id,
          similarity_score: result.overallSimilarity,
          analysis_details: {
            compared_student_name: nameMap.get(candidate.student_id) ?? "Étudiant",
            token_similarity: result.tokenSimilarity,
            normalized_similarity: result.normalizedSimilarity,
            ast_similarity: result.structuralSimilarity,
            shared_fragments: result.sharedFragments,
            method: result.method,
            confidence: result.confidence,
            notes:
              "Similarité indicative. Vérifier les consignes, le code de départ et les binômes autorisés avant toute conclusion.",
          },
        }));
        await admin.from("code_similarity_reports").insert(rows);
        maxSimilarity = comparisons[0].result.overallSimilarity;
        comparedStudentName = nameMap.get(comparisons[0].candidate.student_id);
      }
    }

    let aiSuspicionScore = 0;
    let aiIndicators: Array<{ label: string; detail: string }> = [];

    if (monitoring?.ai_analysis_enabled !== false) {
      const analysis = analyzeAiIndicators(submission.code, language);

      const { data: history } = await admin
        .from("submissions")
        .select("code, language")
        .eq("student_id", submission.student_id)
        .neq("id", submission.id)
        .limit(10);
      const sameLanguageHistory = (history ?? []).filter(
        (previous) => previous.language === language && previous.code?.trim().length > 0,
      );
      if (sameLanguageHistory.length >= 2) {
        const currentTokens = tokenize(submission.code, language).length;
        const averageTokens =
          sameLanguageHistory.reduce(
            (sum, previous) => sum + tokenize(previous.code, language).length,
            0,
          ) / sameLanguageHistory.length;
        if (currentTokens > Math.max(80, averageTokens * 1.8)) {
          analysis.indicators.push({
            code: "level_deviation",
            label: "Écart avec le niveau habituel",
            detail: `${currentTokens} tokens contre ${Math.round(averageTokens)} en moyenne sur ${sameLanguageHistory.length} soumissions précédentes.`,
            weight: 10,
          });
          analysis.suspicionScore = Math.min(100, analysis.suspicionScore + 10);
        }
      }

      aiSuspicionScore = analysis.suspicionScore;
      aiIndicators = analysis.indicators.map((indicator) => ({
        label: indicator.label,
        detail: indicator.detail,
      }));

      await admin.from("ai_detection_reports").delete().eq("submission_id", submission.id);
      await admin.from("ai_detection_reports").insert({
        submission_id: submission.id,
        suspicion_score: analysis.suspicionScore,
        indicators: analysis.indicators,
        analysis_details: analysis.details,
      });
    }

    const { data: session } = await admin
      .from("exam_sessions")
      .select("id, student_id")
      .eq("student_id", submission.student_id)
      .eq("assignment_id", submission.assignment_id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (session) {
      const { data: events } = await admin
        .from("cheat_events")
        .select("event_type, metadata")
        .eq("session_id", session.id);

      const eventList = events ?? [];
      const tabSwitches = eventList.filter((event) => event.event_type === "tab_hidden").length;
      const awaySeconds = eventList
        .filter((event) => event.event_type === "tab_visible" || event.event_type === "window_focus")
        .reduce((sum, event) => sum + Number((event.metadata as Record<string, unknown>)?.away_seconds ?? 0), 0);
      const cameraAlerts = eventList.filter((event) =>
        ["face_missing", "gaze_off_screen", "multiple_faces", "camera_off"].includes(event.event_type),
      ).length;
      const multipleFaceEvents = eventList.filter((event) => event.event_type === "multiple_faces").length;

      const risk = assessRisk({
        tabSwitches,
        awaySeconds,
        cameraAlerts,
        multipleFaceEvents,
        similarityScore: maxSimilarity,
        aiSuspicionScore,
        settings,
      });

      await admin.from("exam_integrity_reports").upsert(
        {
          session_id: session.id,
          student_id: session.student_id,
          risk_level: risk.level,
          risk_score: risk.score,
          total_tab_switches: tabSwitches,
          total_away_seconds: awaySeconds,
          total_camera_alerts: cameraAlerts,
          total_similarity_alerts: maxSimilarity >= settings.similarity_alert_threshold ? 1 : 0,
          total_ai_alerts: aiSuspicionScore >= settings.ai_suspicion_threshold ? 1 : 0,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "session_id" },
      );
    }

    return json({
      similarityScore: maxSimilarity,
      comparedStudentName,
      aiSuspicionScore,
      indicators: aiIndicators.map((indicator) => `${indicator.label} — ${indicator.detail}`),
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
