"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { recordCheatEvent } from "@/lib/data";
import type {
  CheatEventType,
  EventSeverity,
  MonitoringEvent,
  MonitoringSettings,
} from "@/types/integrity";
import { useCameraMonitoring } from "./useCameraMonitoring";
import { useTabMonitoring, type TabMonitoringEvent } from "./useTabMonitoring";

export interface ExamMonitoringOptions {
  sessionId: string | null;
  studentId: string | null;
  settings: MonitoringSettings;
  active: boolean;
  onTabCheat?: () => void;
}

export interface MonitoringWarning {
  message: string;
  severity: EventSeverity;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function useExamMonitoring(options: ExamMonitoringOptions) {
  const { sessionId, studentId, settings, active, onTabCheat } = options;
  const [events, setEvents] = useState<MonitoringEvent[]>([]);
  const [warning, setWarning] = useState<MonitoringWarning | null>(null);
  const warningTimerRef = useRef<number | null>(null);
  const sessionRef = useRef(sessionId);
  const studentRef = useRef(studentId);
  sessionRef.current = sessionId;
  studentRef.current = studentId;

  const dismissWarning = useCallback(() => {
    setWarning(null);
    if (warningTimerRef.current !== null) {
      window.clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }
  }, []);

  const showWarning = useCallback((message: string, severity: EventSeverity) => {
    setWarning({ message, severity });
    if (warningTimerRef.current !== null) window.clearTimeout(warningTimerRef.current);
    warningTimerRef.current = window.setTimeout(() => {
      setWarning(null);
      warningTimerRef.current = null;
    }, 10000);
  }, []);

  const addEvent = useCallback(
    (input: TabMonitoringEvent & { timestamp?: string }) => {
      const timestamp = input.timestamp ?? new Date().toISOString();
      const event: MonitoringEvent = {
        id: makeId(),
        type: input.type,
        severity: input.severity,
        description: input.description,
        timestamp,
        metadata: input.metadata,
        confidence: input.confidence,
      };
      setEvents((previous) => [...previous, event]);

      const currentSession = sessionRef.current;
      const currentStudent = studentRef.current;
      if (currentSession && currentStudent && !currentSession.startsWith("local-")) {
        void recordCheatEvent({
          sessionId: currentSession,
          studentId: currentStudent,
          eventType: input.type,
          severity: input.severity,
          description: input.description,
          timestamp,
          metadata: input.metadata,
          confidence: input.confidence,
        });
      }
    },
    [],
  );

  const recordEvent = useCallback(
    (
      type: CheatEventType,
      severity: EventSeverity,
      description: string,
      metadata?: Record<string, unknown>,
    ) => {
      addEvent({ type, severity, description, metadata, confidence: 0.99 });
    },
    [addEvent],
  );

  const tab = useTabMonitoring({
    enabled: active && settings.tab_monitoring_enabled,
    settings,
    onEvent: addEvent,
    onWarning: showWarning,
    onTabCheat,
  });

  const camera = useCameraMonitoring({
    enabled: active && settings.camera_monitoring_enabled,
    settings,
    onEvent: addEvent,
    onWarning: showWarning,
  });

  const clearEvents = useCallback(() => setEvents([]), []);

  useEffect(() => {
    return () => {
      if (warningTimerRef.current !== null) window.clearTimeout(warningTimerRef.current);
    };
  }, []);

  return {
    events,
    warning,
    dismissWarning,
    showWarning,
    recordEvent,
    clearEvents,
    tab,
    camera,
  };
}
