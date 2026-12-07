import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { Eye, EyeOff, Hand, RotateCcw, X } from 'lucide-react';
import type {
  HandGestureKind,
  HandPoseState,
  HandTrackerEngine,
  ReactorTheme,
} from '../types';

interface HandTrackerHudProps {
  enabled: boolean;
  paused: boolean;
  theme: ReactorTheme;
  poseRef: MutableRefObject<HandPoseState>;
  onStop: () => void;
  onFlickPulse: () => void;
  onGestureWake: () => void;
  onError: (message: string) => void;
}

interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

interface HandLandmarkerLike {
  detectForVideo(
    video: HTMLVideoElement,
    timestampMs: number
  ): { landmarks?: LandmarkPoint[][] };
  close(): void;
}

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // Index
  [5, 9], [9, 10], [10, 11], [11, 12], // Middle
  [9, 13], [13, 14], [14, 15], [15, 16], // Ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // Pinky
];

const THEME_STROKE: Record<ReactorTheme, string> = {
  crimson: '#ff3b42',
  overdrive: '#ff6a28',
  gold: '#f5b028',
  cobalt: '#38bdf8',
  stealth: '#c22934',
};

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function dist2D(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isFingerExtended(hand: LandmarkPoint[], tipIdx: number, pipIdx: number): boolean {
  const wrist = hand[0];
  return dist2D(hand[tipIdx], wrist) > dist2D(hand[pipIdx], wrist) * 1.12;
}

function classifyGesture(hand: LandmarkPoint[]): {
  gesture: HandGestureKind;
  pinching: boolean;
  palmSize: number;
  pinchDist: number;
} {
  const wrist = hand[0];
  const indexMcp = hand[5];
  const middleMcp = hand[9];
  const pinkyMcp = hand[17];
  const palmSize = Math.max(
    0.05,
    (dist2D(wrist, middleMcp) + dist2D(indexMcp, pinkyMcp)) * 0.5
  );

  const pinchDist = dist2D(hand[4], hand[8]) / palmSize;
  const pinching = pinchDist < 0.36;

  const indexUp = isFingerExtended(hand, 8, 6);
  const middleUp = isFingerExtended(hand, 12, 10);
  const ringUp = isFingerExtended(hand, 16, 14);
  const pinkyUp = isFingerExtended(hand, 20, 18);
  const upCount = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

  if (pinching) {
    return { gesture: 'pinch', pinching: true, palmSize, pinchDist };
  }
  if (indexUp && middleUp && !ringUp && !pinkyUp) {
    return { gesture: 'peace', pinching: false, palmSize, pinchDist };
  }
  if (upCount === 0) {
    return { gesture: 'fist', pinching: false, palmSize, pinchDist };
  }
  return { gesture: 'open', pinching: false, palmSize, pinchDist };
}

function gestureLabel(g: HandGestureKind, wakePct: number): string {
  if (g === 'peace' && wakePct > 0.08) {
    return `Hold to wake · ${Math.round(wakePct * 100)}%`;
  }
  switch (g) {
    case 'pinch':
      return 'Pinch · Drag & spin';
    case 'open':
      return 'Open palm · Glide';
    case 'fist':
      return 'Fist · Condensed';
    case 'peace':
      return 'Two fingers · Wake';
    case 'two-hand':
      return 'Two hands · Scale';
    case 'motion':
      return 'Motion · Tracking';
    default:
      return 'Show hand to move';
  }
}

export function HandTrackerHud({
  enabled,
  paused,
  theme,
  poseRef,
  onStop,
  onFlickPulse,
  onGestureWake,
  onError,
}: HandTrackerHudProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const motionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const landmarkerRef = useRef<HandLandmarkerLike | null>(null);
  const prevFrameRef = useRef<Uint8ClampedArray | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [engine, setEngine] = useState<HandTrackerEngine>('loading');
  const [gesture, setGesture] = useState<HandGestureKind>('none');
  const [detected, setDetected] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [wakeHoldPct, setWakeHoldPct] = useState(0);

  const themeRef = useRef(theme);
  const minimizedRef = useRef(minimized);
  const flickCbRef = useRef(onFlickPulse);
  const wakeCbRef = useRef(onGestureWake);
  const errorCbRef = useRef(onError);
  const stopCbRef = useRef(onStop);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    minimizedRef.current = minimized;
  }, [minimized]);

  useEffect(() => {
    flickCbRef.current = onFlickPulse;
  }, [onFlickPulse]);

  useEffect(() => {
    wakeCbRef.current = onGestureWake;
  }, [onGestureWake]);

  useEffect(() => {
    errorCbRef.current = onError;
  }, [onError]);

  useEffect(() => {
    stopCbRef.current = onStop;
  }, [onStop]);

  const handleRecenter = () => {
    poseRef.current.offsetX = 0;
    poseRef.current.offsetY = 0;
    poseRef.current.x = 0;
    poseRef.current.y = 0;
    poseRef.current.scale = 1;
    poseRef.current.roll = 0;
  };

  useEffect(() => {
    if (!enabled || paused) {
      poseRef.current.active = enabled && !paused;
      poseRef.current.detected = false;
      poseRef.current.pinching = false;
      poseRef.current.gesture = 'none';
      poseRef.current.energyBoost = 0;
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let lastVideoTime = -1;
    let lastProcessedAt = 0;
    let lastUiSync = 0;
    let lastFlickAt = 0;
    let lastWakeAt = 0;
    let peaceStartAt = 0;
    let prevPinchX = 0;
    let prevPinchY = 0;
    let wasPinching = false;
    let activeEngine: HandTrackerEngine = 'loading';

    poseRef.current.active = true;
    prevFrameRef.current = null;

    if (!motionCanvasRef.current) {
      const mc = document.createElement('canvas');
      mc.width = 96;
      mc.height = 72;
      motionCanvasRef.current = mc;
    }

    const loadMediaPipe = async () => {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        if (cancelled) return;
        const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe-wasm');
        if (cancelled) return;

        const createPromise = vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }).catch(() =>
          vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.52,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          })
        );

        const timeoutPromise = new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('Model load timeout')), 9000)
        );

        const instance = (await Promise.race([
          createPromise,
          timeoutPromise,
        ])) as unknown as HandLandmarkerLike;

        if (cancelled) {
          instance.close();
          return;
        }
        landmarkerRef.current = instance;
        activeEngine = 'mediapipe';
        setEngine('mediapipe');
      } catch {
        if (!cancelled) {
          // Seamless local optical-flow motion fallback (works 100% offline / zero CDN)
          activeEngine = 'motion';
          setEngine('motion');
        }
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        errorCbRef.current('Camera access is unavailable in this browser.');
        stopCbRef.current();
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        // Start instant motion tracking right away while MediaPipe 21-point model loads
        setEngine('loading');
        void loadMediaPipe();
        loop();
      } catch {
        if (!cancelled) {
          setEngine('error');
          errorCbRef.current(
            'Camera permission was denied. Allow camera access to control J.A.R.V.I.S. with your hand.'
          );
          stopCbRef.current();
        }
      }
    };

    const runOpticalMotionStep = (
      video: HTMLVideoElement,
      now: number,
      previewCtx: CanvasRenderingContext2D | null,
      pw: number,
      ph: number
    ) => {
      const mc = motionCanvasRef.current;
      if (!mc) return;
      const mctx = mc.getContext('2d', { willReadFrequently: true });
      if (!mctx) return;

      const mw = mc.width;
      const mh = mc.height;
      mctx.drawImage(video, 0, 0, mw, mh);
      const frame = mctx.getImageData(0, 0, mw, mh).data;
      const prev = prevFrameRef.current;

      if (!prev) {
        prevFrameRef.current = new Uint8ClampedArray(frame);
        return;
      }

      let sumX = 0;
      let sumY = 0;
      let weight = 0;
      let minX = mw;
      let maxX = 0;
      let minY = mh;
      let maxY = 0;

      const accent = THEME_STROKE[themeRef.current] ?? '#ff3b42';

      for (let y = 2; y < mh - 2; y += 2) {
        for (let x = 2; x < mw - 2; x += 2) {
          const idx = (y * mw + x) * 4;
          const diff =
            Math.abs(frame[idx] - prev[idx]) +
            Math.abs(frame[idx + 1] - prev[idx + 1]) +
            Math.abs(frame[idx + 2] - prev[idx + 2]);
          if (diff > 68) {
            const w = Math.min(4, (diff - 68) / 48);
            sumX += x * w;
            sumY += y * w;
            weight += w;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;

            if (previewCtx && !minimizedRef.current) {
              const mx = (1 - x / mw) * pw;
              const my = (y / mh) * ph;
              previewCtx.fillStyle = `${accent}66`;
              previewCtx.fillRect(mx - 2, my - 2, 4, 4);
            }
          }
        }
      }

      prev.set(frame);

      const p = poseRef.current;
      if (weight > 18) {
        // Mirror X so moving hand right moves reactor right
        const targetX = ((1 - sumX / weight / mw) - 0.5) * 2.15;
        const targetY = (sumY / weight / mh - 0.5) * 2.0;
        const clampedX = Math.max(-1, Math.min(1, targetX));
        const clampedY = Math.max(-1, Math.min(1, targetY));

        const dx = clampedX - p.x;
        const dy = clampedY - p.y;
        p.vx = p.vx * 0.55 + dx * 0.45;
        p.vy = p.vy * 0.55 + dy * 0.45;
        p.x += (clampedX - p.x) * 0.24;
        p.y += (clampedY - p.y) * 0.24;

        const spread = Math.hypot(maxX - minX, maxY - minY) / Math.hypot(mw, mh);
        const targetScale = Math.max(0.86, Math.min(1.22, 0.92 + spread * 0.45));
        p.scale += (targetScale - p.scale) * 0.1;
        p.energyBoost += (Math.min(0.32, weight / 280) - p.energyBoost) * 0.16;
        p.detected = true;
        p.pinching = false;
        p.gesture = 'motion';
        p.lastSeenAt = now;

        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 0.28) {
          p.spinImpulse += p.vx * 3.8;
          if (now - lastFlickAt > 780) {
            lastFlickAt = now;
            flickCbRef.current();
          }
        }

        if (previewCtx && !minimizedRef.current) {
          const cx = ((p.x / 2.15) + 0.5) * pw;
          const cy = ((p.y / 2.0) + 0.5) * ph;
          previewCtx.strokeStyle = accent;
          previewCtx.lineWidth = 1.5;
          previewCtx.beginPath();
          previewCtx.arc(cx, cy, 12, 0, Math.PI * 2);
          previewCtx.moveTo(cx - 18, cy);
          previewCtx.lineTo(cx - 8, cy);
          previewCtx.moveTo(cx + 8, cy);
          previewCtx.lineTo(cx + 18, cy);
          previewCtx.moveTo(cx, cy - 18);
          previewCtx.lineTo(cx, cy - 8);
          previewCtx.moveTo(cx, cy + 8);
          previewCtx.lineTo(cx, cy + 18);
          previewCtx.stroke();
        }
      } else if (now - p.lastSeenAt > 1200) {
        p.detected = false;
        p.gesture = 'none';
        p.energyBoost *= 0.9;
        p.vx *= 0.85;
        p.vy *= 0.85;
      }
    };

    const drawPreviewBase = (
      video: HTMLVideoElement,
      canvas: HTMLCanvasElement | null
    ): { ctx: CanvasRenderingContext2D | null; w: number; h: number } => {
      if (!canvas || minimizedRef.current) return { ctx: null, w: 0, h: 0 };
      const w = canvas.width;
      const h = canvas.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { ctx: null, w: 0, h: 0 };
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.filter = 'grayscale(100%) contrast(1.18) brightness(0.55)';
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();
      ctx.filter = 'none';
      return { ctx, w, h };
    };

    const loop = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const now = performance.now();

      if (video && video.readyState >= 2 && video.videoWidth > 0) {
        const timeAdvanced = video.currentTime !== lastVideoTime;
        const intervalReady = now - lastProcessedAt >= 33;
        if (timeAdvanced || intervalReady) {
          lastVideoTime = video.currentTime;
          lastProcessedAt = now;
          const { ctx: pctx, w: pw, h: ph } = drawPreviewBase(video, previewCanvasRef.current);
          const accent = THEME_STROKE[themeRef.current] ?? '#ff3b42';
          const landmarker = landmarkerRef.current;

          if (landmarker) {
            const res = landmarker.detectForVideo(video, now);
            const hands = res.landmarks ?? [];
            const p = poseRef.current;

            if (hands.length > 0) {
              // Draw sleek 21-point wireframe skeleton for each tracked hand
              if (pctx && !minimizedRef.current) {
                pctx.lineCap = 'round';
                for (const hand of hands) {
                  pctx.strokeStyle = `${accent}cc`;
                  pctx.lineWidth = 1.4;
                  pctx.beginPath();
                  for (const [a, b] of HAND_CONNECTIONS) {
                    const pa = hand[a];
                    const pb = hand[b];
                    pctx.moveTo((1 - pa.x) * pw, pa.y * ph);
                    pctx.lineTo((1 - pb.x) * pw, pb.y * ph);
                  }
                  pctx.stroke();

                  for (let i = 0; i < hand.length; i++) {
                    const pt = hand[i];
                    const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
                    pctx.fillStyle = isTip ? '#fff2ef' : accent;
                    pctx.beginPath();
                    pctx.arc((1 - pt.x) * pw, pt.y * ph, isTip ? 2.5 : 1.5, 0, Math.PI * 2);
                    pctx.fill();
                  }
                }
              }

              const primary = hands[0];
              // Palm centroid averaging wrist + base knuckles
              const palmRawX =
                (primary[0].x + primary[5].x + primary[9].x + primary[13].x + primary[17].x) / 5;
              const palmRawY =
                (primary[0].y + primary[5].y + primary[9].y + primary[13].y + primary[17].y) / 5;

              let rawX = (1 - palmRawX - 0.5) * 2.1;
              let rawY = (palmRawY - 0.5) * 2.1;

              const info = classifyGesture(primary);
              let currentGesture: HandGestureKind = info.gesture;
              let targetScale = 1;
              let targetBoost = 0.08;

              if (hands.length >= 2) {
                // Two-hand Stark hologram zoom + midpoint tracking!
                const secondary = hands[1];
                const sX = (secondary[0].x + secondary[9].x) * 0.5;
                const sY = (secondary[0].y + secondary[9].y) * 0.5;
                const midX = (palmRawX + sX) * 0.5;
                const midY = (palmRawY + sY) * 0.5;
                rawX = (1 - midX - 0.5) * 2.0;
                rawY = (midY - 0.5) * 2.0;

                const span = Math.hypot(palmRawX - sX, palmRawY - sY);
                targetScale = Math.max(0.68, Math.min(1.42, 0.56 + span * 1.45));
                targetBoost = Math.min(0.45, span * 0.6);
                currentGesture = 'two-hand';

                if (pctx && !minimizedRef.current) {
                  pctx.save();
                  pctx.setLineDash([4, 4]);
                  pctx.strokeStyle = '#fff1eecc';
                  pctx.lineWidth = 1.3;
                  pctx.beginPath();
                  pctx.moveTo((1 - palmRawX) * pw, palmRawY * ph);
                  pctx.lineTo((1 - sX) * pw, sY * ph);
                  pctx.stroke();
                  pctx.restore();
                }
              } else {
                const proxScale = Math.max(0.84, Math.min(1.22, 0.72 + info.palmSize * 2.0));
                if (info.gesture === 'fist') {
                  targetScale = proxScale * 0.78;
                  targetBoost = 0.02;
                } else if (info.gesture === 'pinch') {
                  targetScale = proxScale * 1.04;
                  targetBoost = 0.34;
                } else if (info.gesture === 'open') {
                  targetScale = proxScale * 1.08;
                  targetBoost = 0.18;
                } else {
                  targetScale = proxScale;
                  targetBoost = 0.24;
                }

                // Draw glowing pinch ring on preview
                if (info.pinching && pctx && !minimizedRef.current) {
                  const px = (1 - (primary[4].x + primary[8].x) * 0.5) * pw;
                  const py = ((primary[4].y + primary[8].y) * 0.5) * ph;
                  pctx.strokeStyle = '#ffffff';
                  pctx.lineWidth = 2;
                  pctx.beginPath();
                  pctx.arc(px, py, 8, 0, Math.PI * 2);
                  pctx.stroke();
                }
              }

              const clampedX = Math.max(-1, Math.min(1, rawX));
              const clampedY = Math.max(-1, Math.min(1, rawY));

              const dx = clampedX - p.x;
              const dy = clampedY - p.y;
              p.vx = p.vx * 0.5 + dx * 0.5;
              p.vy = p.vy * 0.5 + dy * 0.5;
              p.x += (clampedX - p.x) * 0.32;
              p.y += (clampedY - p.y) * 0.32;
              p.scale += (targetScale - p.scale) * 0.2;
              p.energyBoost += (targetBoost - p.energyBoost) * 0.2;

              // Wrist-to-middle-knuckle roll angle (mirrored)
              const targetRoll = Math.atan2(
                primary[0].x - primary[9].x,
                primary[0].y - primary[9].y
              );
              p.roll += (targetRoll - p.roll) * 0.22;

              // Pinch-drag pulls reactor persistently across stage & spins rings
              if (info.pinching && hands.length === 1) {
                if (wasPinching) {
                  const pdx = clampedX - prevPinchX;
                  const pdy = clampedY - prevPinchY;
                  p.offsetX = Math.max(-0.85, Math.min(0.85, p.offsetX + pdx * 0.55));
                  p.offsetY = Math.max(-0.65, Math.min(0.65, p.offsetY + pdy * 0.55));
                  p.spinImpulse += pdx * 4.5;
                }
                prevPinchX = clampedX;
                prevPinchY = clampedY;
                wasPinching = true;
              } else {
                wasPinching = false;
                // Gentle spring recenter once released
                p.offsetX *= 0.965;
                p.offsetY *= 0.965;
              }

              // Fast swipe / flick spins reactor & fires crimson shockwave
              const speed = Math.hypot(p.vx, p.vy);
              if (speed > 0.23) {
                p.spinImpulse += p.vx * 5.2;
                if (now - lastFlickAt > 720) {
                  lastFlickAt = now;
                  flickCbRef.current();
                }
              }

              // Peace sign (✌️) held 650ms wakes J.A.R.V.I.S. hands-free
              if (currentGesture === 'peace' && hands.length === 1) {
                if (peaceStartAt === 0) peaceStartAt = now;
                const pct = Math.min(1, (now - peaceStartAt) / 650);
                if (pct >= 1 && now - lastWakeAt > 3500) {
                  lastWakeAt = now;
                  peaceStartAt = 0;
                  wakeCbRef.current();
                }
                if (now - lastUiSync > 90) setWakeHoldPct(pct);
              } else {
                peaceStartAt = 0;
                if (now - lastUiSync > 90) setWakeHoldPct(0);
              }

              p.detected = true;
              p.pinching = info.pinching && hands.length === 1;
              p.gesture = currentGesture;
              p.lastSeenAt = now;
            } else {
              wasPinching = false;
              peaceStartAt = 0;
              if (now - p.lastSeenAt > 1200) {
                p.detected = false;
                p.pinching = false;
                p.gesture = 'none';
                p.energyBoost *= 0.9;
                p.offsetX *= 0.94;
                p.offsetY *= 0.94;
              }
            }
          } else {
            // Instant optical-flow motion tracking while model loads or in offline fallback
            runOpticalMotionStep(video, now, pctx, pw, ph);
          }

          // Throttle tiny HUD text updates to ~10Hz
          if (now - lastUiSync > 100) {
            lastUiSync = now;
            setDetected(poseRef.current.detected);
            setGesture(poseRef.current.gesture);
            if (activeEngine === 'loading' && !landmarkerRef.current) {
              // stay in loading until mediapipe resolves or falls back to motion
            }
          }
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    void startCamera();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      poseRef.current.active = false;
      poseRef.current.detected = false;
      poseRef.current.pinching = false;
      poseRef.current.gesture = 'none';
      poseRef.current.energyBoost = 0;
      poseRef.current.offsetX = 0;
      poseRef.current.offsetY = 0;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close();
        } catch {
          // ignore
        }
        landmarkerRef.current = null;
      }
    };
  }, [enabled, paused, poseRef]);

  if (!enabled || paused) return null;

  return (
    <div className="fixed bottom-14 left-1/2 -translate-x-1/2 lg:left-[312px] lg:translate-x-0 xl:left-[338px] z-40 select-none">
      {/* Off-screen rendered video (never display:none, which pauses frame decoding in Chrome/Safari) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        width={640}
        height={480}
        className="fixed -left-[9999px] top-0 w-2 h-2 opacity-0 pointer-events-none"
      />

      {minimized ? (
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#0B0B0F]/95 border border-white/[0.12] text-xs">
          <Hand className={`w-3.5 h-3.5 ${detected ? 'text-red-400' : 'text-[#8E878A]'}`} />
          <span className="text-[#E5DFE1] whitespace-nowrap">
            {gestureLabel(gesture, wakeHoldPct)}
          </span>
          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="Show hand camera preview"
            className="p-1 text-[#9E989A] hover:text-white cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop hand tracking"
            className="p-1 text-[#9E989A] hover:text-red-400 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="w-44 sm:w-52 rounded-xl overflow-hidden bg-[#0A0A0E]/95 border border-white/[0.12]">
          <div className="relative aspect-[4/3] w-full bg-[#060608]">
            <canvas
              ref={previewCanvasRef}
              width={240}
              height={180}
              className="w-full h-full block object-cover"
            />
            {/* Minimal corner framing */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2 left-2 w-2.5 h-2.5 border-t border-l border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2 right-2 w-2.5 h-2.5 border-t border-r border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2 left-2 w-2.5 h-2.5 border-b border-l border-red-400/60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2 right-2 w-2.5 h-2.5 border-b border-r border-red-400/60"
            />

            <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 bg-black/60 rounded-md p-0.5">
              <button
                type="button"
                onClick={handleRecenter}
                title="Recenter reactor"
                aria-label="Recenter reactor"
                className="p-1 text-[#CFC9CB] hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="Hide preview"
                aria-label="Hide camera preview"
                className="p-1 text-[#CFC9CB] hover:text-white cursor-pointer"
              >
                <EyeOff className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onStop}
                title="Stop hand tracking"
                aria-label="Stop hand tracking"
                className="p-1 text-[#CFC9CB] hover:text-red-400 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="px-2.5 py-2 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
            <span className={`truncate font-medium ${detected ? 'text-white' : 'text-[#8E878A]'}`}>
              {gestureLabel(gesture, wakeHoldPct)}
            </span>
            <span className="font-mono text-[10px] text-[#7F787B] shrink-0">
              {engine === 'mediapipe'
                ? '21-pt'
                : engine === 'motion'
                ? 'Motion'
                : 'Loading…'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
