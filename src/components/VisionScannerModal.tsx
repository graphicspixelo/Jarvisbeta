import { useEffect, useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';

interface VisionScannerModalProps {
  open: boolean;
  onClose: () => void;
  onAnalyze: (payload: { mimeType: string; data: string; previewUrl: string; prompt: string }) => void;
}

export function VisionScannerModal({ open, onClose, onAnalyze }: VisionScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<{
    mimeType: string;
    data: string;
    previewUrl: string;
  } | null>(null);
  const [prompt, setPrompt] = useState('What are you looking at? Describe concisely.');

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCaptured(null);
      setCameraError(null);
      return;
    }

    let cancelled = false;
    const initCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera API unavailable here. Upload an image instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
      } catch {
        if (!cancelled) {
          setCameraError('Camera access was blocked or unavailable. You can upload a photo below.');
        }
      }
    };

    void initCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open]);

  if (!open) return null;

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64 = dataUrl.split(',')[1] || '';
    setCaptured({ mimeType: 'image/jpeg', data: base64, previewUrl: dataUrl });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCameraError('Please select a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 4.5 * 1024 * 1024) {
      setCameraError('Image must be smaller than 4.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.split(',')[1] || '';
      if (base64) {
        setCameraError(null);
        setCaptured({ mimeType: file.type, data: base64, previewUrl: result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!captured) return;
    stopCamera();
    onAnalyze({
      ...captured,
      prompt: prompt.trim() || 'Analyze what is visible in this image concisely.',
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visual scanner"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
    >
      <div className="w-full max-w-lg bg-[#0C0B10] border border-white/[0.12] rounded-xl overflow-hidden flex flex-col">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-white tracking-wide">
              Visual scanner
            </h2>
            <p className="text-xs text-[#8E878A]">Capture a camera frame or upload an image</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1.5 rounded-md text-[#9E989A] hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative aspect-video w-full bg-[#060608] border border-white/[0.08] rounded-lg overflow-hidden flex items-center justify-center">
            {captured ? (
              <img
                src={captured.previewUrl}
                alt="Captured scan frame"
                className="w-full h-full object-contain"
              />
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                />
                {!cameraActive && (
                  <p className="text-xs text-[#8E878A] text-center px-6">
                    {cameraError || 'Requesting camera feed…'}
                  </p>
                )}
              </>
            )}

            {/* Minimal crosshair framing inside viewport */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-3 left-3 w-3.5 h-3.5 border-t border-l border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-3 right-3 w-3.5 h-3.5 border-t border-r border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3 left-3 w-3.5 h-3.5 border-b border-l border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-3 right-3 w-3.5 h-3.5 border-b border-r border-red-400/60"
            />
          </div>

          <div className="flex items-center gap-2">
            {captured ? (
              <button
                type="button"
                onClick={() => setCaptured(null)}
                className="px-3.5 py-2 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] text-white rounded-lg cursor-pointer"
              >
                Retake
              </button>
            ) : (
              <button
                type="button"
                disabled={!cameraActive}
                onClick={handleCaptureFrame}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white rounded-lg cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                Capture frame
              </button>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white/[0.07] hover:bg-white/[0.12] text-[#E5DFE1] rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload image
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>

          <form onSubmit={handleSend} className="space-y-3 pt-1">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask J.A.R.V.I.S. about this image…"
              className="w-full bg-[#121115] border border-white/[0.12] rounded-lg px-3 py-2 text-xs text-white placeholder:text-[#6B6568] focus:border-red-500"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-[#A69FA2] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!captured}
                className="px-4 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-35 text-white rounded-lg cursor-pointer"
              >
                Analyze image
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
