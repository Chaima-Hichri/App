"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, Video } from "lucide-react";
import type { CameraPermissionStatus } from "@/types/integrity";

interface CameraConsentPreviewProps {
  onStatusChange: (status: CameraPermissionStatus) => void;
}

export function CameraConsentPreview({ onStatusChange }: CameraConsentPreviewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraPermissionStatus | "requesting">("not_requested");
  const [error, setError] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    return () => stopStream();
  }, [stopStream]);

  const request = async () => {
    setStatus("requesting");
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("unavailable");
      onStatusChange("unavailable");
      setError("La caméra n'est pas disponible sur cet appareil.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setStatus("granted");
      onStatusChange("granted");
    } catch (cause) {
      const name = (cause as DOMException)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        setStatus("denied");
        onStatusChange("denied");
        setError(
          "Accès refusé. Veuillez autoriser la caméra dans les paramètres de votre navigateur puis réessayer.",
        );
      } else {
        setStatus("unavailable");
        onStatusChange("unavailable");
        setError("Caméra indisponible. Connectez ou activez une caméra puis réessayez.");
      }
    }
  };

  const disable = () => {
    stopStream();
    setStatus("not_requested");
    onStatusChange("not_requested");
  };

  return (
    <div className="rounded-xl border border-[#e4e4e7] bg-[#f7f7f8] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Camera className="h-4 w-4 text-esprit-ink" />
          Aperçu de la caméra
        </div>
        {status === "granted" && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
            <span className="recording-dot h-1.5 w-1.5 rounded-full bg-red-500" />
            Caméra active
          </span>
        )}
      </div>

      <div className="relative mt-3 aspect-video overflow-hidden rounded-lg border border-[#e4e4e7] bg-black">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover ${status === "granted" ? "opacity-100" : "opacity-0"}`}
        />
        {status !== "granted" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            {status === "requesting" ? (
              <Loader2 className="h-7 w-7 animate-spin text-[#6b7280]" />
            ) : status === "denied" || status === "unavailable" ? (
              <CameraOff className="h-7 w-7 text-[#6b7280]" />
            ) : (
              <Video className="h-7 w-7 text-[#6b7280]" />
            )}
            <p className="text-xs text-[#6b7280]">
              {status === "denied" || status === "unavailable"
                ? "Aucun flux caméra. L'activation de la caméra est obligatoire pour continuer."
                : "L'aperçu s'affichera après votre autorisation."}
            </p>
          </div>
        )}
      </div>

      {error && <p className="mt-3 text-xs text-amber-700">{error}</p>}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {status === "granted" ? (
          <button type="button" className="btn btn-secondary w-full sm:w-auto" onClick={disable}>
            <CameraOff className="h-4 w-4" />
            Désactiver l&apos;aperçu
          </button>
        ) : (
          <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={request}>
            <Camera className="h-4 w-4" />
            Demander l&apos;accès à la caméra
          </button>
        )}
        <p className="text-[11px] text-[#6b7280]">
          Le flux est traité localement dans votre navigateur. Aucune vidéo n&apos;est envoyée ni
          enregistrée.
        </p>
      </div>
    </div>
  );
}
