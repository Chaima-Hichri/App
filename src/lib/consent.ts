import type { CameraPermissionStatus } from "@/types/integrity";

export interface ExamConsent {
  rulesAccepted: boolean;
  cameraConsent: boolean;
  cameraStatus: CameraPermissionStatus;
  alternativeProcedure?: boolean;
  acceptedAt: string;
}

const KEY_PREFIX = "esprit-integrity-consent-";

export function saveConsent(assignmentId: string, consent: ExamConsent): void {
  try {
    window.sessionStorage.setItem(`${KEY_PREFIX}${assignmentId}`, JSON.stringify(consent));
  } catch {
    // sessionStorage may be unavailable (private mode); the exam will re-ask.
  }
}

export function loadConsent(assignmentId: string): ExamConsent | null {
  try {
    const raw = window.sessionStorage.getItem(`${KEY_PREFIX}${assignmentId}`);
    if (!raw) return null;
    return JSON.parse(raw) as ExamConsent;
  } catch {
    return null;
  }
}
