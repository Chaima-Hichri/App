"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CheatEventType, EventSeverity, MonitoringSettings } from "@/types/integrity";
import type { TabMonitoringEvent } from "./useTabMonitoring";

const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.20/wasm";

interface Landmark {
  x: number;
  y: number;
  z: number;
}

interface LandmarkerLike {
  detectForVideo: (video: HTMLVideoElement, timestamp: number) => { faceLandmarks: Landmark[][] };
  close: () => void;
}

export type CameraStatus =
  | "idle"
  | "requesting"
  | "granted"
  | "denied"
  | "unavailable"
  | "stopped";

export interface UseCameraMonitoringOptions {
  enabled: boolean;
  settings: MonitoringSettings;
  onEvent: (event: TabMonitoringEvent) => void;
  onWarning: (message: string, severity: EventSeverity) => void;
}

export interface CameraMonitoringState {
  status: CameraStatus;
  faceCount: number;
  facePresent: boolean;
  gazeAway: boolean;
  alerts: number;
  modelReady: boolean;
  error: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  start: () => Promise<void>;
  stop: () => void;
}

function ratio(value: number, min: number, max: number): number {
  const span = max - min;
  if (Math.abs(span) < 1e-6) return 0.5;
  return (value - min) / span;
}

function isGazeAway(face: Landmark[], video: HTMLVideoElement): boolean {
  if (face.length < 474) return false;
  const leftOuter = face[33];
  const leftInner = face[133];
  const rightInner = face[362];
  const rightOuter = face[263];
  const leftIris = face[468];
  const rightIris = face[473];
  const nose = face[1];

  const leftRatio = ratio(leftIris.x, leftOuter.x, leftInner.x);
  const rightRatio = ratio(rightIris.x, rightInner.x, rightOuter.x);

  const horizontalAway =
    leftRatio < 0.27 || leftRatio > 0.73 || rightRatio < 0.27 || rightRatio > 0.73;

  const eyeMidX = (leftOuter.x + rightOuter.x) / 2;
  const eyeDistance = Math.abs(rightOuter.x - leftOuter.x) || 1e-6;
  const headTurn = (nose.x - eyeMidX) / eyeDistance;
  const headTurned = Math.abs(headTurn) > 0.55;

  const faceCenterX = (leftOuter.x + rightOuter.x + nose.x) / 3;
  const faceOutOfFrame = faceCenterX < 0.18 || faceCenterX > 0.82;

  const videoAspect = video.videoWidth > 0 && video.videoHeight > 0
    ? video.videoWidth / video.videoHeight
    : 4 / 3;
  const verticalAway = videoAspect > 1.4 && (faceCenterX < 0.12 || faceCenterX > 0.88);

  return horizontalAway || headTurned || faceOutOfFrame || verticalAway;
}

