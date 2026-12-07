"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface CodeBehavior {
  startedAt: string;
  endedAt?: string;
  perExerciseSeconds: Record<string, number>;
  compilations: number;
  submissions: number;
  codeChanges: number;
  versions: number;
}

export interface UseBehaviorTrackingResult {
  behavior: CodeBehavior;
  setActiveExercise: (exerciseId: string) => void;
  trackCodeChange: () => void;
  trackVersion: () => void;
  trackCompile: () => void;
  trackSubmission: () => void;
  end: () => void;
  reset: () => void;
}

export function useBehaviorTracking(initialExerciseId?: string): UseBehaviorTrackingResult {
  const startedAtRef = useRef(new Date().toISOString());
  const activeExerciseRef = useRef<string | null>(initialExerciseId ?? null);
  const activeSinceRef = useRef<number>(Date.now());
  const perExerciseRef = useRef<Record<string, number>>({});
  const compilationsRef = useRef(0);
  const submissionsRef = useRef(0);
  const codeChangesRef = useRef(0);
  const versionsRef = useRef(0);
  const endedAtRef = useRef<string | undefined>(undefined);

  const [behavior, setBehavior] = useState<CodeBehavior>({
    startedAt: startedAtRef.current,
    perExerciseSeconds: {},
    compilations: 0,
    submissions: 0,
    codeChanges: 0,
    versions: 0,
  });

  const flushActive = useCallback(() => {
    const active = activeExerciseRef.current;
    if (!active) return;
    const elapsed = Math.max(0, Math.round((Date.now() - activeSinceRef.current) / 1000));
    perExerciseRef.current[active] = (perExerciseRef.current[active] ?? 0) + elapsed;
    activeSinceRef.current = Date.now();
  }, []);

  const snapshot = useCallback(() => {
    const active = activeExerciseRef.current;
    const perExercise = { ...perExerciseRef.current };
    if (active) {
      const elapsed = Math.max(0, Math.round((Date.now() - activeSinceRef.current) / 1000));
      perExercise[active] = (perExercise[active] ?? 0) + elapsed;
    }
    setBehavior({
      startedAt: startedAtRef.current,
      endedAt: endedAtRef.current,
      perExerciseSeconds: perExercise,
      compilations: compilationsRef.current,
      submissions: submissionsRef.current,
      codeChanges: codeChangesRef.current,
      versions: versionsRef.current,
    });
  }, []);

  useEffect(() => {
    const interval = window.setInterval(snapshot, 5000);
    return () => window.clearInterval(interval);
  }, [snapshot]);

  const setActiveExercise = useCallback(
    (exerciseId: string) => {
      if (activeExerciseRef.current === exerciseId) return;
      flushActive();
      activeExerciseRef.current = exerciseId;
      activeSinceRef.current = Date.now();
      snapshot();
    },
    [flushActive, snapshot],
  );

  const trackCodeChange = useCallback(() => {
    codeChangesRef.current += 1;
    snapshot();
  }, [snapshot]);

  const trackVersion = useCallback(() => {
    versionsRef.current += 1;
    snapshot();
  }, [snapshot]);

  const trackCompile = useCallback(() => {
    compilationsRef.current += 1;
    snapshot();
  }, [snapshot]);

  const trackSubmission = useCallback(() => {
    submissionsRef.current += 1;
    snapshot();
  }, [snapshot]);

  const end = useCallback(() => {
    flushActive();
    endedAtRef.current = new Date().toISOString();
    snapshot();
  }, [flushActive, snapshot]);

  const reset = useCallback(() => {
    startedAtRef.current = new Date().toISOString();
    activeSinceRef.current = Date.now();
    perExerciseRef.current = {};
    compilationsRef.current = 0;
    submissionsRef.current = 0;
    codeChangesRef.current = 0;
    versionsRef.current = 0;
    endedAtRef.current = undefined;
    snapshot();
  }, [snapshot]);

  return {
    behavior,
    setActiveExercise,
    trackCodeChange,
    trackVersion,
    trackCompile,
    trackSubmission,
    end,
    reset,
  };
}
