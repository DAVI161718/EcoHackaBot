import { useEffect, useRef, useState } from "react";
import { drawScaledToDataUrl, fileToCompressedDataUrl } from "../utils/imageCapture";

interface ProductPhotoPickerProps {
  value: string;
  onChange: (dataUrl: string) => void;
}

export function ProductPhotoPicker({ value, onChange }: ProductPhotoPickerProps) {
  const [cameraOn, setCameraOn] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCamError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamError("Tu navegador no soporta captura directa de cámara. Usa 'Subir imagen'.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message : String(err);
      setCamError(`No se pudo abrir la cámara (${msg}). Puedes subir una foto desde archivo.`);
    }
  };

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCamError("La cámara aún está iniciando. Intenta de nuevo en un segundo.");
      return;
    }
    try {
      const dataUrl = drawScaledToDataUrl(video, video.videoWidth, video.videoHeight);
      onChange(dataUrl);
      stopCamera();
    } catch (err) {
      setCamError(err instanceof Error ? err.message : "No se pudo capturar la foto.");
    }
  };

  const handleFile = async (file: File) => {
    setCamError(null);
    try {
      const dataUrl = await fileToCompressedDataUrl(file);
      onChange(dataUrl);
      stopCamera();
    } catch (err) {
      setCamError(err instanceof Error ? err.message : "No se pudo procesar la imagen.");
    }
  };

  return (
    <div className="photo-picker-box">
      <div className="photo-picker-head">
        <div>
          <span className="photo-picker-title">Foto del producto (opcional)</span>
          <span className="panel-meta">Sube una imagen o tómala directo con la cámara</span>
        </div>
        <div className="photo-picker-actions">
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 32, fontSize: 12 }}
            onClick={() => fileInputRef.current?.click()}
          >
            Subir imagen
          </button>
          {!cameraOn ? (
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 32, fontSize: 12 }}
              onClick={() => void startCamera()}
            >
              Tomar foto
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary"
                style={{ height: 32, fontSize: 12 }}
                onClick={handleCapture}
              >
                Capturar
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ height: 32, fontSize: 12 }}
                onClick={stopCamera}
              >
                Cancelar
              </button>
            </>
          )}
          {value && !cameraOn && (
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 32, fontSize: 12 }}
              onClick={() => onChange("")}
            >
              Quitar
            </button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = "";
        }}
      />

      {camError && <div className="impact-alert is-warning">{camError}</div>}

      {cameraOn && (
        <div className="photo-camera-stage">
          <video ref={videoRef} playsInline muted autoPlay className="photo-video-preview" />
        </div>
      )}

      {!cameraOn && value && (
        <div className="photo-preview-row">
          <img src={value} alt="Vista previa del producto" className="photo-preview-img" />
          <span className="panel-meta">Foto lista para guardarse con el producto.</span>
        </div>
      )}
    </div>
  );
}
