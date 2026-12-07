"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { tabSwitchSeverity } from "@/lib/analysis/risk";
import type { CheatEventType, EventSeverity, MonitoringSettings } from "@/types/integrity";

export const TAB_LEAVE_WARNING =
  "Tricherie détectée : vous avez quitté l'onglet de l'examen. La session est interrompue et la note 0 / 20 est attribuée.";

export interface TabMonitoringEvent {
  type: CheatEventType;
  severity: EventSeverity;
  description: string;
  metadata?: Record<string, unknown>;
  confidence: number;
}

export interface UseTabMonitoringOptions {
  enabled: boolean;
  settings: MonitoringSettings;
  onEvent: (event: TabMonitoringEvent) => void;
  onWarning: (message: string, severity: EventSeverity) => void;
  onTabCheat?: () => void;
}

export interface TabMonitoringState {
  tabSwitches: number;
  awaySeconds: number;
  isAway: boolean;
  reset: () => void;
}

export function useTabMonitoring(options: UseTabMonitoringOptions): TabMonitoringState {
  const { enabled, settings } = options;
  const [tabSwitches, setTabSwitches] = useState(0);
  const [awaySeconds, setAwaySeconds] = useState(0);
  const [isAway, setIsAway] = useState(false);

  const countRef = useRef(0);
  const awayStartRef = useRef<number | null>(null);
  const awayKindRef = useRef<"tab" | "blur" | null>(null);

  const settingsRef = useRef(settings);
  const onEventRef = useRef(options.onEvent);
  const onWarningRef = useRef(options.onWarning);
  const onTabCheatRef = useRef(options.onTabCheat);
  settingsRef.current = settings;
  onEventRef.current = options.onEvent;
  onWarningRef.current = options.onWarning;
  onTabCheatRef.current = options.onTabCheat;

  const reset = useCallback(() => {
    countRef.current = 0;
    awayStartRef.current = null;
    awayKindRef.current = null;
    setTabSwitches(0);
    setAwaySeconds(0);
    setIsAway(false);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const emitTabHidden = () => {
      const next = countRef.current + 1;
      countRef.current = next;
      setTabSwitches(next);
      const severity = tabSwitchSeverity(next, settingsRef.current);
      onEventRef.current({
        type: "tab_hidden",
        severity,
        description:
          "Changement d'onglet détecté — triche avérée, session interrompue et note 0 / 20 attribuée.",
        confidence: 1,
        metadata: { switch_count: next, cheat_detected: true, auto_zero: true },
      });
      onWarningRef.current(TAB_LEAVE_WARNING, severity);
      onTabCheatRef.current?.();
    };

    const beginAway = (kind: "tab" | "blur") => {
      if (awayStartRef.current !== null) {
        if (kind === "tab" && awayKindRef.current !== "tab") {
          awayKindRef.current = "tab";
          emitTabHidden();
        }
        return;
      }
      awayStartRef.current = Date.now();
      awayKindRef.current = kind;
      setIsAway(true);
      if (kind === "tab") {
        emitTabHidden();
      } else {
        onEventRef.current({
          type: "window_blur",
          severity: "warning",
          description: "La fenêtre du navigateur a perdu le focus.",
          confidence: 0.9,
        });
        onWarningRef.current(TAB_LEAVE_WARNING, "warning");
      }
    };

    const endAway = () => {
      if (awayStartRef.current === null) return;
      const durationSeconds = Math.max(0, Math.round((Date.now() - awayStartRef.current) / 1000));
      const kind = awayKindRef.current;
      awayStartRef.current = null;
      awayKindRef.current = null;
      setAwaySeconds((previous) => previous + durationSeconds);
      setIsAway(false);

      if (kind === "tab") {
        onEventRef.current({
          type: "tab_visible",
          severity: "info",
          description: "Retour sur la page de l'examen.",
          confidence: 0.95,
          metadata: { away_seconds: durationSeconds },
        });
        const severity = tabSwitchSeverity(countRef.current, settingsRef.current);
        if (severity !== "info") {
          onWarningRef.current(
            `Retour détecté. ${countRef.current} changement(s) d'onglet enregistré(s).`,
            severity,
          );
        }
      } else {
        onEventRef.current({
          type: "window_focus",
          severity: "info",
          description: "La fenêtre du navigateur a repris le focus.",
          confidence: 0.9,
          metadata: { away_seconds: durationSeconds },
        });
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") beginAway("tab");
      else endAway();
    };

    const handleBlur = () => {
      if (document.visibilityState === "hidden") return;
      beginAway("blur");
    };

    const handleFocus = () => {
      if (document.visibilityState === "hidden") return;
      endAway();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, [enabled]);

  return { tabSwitches, awaySeconds, isAway, reset };
}