export function useCameraMonitoring(options: UseCameraMonitoringOptions): CameraMonitoringState {
  const { enabled, settings } = options;
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [faceCount, setFaceCount] = useState(0);
  const [facePresent, setFacePresent] = useState(false);
  const [gazeAway, setGazeAway] = useState(false);
  const [alerts, setAlerts] = useState(0);
  const [modelReady, setModelReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const landmarkerRef = useRef<LandmarkerLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  const lastVideoTimeRef = useRef(-1);

  const faceMissingSinceRef = useRef<number | null>(null);
  const faceMissingEmittedRef = useRef(false);
  const gazeAwaySinceRef = useRef<number | null>(null);
  const gazeEmittedRef = useRef(false);
  const multiFaceLastRef = useRef(0);
  const facePresentRef = useRef(false);
  const faceCountRef = useRef(0);
  const gazeAwayRef = useRef(false);

  const enabledRef = useRef(enabled);
  const settingsRef = useRef(settings);
  const onEventRef = useRef(options.onEvent);
  const onWarningRef = useRef(options.onWarning);
  enabledRef.current = enabled;
  settingsRef.current = settings;
  onEventRef.current = options.onEvent;
  onWarningRef.current = options.onWarning;

  const emit = useCallback(
    (
      type: CheatEventType,
      severity: EventSeverity,
      description: string,
      confidence: number,
      metadata?: Record<string, unknown>,
    ) => {
      if (!enabledRef.current) return;
      onEventRef.current({ type, severity, description, confidence, metadata });
      if (severity === "suspicious" || severity === "critical") {
        onWarningRef.current(description, severity);
      }
    },
    [],
  );

  const stop = useCallback(() => {
    startedRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const landmarker = landmarkerRef.current;
    landmarkerRef.current = null;
    if (landmarker) {
      try {
        landmarker.close();
      } catch {
        // ignore close errors
      }
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    lastVideoTimeRef.current = -1;
    faceMissingSinceRef.current = null;
    gazeAwaySinceRef.current = null;
    setStatus((previous) =>
      previous === "denied" || previous === "unavailable" ? previous : "stopped",
    );
    setFacePresent(false);
    setFaceCount(0);
    setGazeAway(false);
    setModelReady(false);
  }, []);

  const processFrame = useCallback(
    (faces: Landmark[][], video: HTMLVideoElement) => {
      const nowMs = Date.now();
      const currentSettings = settingsRef.current;

      const nextFaceCount = faces.length;
      if (nextFaceCount !== faceCountRef.current) {
        faceCountRef.current = nextFaceCount;
        setFaceCount(nextFaceCount);
      }

      if (faces.length === 0) {
        if (faceMissingSinceRef.current === null) faceMissingSinceRef.current = nowMs;
        if (facePresentRef.current) {
          facePresentRef.current = false;
          setFacePresent(false);
        }
        const elapsed = (nowMs - faceMissingSinceRef.current) / 1000;
        if (
          elapsed >= currentSettings.face_missing_tolerance_seconds &&
          !faceMissingEmittedRef.current
        ) {
          faceMissingEmittedRef.current = true;
          emit(
            "face_missing",
            "suspicious",
            `Visage non détecté pendant ${Math.round(elapsed)} secondes.`,
            0.7,
            { duration_seconds: Math.round(elapsed) },
          );
          setAlerts((value) => value + 1);
        }
        if (gazeAwayRef.current) {
          gazeAwayRef.current = false;
          setGazeAway(false);
        }
        gazeAwaySinceRef.current = null;
        gazeEmittedRef.current = false;
        return;
      }

      if (!facePresentRef.current) {
        facePresentRef.current = true;
        setFacePresent(true);
      }
      if (faceMissingEmittedRef.current) {
        faceMissingEmittedRef.current = false;
        emit("face_returned", "info", "Visage à nouveau détecté.", 0.7);
      }
      faceMissingSinceRef.current = null;

      if (nextFaceCount >= 2 && nowMs - multiFaceLastRef.current > 10000) {
        multiFaceLastRef.current = nowMs;
        emit(
          "multiple_faces",
          "critical",
          `${nextFaceCount} visages détectés dans le champ de la caméra.`,
          0.8,
          { faces: nextFaceCount },
        );
        setAlerts((value) => value + 1);
      }

      if (!currentSettings.gaze_detection_enabled) return;

      const away = isGazeAway(faces[0], video);
      if (away !== gazeAwayRef.current) {
        gazeAwayRef.current = away;
        setGazeAway(away);
      }

      if (away) {
        if (gazeAwaySinceRef.current === null) gazeAwaySinceRef.current = nowMs;
        const elapsed = (nowMs - gazeAwaySinceRef.current) / 1000;
        if (
          elapsed >= currentSettings.gaze_alert_duration &&
          !gazeEmittedRef.current
        ) {
          gazeEmittedRef.current = true;
          emit(
            "gaze_off_screen",
            "suspicious",
            `Regard prolongé hors de la zone de travail (${Math.round(elapsed)} s).`,
            0.55,
            { duration_seconds: Math.round(elapsed) },
          );
          setAlerts((value) => value + 1);
        }
      } else {
        if (gazeEmittedRef.current) {
          gazeEmittedRef.current = false;
          emit("gaze_returned", "info", "Regard revenu vers l'écran.", 0.55);
        }
        gazeAwaySinceRef.current = null;
      }
    },
    [emit],
  );

  const start = useCallback(async () => {
    if (startedRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStatus("unavailable");
      setError("La caméra n'est pas disponible sur cet appareil.");
      return;
    }

    startedRef.current = true;
    setStatus("requesting");
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      if (!startedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setStatus("granted");
      emit("camera_on", "info", "Caméra activée après consentement explicite.", 0.99);

      const handleCameraOff = () => {
        if (!startedRef.current) return;
        emit(
          "camera_off",
          "critical",
          "La caméra a été désactivée pendant l'examen.",
          0.9,
        );
        setAlerts((value) => value + 1);
        setStatus("unavailable");
        setError("La caméra a été désactivée. La surveillance visuelle est interrompue.");
        stop();
      };
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener("ended", handleCameraOff);
        track.addEventListener("mute", handleCameraOff);
      });

      try {
        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(WASM_PATH);
        const options = {
          runningMode: "VIDEO" as const,
          numFaces: 2,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        };
        let landmarker;
        try {
          landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
            ...options,
            baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
          });
        } catch {
          landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
            ...options,
            baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
          });
        }
        if (!startedRef.current) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker as unknown as LandmarkerLike;
        setModelReady(true);

        const loop = () => {
          const video = videoRef.current;
          const activeLandmarker = landmarkerRef.current;
          if (!video || !activeLandmarker || !startedRef.current) return;
          if (video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = video.currentTime;
            try {
              const result = activeLandmarker.detectForVideo(video, performance.now());
              processFrame(result.faceLandmarks ?? [], video);
            } catch {
              // A single failed frame should not interrupt monitoring.
            }
          }
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
      } catch {
        setModelReady(false);
        setError(
          "Détection faciale indisponible : le modèle MediaPipe n'a pas pu être chargé. L'aperçu caméra reste actif, aucune alerte visuelle n'est générée.",
        );
      }
    } catch (cause) {
      startedRef.current = false;
      const name = (cause as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        setStatus("denied");
        setError(
          "Accès à la caméra refusé. La caméra est obligatoire : autorisez l'accès puis rechargez la page.",
        );
        emit(
          "camera_permission_denied",
          "warning",
          "L'étudiant a refusé l'accès à la caméra (caméra obligatoire).",
          0.99,
        );
      } else {
        setStatus("unavailable");
        setError("Impossible d'accéder à la caméra. Vérifiez votre matériel caméra pour continuer.");
      }
    }
  }, [emit, processFrame, stop]);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    status,
    faceCount,
    facePresent,
    gazeAway,
    alerts,
    modelReady,
    error,
    videoRef,
    start,
    stop,
  };
}
