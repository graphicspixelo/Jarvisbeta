import { useEffect, useRef } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import type {
  AssistantState,
  HandPoseState,
  ReactorCoreStyle,
  ReactorTheme,
} from '../types';
import { audioEngine } from '../utils/audioEngine';

interface ArcReactorProps {
  state: AssistantState;
  theme: ReactorTheme;
  coreStyle?: ReactorCoreStyle;
  glowIntensity?: number; // 0.6 .. 1.6
  spinMultiplier?: number; // 0.4 .. 2.2
  coilCount?: number; // 6 .. 12 (dot density in Neural Orb)
  pulseToken: number;
  spinBoostToken?: number;
  followUpProgress: number; // 0..1 countdown while awake
  timerProgress?: number | null; // 0..1 remaining ratio of primary active timer
  isRinging?: boolean;
  handPoseRef?: MutableRefObject<HandPoseState>;
  conclusionNodes?: Array<{ index: number; probability: number; category: string }>;
  activeConclusionIndex?: number | null;
  sizeClassName?: string;
  onClick: () => void;
  onLevelSample?: (level: number) => void;
}

interface ReactorPalette {
  primary: [number, number, number];
  deep: [number, number, number];
  hot: [number, number, number];
  highlight: [number, number, number];
  metalTint: [number, number, number];
  energyScale: number;
}

const THEME_PALETTES: Record<ReactorTheme, ReactorPalette> = {
  crimson: {
    primary: [255, 38, 44],
    deep: [140, 12, 20],
    hot: [255, 78, 56],
    highlight: [255, 228, 218],
    metalTint: [255, 92, 82],
    energyScale: 1,
  },
  overdrive: {
    primary: [255, 68, 24],
    deep: [165, 24, 10],
    hot: [255, 162, 52],
    highlight: [255, 244, 214],
    metalTint: [255, 138, 64],
    energyScale: 1.24,
  },
  gold: {
    primary: [245, 168, 28],
    deep: [132, 74, 10],
    hot: [255, 206, 76],
    highlight: [255, 246, 218],
    metalTint: [255, 194, 88],
    energyScale: 0.96,
  },
  cobalt: {
    primary: [56, 189, 248],
    deep: [12, 74, 140],
    hot: [125, 218, 255],
    highlight: [228, 248, 255],
    metalTint: [108, 206, 255],
    energyScale: 0.98,
  },
  stealth: {
    primary: [185, 24, 34],
    deep: [76, 6, 14],
    hot: [215, 48, 52],
    highlight: [255, 188, 186],
    metalTint: [190, 56, 60],
    energyScale: 0.56,
  },
};

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a))})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

const TICK_COUNT = 72;

interface NeuralPoint {
  x: number;
  y: number;
  z: number;
  shell: 0 | 1 | 2; // 0 = outer dotted skin, 1 = mid neural web, 2 = inner spark core
  size: number;
  phase: number;
  bin: number;
}

interface NeuralLattice {
  points: NeuralPoint[];
  edges: Array<[number, number]>;
  anchors: Array<{ x: number; y: number; z: number }>;
}

const neuralLatticeCache = new Map<number, NeuralLattice>();

function getNeuralLattice(densityParam: number): NeuralLattice {
  const tier = densityParam <= 6 ? 6 : densityParam <= 8 ? 8 : densityParam <= 10 ? 10 : 12;
  const cached = neuralLatticeCache.get(tier);
  if (cached) return cached;

  const outerCount = tier === 6 ? 132 : tier === 8 ? 188 : tier === 10 ? 256 : 336;
  const midCount = tier === 6 ? 48 : tier === 8 ? 68 : tier === 10 ? 92 : 118;
  const coreCount = tier === 6 ? 20 : tier === 8 ? 26 : tier === 10 ? 34 : 42;
  const golden = Math.PI * (3 - Math.sqrt(5));
  const points: NeuralPoint[] = [];

  const pushShell = (count: number, radius: number, shell: 0 | 1 | 2, baseSize: number) => {
    for (let i = 0; i < count; i++) {
      const yNorm = 1 - ((i + 0.5) / count) * 2;
      const rRing = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = golden * i + shell * 1.37;
      points.push({
        x: Math.cos(theta) * rRing * radius,
        y: yNorm * radius,
        z: Math.sin(theta) * rRing * radius,
        shell,
        size: baseSize * (0.78 + ((i * 37) % 11) * 0.045),
        phase: (i * 0.6180339 * Math.PI * 2) % (Math.PI * 2),
        bin: (i * 7 + shell * 13) % 64,
      });
    }
  };

  pushShell(outerCount, 0.93, 0, 2.25);
  pushShell(midCount, 0.64, 1, 1.85);
  pushShell(coreCount, 0.34, 2, 1.6);

  // Sparse crisp synaptic edges (nearest neighbors on outer & mid shells + radial links)
  const edges: Array<[number, number]> = [];
  const outerDistMax = tier === 6 ? 0.39 : tier === 8 ? 0.33 : tier === 10 ? 0.285 : 0.25;
  const outerMaxSq = outerDistMax * outerDistMax;
  for (let i = 0; i < outerCount; i++) {
    let links = 0;
    const a = points[i];
    for (let j = i + 1; j < outerCount && links < 3; j++) {
      const b = points[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      if (dx * dx + dy * dy + dz * dz <= outerMaxSq) {
        edges.push([i, j]);
        links++;
      }
    }
  }

  const midStart = outerCount;
  const midEnd = outerCount + midCount;
  const midMaxSq = 0.34 * 0.34;
  for (let i = midStart; i < midEnd; i++) {
    let links = 0;
    const a = points[i];
    for (let j = i + 1; j < midEnd && links < 2; j++) {
      const b = points[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dz = a.z - b.z;
      if (dx * dx + dy * dy + dz * dz <= midMaxSq) {
        edges.push([i, j]);
        links++;
      }
    }
    // Occasional glowing spoke into outer shell for volumetric matrix depth
    if ((i - midStart) % 4 === 0) {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let k = 0; k < outerCount; k++) {
        const b = points[k];
        const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
        if (d < bestD) {
          bestD = d;
          bestIdx = k;
        }
      }
      edges.push([i, bestIdx]);
    }
  }

  // 6 evenly spaced 3D conclusion beacon anchors around the surface
  const anchors: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < 6; i++) {
    const yNorm = 0.62 - (i / 5) * 1.24;
    const rRing = Math.sqrt(Math.max(0.15, 1 - yNorm * yNorm));
    const theta = golden * (i * 2 + 1) + 0.4;
    anchors.push({
      x: Math.cos(theta) * rRing * 0.96,
      y: yNorm * 0.96,
      z: Math.sin(theta) * rRing * 0.96,
    });
  }

  const lattice: NeuralLattice = { points, edges, anchors };
  neuralLatticeCache.set(tier, lattice);
  return lattice;
}

export function ArcReactor({
  state,
  theme,
  coreStyle = 'neural',
  glowIntensity = 1.12,
  spinMultiplier = 1,
  coilCount = 10,
  pulseToken,
  spinBoostToken = 0,
  followUpProgress,
  timerProgress = null,
  isRinging = false,
  handPoseRef,
  conclusionNodes = [],
  activeConclusionIndex = null,
  sizeClassName,
  onClick,
  onLevelSample,
}: ArcReactorProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<AssistantState>(state);
  const themeRef = useRef<ReactorTheme>(theme);
  const styleRef = useRef<ReactorCoreStyle>(coreStyle);
  const glowRef = useRef<number>(glowIntensity);
  const spinMultRef = useRef<number>(spinMultiplier);
  const coilCountRef = useRef<number>(coilCount);
  const followUpRef = useRef<number>(followUpProgress);
  const timerProgressRef = useRef<number | null>(timerProgress);
  const isRingingRef = useRef<boolean>(isRinging);
  const conclusionNodesRef = useRef(conclusionNodes);
  const activeConclusionRef = useRef<number | null>(activeConclusionIndex);
  const levelCbRef = useRef(onLevelSample);
  const shockwavesRef = useRef<Array<{ startedAt: number; strength: number }>>([]);
  const lastPulseTokenRef = useRef<number>(pulseToken);
  const lastSpinBoostRef = useRef<number>(spinBoostToken);
  const smoothEnergyRef = useRef<number>(0.22);
  const outerAngleRef = useRef<number>(0);
  const innerAngleRef = useRef<number>(0);
  const reticleAngleRef = useRef<number>(0);
  const pitchAngleRef = useRef<number>(0.22);
  const pitchVelocityRef = useRef<number>(0);

  // Interactive mouse/touch pointer state (works even without webcam hand tracking!)
  const pointerRef = useRef({
    hovering: false,
    dragging: false,
    movedDist: 0,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    x: 0,
    y: 0,
  });
  const suppressNextClickRef = useRef(false);

  // Smooth 3D holographic spring state (zero React re-renders)
  const smoothXRef = useRef<number>(0);
  const smoothYRef = useRef<number>(0);
  const smoothScaleRef = useRef<number>(1);
  const smoothRollRef = useRef<number>(0);
  const smoothPinchRef = useRef<number>(0);
  const spinVelocityRef = useRef<number>(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    styleRef.current = coreStyle;
  }, [coreStyle]);

  useEffect(() => {
    glowRef.current = Math.max(0.55, Math.min(1.7, glowIntensity));
  }, [glowIntensity]);

  useEffect(() => {
    spinMultRef.current = Math.max(0.2, Math.min(2.6, spinMultiplier));
  }, [spinMultiplier]);

  useEffect(() => {
    coilCountRef.current = Math.max(6, Math.min(14, Math.round(coilCount)));
  }, [coilCount]);

  useEffect(() => {
    followUpRef.current = followUpProgress;
  }, [followUpProgress]);

  useEffect(() => {
    timerProgressRef.current = timerProgress;
  }, [timerProgress]);

  useEffect(() => {
    isRingingRef.current = isRinging;
  }, [isRinging]);

  useEffect(() => {
    conclusionNodesRef.current = conclusionNodes;
  }, [conclusionNodes]);

  useEffect(() => {
    activeConclusionRef.current = activeConclusionIndex;
  }, [activeConclusionIndex]);

  useEffect(() => {
    levelCbRef.current = onLevelSample;
  }, [onLevelSample]);

  useEffect(() => {
    if (pulseToken !== lastPulseTokenRef.current) {
      lastPulseTokenRef.current = pulseToken;
      shockwavesRef.current.push({
        startedAt: performance.now(),
        strength: 1,
      });
      if (shockwavesRef.current.length > 5) {
        shockwavesRef.current.shift();
      }
    }
  }, [pulseToken]);

  useEffect(() => {
    if (spinBoostToken !== lastSpinBoostRef.current) {
      lastSpinBoostRef.current = spinBoostToken;
      spinVelocityRef.current = Math.min(12, spinVelocityRef.current + 6.5);
      shockwavesRef.current.push({
        startedAt: performance.now(),
        strength: 0.9,
      });
    }
  }, [spinBoostToken]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = pointerRef.current;
    p.dragging = true;
    p.movedDist = 0;
    p.startX = e.clientX;
    p.startY = e.clientY;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    const p = pointerRef.current;
    p.hovering = true;
    p.x = Math.max(-1, Math.min(1, nx));
    p.y = Math.max(-1, Math.min(1, ny));

    if (p.dragging) {
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      p.movedDist += Math.hypot(dx, dy);
      spinVelocityRef.current = Math.max(
        -12,
        Math.min(12, spinVelocityRef.current + dx * 0.095)
      );
      pitchVelocityRef.current = Math.max(
        -8,
        Math.min(8, pitchVelocityRef.current + dy * 0.065)
      );
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = pointerRef.current;
    if (p.dragging && p.movedDist > 10) {
      suppressNextClickRef.current = true;
      shockwavesRef.current.push({ startedAt: performance.now(), strength: 0.85 });
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
    }
    p.dragging = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerLeave = () => {
    const p = pointerRef.current;
    p.hovering = false;
    p.dragging = false;
    p.x = 0;
    p.y = 0;
  };

  const handleButtonClick = () => {
    if (suppressNextClickRef.current) return;
    shockwavesRef.current.push({ startedAt: performance.now(), strength: 1 });
    spinVelocityRef.current = Math.min(12, spinVelocityRef.current + 1.8);
    onClick();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionScale = prefersReducedMotion ? 0.25 : 1;

    let rafId = 0;
    let lastTime = performance.now();
    let lastLevelEmit = 0;
    let logicalSize = 300;

    // Use untransformed layout dimensions (clientWidth/clientHeight) so 3D tilt/scale never triggers resize flicker
    const resize = () => {
      const host = buttonRef.current;
      const rawW = canvas.clientWidth || host?.clientWidth || 300;
      const rawH = canvas.clientHeight || host?.clientHeight || 300;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextSize = Math.max(200, Math.round(Math.min(rawW, rawH)));
      logicalSize = nextSize;
      const targetPx = Math.round(nextSize * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    if (buttonRef.current) {
      observer.observe(buttonRef.current);
    } else {
      observer.observe(canvas);
    }

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;
      const t = now * 0.001;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = logicalSize;
      if (canvas.width === 0 || canvas.height === 0) {
        resize();
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const baseCx = size * 0.5;
      const baseCy = size * 0.5;
      const R = size * 0.4;

      const pal = THEME_PALETTES[themeRef.current] ?? THEME_PALETTES.crimson;
      const activeStyle = styleRef.current;
      const glowMult = glowRef.current;
      const speedMult = spinMultRef.current;
      const coilCountNow = coilCountRef.current;
      const currentState = stateRef.current;
      const ringing = isRingingRef.current;

      // Consume live webcam hand-tracking OR smooth interactive pointer hover/drag at 60fps
      const hp = handPoseRef?.current;
      const ptr = pointerRef.current;
      const handLive = Boolean(hp && hp.active && hp.detected);
      const targetHX = handLive && hp
        ? hp.x * 0.85 + hp.offsetX
        : ptr.dragging
        ? ptr.x * 0.72
        : ptr.hovering
        ? ptr.x * 0.34
        : hp && hp.active
        ? hp.offsetX
        : 0;
      const targetHY = handLive && hp
        ? hp.y * 0.78 + hp.offsetY
        : ptr.dragging
        ? ptr.y * 0.62
        : ptr.hovering
        ? ptr.y * 0.3
        : hp && hp.active
        ? hp.offsetY
        : 0;
      const targetScale = handLive && hp ? hp.scale : ptr.dragging ? 1.045 : ptr.hovering ? 1.015 : 1;
      const targetRoll = handLive && hp ? hp.roll : ptr.dragging ? ptr.x * 0.25 : 0;
      const targetPinch = (handLive && hp && hp.pinching) || ptr.dragging ? 1 : 0;
      const handEnergyBoost = handLive && hp ? hp.energyBoost : ptr.dragging ? 0.28 : ptr.hovering ? 0.08 : 0;

      if (hp && hp.spinImpulse !== 0) {
        spinVelocityRef.current = Math.max(
          -12,
          Math.min(12, spinVelocityRef.current + hp.spinImpulse)
        );
        hp.spinImpulse = 0;
      }
      // Smooth viscous damping on flick-induced gyroscope spin
      spinVelocityRef.current *= Math.pow(0.28, dt);
      if (Math.abs(spinVelocityRef.current) < 0.005) spinVelocityRef.current = 0;

      const followRate = handLive || ptr.dragging ? Math.min(1, dt * 12) : Math.min(1, dt * 5.2);
      smoothXRef.current += (targetHX - smoothXRef.current) * followRate;
      smoothYRef.current += (targetHY - smoothYRef.current) * followRate;
      smoothScaleRef.current += (targetScale - smoothScaleRef.current) * followRate;
      smoothRollRef.current += (targetRoll - smoothRollRef.current) * Math.min(1, dt * 9);
      smoothPinchRef.current += (targetPinch - smoothPinchRef.current) * Math.min(1, dt * 14);

      const hx = smoothXRef.current;
      const hy = smoothYRef.current;
      const hScale = smoothScaleRef.current;
      const hRoll = smoothRollRef.current;
      const hPinch = smoothPinchRef.current;
      const spinV = spinVelocityRef.current;

      // Apply GPU-composited 3D holographic glide, perspective tilt & zoom to wrapper
      const btn = buttonRef.current;
      if (btn) {
        const isNeutral =
          Math.abs(hx) < 0.002 &&
          Math.abs(hy) < 0.002 &&
          Math.abs(hScale - 1) < 0.002;
        if (isNeutral) {
          btn.style.transform = '';
        } else {
          const maxShiftX = handLive ? Math.min(130, window.innerWidth * 0.12) : 26;
          const maxShiftY = handLive ? Math.min(72, window.innerHeight * 0.08) : 18;
          const tx = hx * maxShiftX;
          const ty = hy * maxShiftY;
          const rotY = Math.max(-26, Math.min(26, hx * 24));
          const rotX = Math.max(-20, Math.min(20, -hy * 19));
          btn.style.transform = `perspective(1050px) translate3d(${tx.toFixed(1)}px, ${ty.toFixed(
            1
          )}px, 0) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(
            2
          )}deg) scale(${hScale.toFixed(3)})`;
        }
      }

      // Multi-layer internal Z-depth parallax offsets (makes core pop out like a real 3D hologram!)
      const parallaxMax = R * 0.095;
      const px = (depth: number) => baseCx + hx * parallaxMax * depth;
      const py = (depth: number) => baseCy + hy * parallaxMax * depth;

      const sampleMode =
        currentState === 'speaking'
          ? 'speaking'
          : currentState === 'listening' || currentState === 'awake'
          ? 'listening'
          : 'idle';

      const telemetry = audioEngine.sampleTelemetry(sampleMode);

      if (levelCbRef.current && now - lastLevelEmit > 60) {
        lastLevelEmit = now;
        levelCbRef.current(telemetry.level);
      }

      let targetEnergy = 0.18;
      let outerSpeed = 0.08;
      let innerSpeed = -0.14;
      let reticleSpeed = 0.04;

      if (ringing) {
        targetEnergy = 0.78 + Math.abs(Math.sin(t * 9.5)) * 0.42;
        outerSpeed = 0.9;
        innerSpeed = -1.3;
        reticleSpeed = 0.42;
      } else {
        switch (currentState) {
          case 'idle':
            targetEnergy = 0.15 + Math.sin(t * 1.4) * 0.03;
            outerSpeed = 0.045;
            innerSpeed = -0.07;
            reticleSpeed = 0.025;
            break;
          case 'listening':
            targetEnergy = 0.34 + Math.sin(t * 2.1) * 0.04 + telemetry.level * 0.42;
            outerSpeed = 0.14;
            innerSpeed = -0.22;
            reticleSpeed = 0.07;
            break;
          case 'awake':
            targetEnergy = 0.62 + Math.sin(t * 4.2) * 0.06 + telemetry.level * 0.45;
            outerSpeed = 0.32;
            innerSpeed = -0.48;
            reticleSpeed = 0.16;
            break;
          case 'thinking':
            targetEnergy = 0.56 + Math.sin(t * 7.8) * 0.14;
            outerSpeed = 0.85;
            innerSpeed = -1.25;
            reticleSpeed = 0.45;
            break;
          case 'speaking':
            targetEnergy = 0.48 + telemetry.level * 0.68;
            outerSpeed = 0.24 + telemetry.level * 0.4;
            innerSpeed = -0.36 - telemetry.level * 0.55;
            reticleSpeed = 0.12 + telemetry.level * 0.18;
            break;
          case 'error':
            targetEnergy = 0.38 + Math.abs(Math.sin(t * 5.0)) * 0.18;
            outerSpeed = 0.02;
            innerSpeed = -0.02;
            reticleSpeed = 0;
            break;
        }
      }

      if (themeRef.current === 'overdrive') {
        outerSpeed *= 1.45;
        innerSpeed *= 1.45;
      }

      const spinEnergy = Math.min(0.32, Math.abs(spinV) * 0.06);
      smoothEnergyRef.current +=
        ((targetEnergy + handEnergyBoost + spinEnergy) * pal.energyScale * glowMult -
          smoothEnergyRef.current) *
        Math.min(1, dt * 11);
      const energy = Math.min(1.5, Math.max(0.08, smoothEnergyRef.current));

      outerAngleRef.current += (outerSpeed * speedMult + spinV * 0.55) * dt * motionScale;
      innerAngleRef.current += (innerSpeed * speedMult - spinV * 0.92) * dt * motionScale;
      reticleAngleRef.current += (reticleSpeed * speedMult + spinV * 0.28) * dt * motionScale;
      pitchVelocityRef.current *= Math.exp(-3.4 * dt);
      pitchAngleRef.current += pitchVelocityRef.current * dt * motionScale;
      // Gently relax vertical pitch back toward slight cinematic tilt
      pitchAngleRef.current += (0.22 + Math.sin(t * 0.55) * 0.14 - pitchAngleRef.current) * Math.min(1, dt * 0.45);

      ctx.clearRect(0, 0, size, size);

      // 1. Volumetric ambient halo (rear depth plane)
      const haloCx = px(-0.3);
      const haloCy = py(-0.3);
      const haloRadius = R * (1.24 + energy * 0.12);
      const haloGrad = ctx.createRadialGradient(
        haloCx,
        haloCy,
        R * 0.18,
        haloCx,
        haloCy,
        haloRadius
      );
      haloGrad.addColorStop(0, rgba(pal.primary, 0.22 + energy * 0.28));
      haloGrad.addColorStop(0.45, rgba(pal.deep, 0.16 + energy * 0.16));
      haloGrad.addColorStop(0.76, rgba(pal.deep, 0.05 + energy * 0.06));
      haloGrad.addColorStop(1, 'rgba(6, 6, 8, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(haloCx, haloCy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // 2. Wake-word, click & swipe shockwave rings
      if (shockwavesRef.current.length > 0) {
        shockwavesRef.current = shockwavesRef.current.filter((wave) => {
          const progress = (now - wave.startedAt) / 920;
          if (progress >= 1) return false;
          const eased = 1 - Math.pow(1 - progress, 3);
          const waveRadius = R * (0.48 + eased * 0.72);
          const alpha = (1 - progress) * 0.78 * wave.strength;
          ctx.save();
          ctx.strokeStyle = rgba(pal.hot, alpha);
          ctx.lineWidth = Math.max(1, (1 - progress) * 4.5);
          ctx.shadowColor = rgba(pal.primary, 0.9);
          ctx.shadowBlur = 18;
          ctx.beginPath();
          ctx.arc(baseCx, baseCy, waveRadius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          return true;
        });
      }

      // 3. Outer calibrated degree reticle ring (slightly recessed behind chassis + wrist roll!)
      ctx.save();
      ctx.translate(px(-0.2), py(-0.2));
      ctx.rotate(reticleAngleRef.current + hRoll * 0.85);

      const reticleR = R * 1.07;
      ctx.strokeStyle = rgba(pal.primary, 0.14 + energy * 0.14);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, reticleR, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < TICK_COUNT; i++) {
        const a = (i / TICK_COUNT) * Math.PI * 2;
        const isMajor = i % 6 === 0;
        const isMid = i % 3 === 0;
        const inner = reticleR - (isMajor ? 9 : isMid ? 5.5 : 3);
        const outer = reticleR + (isMajor ? 4 : 0);
        ctx.strokeStyle = isMajor
          ? rgba(pal.metalTint, 0.36 + energy * 0.34)
          : rgba(pal.primary, 0.16 + energy * 0.12);
        ctx.lineWidth = isMajor ? 1.5 : 0.85;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        ctx.stroke();
      }

      ctx.strokeStyle = rgba(pal.primary, 0.32 + energy * 0.32);
      ctx.lineWidth = 2;
      for (let q = 0; q < 4; q++) {
        const start = q * (Math.PI / 2) - 0.18;
        ctx.beginPath();
        ctx.arc(0, 0, reticleR + 8.5, start, start + 0.36);
        ctx.stroke();
      }
      ctx.restore();

      // 3a. Holographic Pinch-Grab Lock Ring when user pinches the reactor
      if (hPinch > 0.02) {
        ctx.save();
        ctx.translate(px(0.1), py(0.1));
        ctx.rotate(-reticleAngleRef.current * 1.6);
        const lockR = R * (1.17 - hPinch * 0.035);
        ctx.strokeStyle = rgba(pal.highlight, hPinch * 0.78);
        ctx.lineWidth = 1.6;
        ctx.setLineDash([12, 10]);
        ctx.shadowColor = rgba(pal.primary, 0.9);
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, lockR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2) + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (lockR - 5), Math.sin(a) * (lockR - 5));
          ctx.lineTo(Math.cos(a) * (lockR + 7), Math.sin(a) * (lockR + 7));
          ctx.stroke();
        }
        ctx.restore();
      }

      // 3b. Active Timer Bezel Progress Arc
      const tp = timerProgressRef.current;
      if (tp !== null && tp >= 0) {
        const timerArcR = R * 1.155;
        const tcx = px(-0.12);
        const tcy = py(-0.12);
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tcx, tcy, timerArcR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = ringing ? rgba(pal.highlight, 0.95) : rgba(pal.hot, 0.86);
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgba(pal.primary, 0.85);
        ctx.shadowBlur = 10;
        const start = -Math.PI / 2;
        ctx.beginPath();
        ctx.arc(tcx, tcy, timerArcR, start, start + Math.PI * 2 * Math.max(0.01, Math.min(1, tp)));
        ctx.stroke();
        ctx.restore();
      }

      const cx = baseCx;
      const cy = baseCy;

      if (activeStyle === 'neural') {
        // =========================================================================
        // 3D DOTTED J.A.R.V.I.S. NEURAL MATRIX ORB (Fibonacci particle sphere +
        // synaptic constellation web + live thinking scan wave + conclusion nodes)
        // =========================================================================
        const lattice = getNeuralLattice(coilCountNow);
        const sphereR = R * (0.87 + energy * 0.045 + hPinch * 0.08);
        const fov = 3.1;
        const yaw = outerAngleRef.current * 1.45 + hx * 0.85;
        const pitch = pitchAngleRef.current - hy * 0.7;
        const roll = hRoll * 0.65;

        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const cosX = Math.cos(pitch);
        const sinX = Math.sin(pitch);
        const cosZ = Math.cos(roll);
        const sinZ = Math.sin(roll);

        const project3D = (x0: number, y0: number, z0: number) => {
          // Rotate Y (yaw)
          const x1 = x0 * cosY + z0 * sinY;
          const z1 = -x0 * sinY + z0 * cosY;
          // Rotate X (pitch)
          const y2 = y0 * cosX - z1 * sinX;
          const z2 = y0 * sinX + z1 * cosX;
          // Rotate Z (roll)
          const x3 = x1 * cosZ - y2 * sinZ;
          const y3 = x1 * sinZ + y2 * cosZ;
          const persp = fov / (fov - z2);
          return {
            sx: px(0.18) + x3 * sphereR * persp,
            sy: py(0.18) + y3 * sphereR * persp,
            z: z2,
            persp,
            rx: x3,
            ry: y3,
          };
        };

        // Dark spherical holographic backing glow for crisp dot contrast
        const backGrad = ctx.createRadialGradient(
          px(0.12),
          py(0.12),
          sphereR * 0.05,
          px(0.12),
          py(0.12),
          sphereR * 1.06
        );
        backGrad.addColorStop(0, rgba(pal.primary, 0.28 * glowMult + energy * 0.16));
        backGrad.addColorStop(0.42, rgba(pal.deep, 0.34));
        backGrad.addColorStop(0.84, 'rgba(6, 2, 4, 0.56)');
        backGrad.addColorStop(1, 'rgba(6, 2, 4, 0)');
        ctx.fillStyle = backGrad;
        ctx.beginPath();
        ctx.arc(px(0.12), py(0.12), sphereR * 1.06, 0, Math.PI * 2);
        ctx.fill();

        // Outer subtle HUD containment orbital rings around the dotted matrix
        ctx.save();
        ctx.translate(px(0.16), py(0.16));
        ctx.rotate(innerAngleRef.current * 0.7 + hRoll * 0.4);
        ctx.strokeStyle = rgba(pal.primary, 0.32 + energy * 0.25);
        ctx.lineWidth = 1.15;
        ctx.setLineDash([8, 12, 2, 12]);
        ctx.beginPath();
        ctx.arc(0, 0, sphereR * 1.07, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Tilted glowing gyro orbit ellipse
        ctx.strokeStyle = rgba(pal.hot, 0.22 + energy * 0.28);
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.ellipse(0, 0, sphereR * 1.09, sphereR * 0.34, Math.PI * 0.18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.rotate(-innerAngleRef.current * 1.3);
        ctx.strokeStyle = rgba(pal.highlight, 0.16 + energy * 0.22);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, sphereR * 1.04, sphereR * 0.28, -Math.PI * 0.26, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Pole-to-pole scanning wave while thinking / analyzing possibilities
        const isScanning = currentState === 'thinking' || currentState === 'awake';
        const scanY = Math.sin(t * (currentState === 'thinking' ? 3.8 : 1.7)) * 0.96;

        // Project all 3D lattice points with audio + wave displacement
        const projected = lattice.points.map((pt, idx) => {
          const amp = telemetry.bins[pt.bin] || 0;
          const breath = Math.sin(t * 2.4 + pt.phase) * 0.022;
          const waveRipple =
            currentState === 'speaking'
              ? Math.sin(t * 9 - pt.y * 5 + pt.phase) * amp * 0.14
              : currentState === 'thinking'
              ? Math.exp(-Math.pow((pt.y - scanY) * 4.2, 2)) * 0.085
              : amp * 0.075;
          const radial = 1 + breath + waveRipple;
          const p = project3D(pt.x * radial, pt.y * radial, pt.z * radial);
          const scanHit = isScanning
            ? Math.exp(-Math.pow((pt.y - scanY) * 4.8, 2))
            : Math.max(0, Math.sin(t * 3.1 + pt.phase * 2) - 0.82) * 3.2;
          return {
            idx,
            pt,
            sx: p.sx,
            sy: p.sy,
            z: p.z,
            persp: p.persp,
            amp,
            scanHit,
          };
        });

        // Draw delicate synaptic constellation edges first
        ctx.save();
        ctx.lineCap = 'round';
        for (let e = 0; e < lattice.edges.length; e++) {
          const [i, j] = lattice.edges[e];
          const a = projected[i];
          const b = projected[j];
          const avgZ = (a.z + b.z) * 0.5;
          if (avgZ < -0.58) continue;
          const depthAlpha = Math.max(0, (avgZ + 0.72) / 1.72);
          const pulse = Math.max(a.scanHit, b.scanHit) * 0.55 + Math.max(a.amp, b.amp) * 0.4;
          const lineAlpha = (0.075 + depthAlpha * 0.2 + pulse * 0.36) * Math.min(1.25, glowMult);
          ctx.strokeStyle =
            pulse > 0.52 ? rgba(pal.highlight, lineAlpha) : rgba(pal.primary, lineAlpha);
          ctx.lineWidth = pulse > 0.55 ? 1.2 : 0.68;
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
        ctx.restore();

        // Inner radiant neural nucleus (rendered mid-depth)
        const nucCx = px(0.26);
        const nucCy = py(0.26);
        const nucR = sphereR * (0.29 + energy * 0.06);
        const nucGrad = ctx.createRadialGradient(nucCx, nucCy, 0, nucCx, nucCy, nucR);
        nucGrad.addColorStop(0, rgba([255, 250, 246], 0.92));
        nucGrad.addColorStop(0.28, rgba(pal.highlight, 0.72 + energy * 0.2));
        nucGrad.addColorStop(0.6, rgba(pal.primary, 0.34 + energy * 0.18));
        nucGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = nucGrad;
        ctx.beginPath();
        ctx.arc(nucCx, nucCy, nucR, 0, Math.PI * 2);
        ctx.fill();

        // Depth-sort dots back-to-front for authentic volumetric 3D sphere shading
        const sorted = [...projected].sort((a, b) => a.z - b.z);
        const sizeScale = Math.max(0.75, R / 118);

        for (let k = 0; k < sorted.length; k++) {
          const item = sorted[k];
          const depthNorm = Math.max(0, Math.min(1, (item.z + 1.05) / 2.05));
          const sparkle = item.scanHit * 0.75 + item.amp * 0.85;
          const dotR =
            item.pt.size *
            sizeScale *
            (0.44 + depthNorm * 0.88 + sparkle * 0.38) *
            (item.persp * 0.72);
          const alpha =
            (0.14 + Math.pow(depthNorm, 1.35) * 0.82 + sparkle * 0.22) *
            Math.min(1.2, glowMult);

          // Soft halo bloom on prominent front-hemisphere & pulsing neural nodes
          if (depthNorm > 0.62 || sparkle > 0.45) {
            ctx.fillStyle = rgba(
              sparkle > 0.5 ? pal.hot : pal.primary,
              alpha * (item.pt.shell === 0 ? 0.28 : 0.2)
            );
            ctx.beginPath();
            ctx.arc(item.sx, item.sy, dotR * 2.45, 0, Math.PI * 2);
            ctx.fill();
          }

          // Crisp dot core
          const dotColor =
            sparkle > 0.58 || (item.pt.shell === 2 && depthNorm > 0.5)
              ? [255, 250, 248] as [number, number, number]
              : depthNorm > 0.78
              ? pal.highlight
              : depthNorm > 0.42
              ? pal.hot
              : pal.primary;

          ctx.fillStyle = rgba(dotColor, Math.min(1, alpha));
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, Math.max(0.75, dotR), 0, Math.PI * 2);
          ctx.fill();
        }

        // Active glowing horizontal scan halo while thinking/analyzing
        if (currentState === 'thinking') {
          const ringScale = Math.sqrt(Math.max(0.08, 1 - scanY * scanY));
          const pCenter = project3D(0, scanY * 0.93, 0);
          ctx.save();
          ctx.strokeStyle = rgba(pal.highlight, 0.65);
          ctx.lineWidth = 1.6;
          ctx.shadowColor = rgba(pal.primary, 0.95);
          ctx.shadowBlur = 14 * glowMult;
          ctx.beginPath();
          ctx.ellipse(
            pCenter.sx,
            pCenter.sy,
            sphereR * ringScale * 0.95,
            Math.max(3, sphereR * ringScale * 0.22),
            roll,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }

        // Awake follow-up sweep arc around outer matrix edge
        const fProgress = followUpRef.current;
        if (fProgress > 0.005 && currentState === 'awake') {
          ctx.save();
          ctx.strokeStyle = rgba(pal.highlight, 0.92);
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          ctx.shadowColor = rgba(pal.primary, 0.95);
          ctx.shadowBlur = 12;
          const startA = -Math.PI / 2;
          ctx.beginPath();
          ctx.arc(px(0.18), py(0.18), sphereR * 1.12, startA, startA + Math.PI * 2 * fProgress);
          ctx.stroke();
          ctx.restore();
        }

        // Projected 3D Conclusion Anchor Beacons when Multi-Conclusion Matrix is active
        const nodes = conclusionNodesRef.current;
        if (nodes.length > 0) {
          const activeIdx = activeConclusionRef.current;
          const anchorProj = nodes.slice(0, 6).map((node, i) => {
            const a = lattice.anchors[i % lattice.anchors.length];
            const p = project3D(a.x, a.y, a.z);
            return { node, ...p };
          });
          anchorProj.sort((a, b) => a.z - b.z);

          for (const ap of anchorProj) {
            const isSelected = activeIdx === ap.node.index;
            const frontness = Math.max(0.28, Math.min(1, (ap.z + 1.05) / 1.85));
            const beaconR = isSelected ? 10.5 : 7.2 * (0.72 + frontness * 0.32);

            ctx.save();
            // Connector hairline back to neural nucleus
            ctx.strokeStyle = isSelected
              ? rgba(pal.highlight, 0.85)
              : rgba(pal.hot, 0.26 * frontness);
            ctx.lineWidth = isSelected ? 1.5 : 0.75;
            ctx.beginPath();
            ctx.moveTo(nucCx, nucCy);
            ctx.lineTo(ap.sx, ap.sy);
            ctx.stroke();

            if (isSelected) {
              // Pulsing target lock ring
              const pulseR = beaconR + 5 + Math.sin(t * 7) * 2.5;
              ctx.strokeStyle = rgba(pal.highlight, 0.9);
              ctx.lineWidth = 1.4;
              ctx.shadowColor = rgba(pal.primary, 1);
              ctx.shadowBlur = 16;
              ctx.beginPath();
              ctx.arc(ap.sx, ap.sy, pulseR, 0, Math.PI * 2);
              ctx.stroke();
            }

            // Beacon disc
            ctx.fillStyle = isSelected
              ? rgba(pal.primary, 0.96)
              : rgba([18, 4, 8], 0.86 * frontness);
            ctx.strokeStyle = isSelected
              ? '#ffffff'
              : rgba(pal.highlight, 0.85 * frontness);
            ctx.lineWidth = isSelected ? 1.8 : 1.2;
            ctx.beginPath();
            ctx.arc(ap.sx, ap.sy, beaconR, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Index digit inside node
            ctx.fillStyle = rgba([255, 255, 255], isSelected ? 1 : 0.92 * frontness);
            ctx.font = `600 ${isSelected ? 10 : 8.5}px ui-monospace, SFMono-Regular, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(ap.node.index), ap.sx, ap.sy + 0.5);

            // Probability tag on selected or front-most beacon
            if (isSelected || ap.z > 0.28) {
              const label = `${ap.node.probability}%`;
              ctx.font = `600 ${isSelected ? 10 : 9}px ui-monospace, SFMono-Regular, monospace`;
              ctx.textAlign = ap.sx >= cx ? 'left' : 'right';
              const tx = ap.sx + (ap.sx >= cx ? beaconR + 5 : -(beaconR + 5));
              ctx.fillStyle = isSelected ? '#ffffff' : rgba(pal.highlight, 0.88 * frontness);
              ctx.fillText(label, tx, ap.sy + 0.5);
            }
            ctx.restore();
          }
        }
      } else {
      // 4. Outer machined obsidian-titanium housing chassis (anchor plane depth 0)
      const chassisGrad = ctx.createRadialGradient(
        cx - R * (0.18 - hx * 0.14),
        cy - R * (0.22 - hy * 0.14),
        R * 0.5,
        cx,
        cy,
        R * 0.98
      );
      chassisGrad.addColorStop(0, '#1B181B');
      chassisGrad.addColorStop(0.75, '#0F0D10');
      chassisGrad.addColorStop(0.94, '#181316');
      chassisGrad.addColorStop(1, '#080709');
      ctx.fillStyle = chassisGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 232, 228, 0.14)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgba(pal.primary, 0.24 + energy * 0.3);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.895, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < coilCountNow; i++) {
        const a = (i / coilCountNow) * Math.PI * 2 + Math.PI / coilCountNow;
        const bx = cx + Math.cos(a) * R * 0.927;
        const by = cy + Math.sin(a) * R * 0.927;
        ctx.fillStyle = '#09080A';
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(2.0, R * 0.016), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 210, 205, 0.22)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      // 5. Recessed toroidal plasma channel
      const torusOuter = R * 0.855;
      const torusInner = activeStyle === 'holo' ? R * 0.725 : R * 0.615;
      const torusMid = (torusOuter + torusInner) * 0.5;
      const torusThick = torusOuter - torusInner;

      ctx.fillStyle = '#060204';
      ctx.beginPath();
      ctx.arc(cx, cy, torusOuter + 2, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      const plasmaGrad = ctx.createRadialGradient(
        cx,
        cy,
        torusInner * 0.96,
        cx,
        cy,
        torusOuter * 1.03
      );
      plasmaGrad.addColorStop(0, rgba(pal.deep, 0.45 + energy * 0.3));
      plasmaGrad.addColorStop(0.24, rgba(pal.primary, 0.68 + energy * 0.32));
      plasmaGrad.addColorStop(0.5, rgba(pal.highlight, 0.52 + energy * 0.46));
      plasmaGrad.addColorStop(0.76, rgba(pal.primary, 0.68 + energy * 0.3));
      plasmaGrad.addColorStop(1, rgba(pal.deep, 0.42 + energy * 0.25));

      ctx.strokeStyle = plasmaGrad;
      ctx.lineWidth = activeStyle === 'holo' ? torusThick * 0.42 : torusThick * 0.92;
      ctx.shadowColor = rgba(pal.primary, 0.75 + energy * 0.25);
      ctx.shadowBlur = (22 + energy * 24) * glowMult;
      ctx.beginPath();
      ctx.arc(cx, cy, torusMid, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(outerAngleRef.current * (activeStyle === 'holo' ? 1.45 : 0.8));
      for (let s = 0; s < coilCountNow; s++) {
        const baseA = (s / coilCountNow) * Math.PI * 2;
        const flicker = 0.74 + 0.26 * Math.sin(t * 6.5 + s * 1.7);
        const binAmp = telemetry.bins[(s * 5) % telemetry.bins.length] || 0;
        ctx.strokeStyle = rgba(pal.highlight, (0.34 + energy * 0.36 + binAmp * 0.35) * flicker);
        ctx.lineWidth = Math.max(1.6, torusThick * (0.16 + binAmp * 0.14));
        ctx.beginPath();
        ctx.arc(0, 0, torusMid, baseA + 0.08, baseA + (Math.PI * 2) / coilCountNow - 0.08);
        ctx.stroke();
      }
      ctx.restore();

      // 6. Style-specific outer ring structure (Machined coils / Holo HUD arcs / Plasma orbitals)
      if (activeStyle === 'reactor' || activeStyle === 'triangle') {
        ctx.save();
        ctx.translate(px(0.08), py(0.08));
        ctx.rotate(outerAngleRef.current * 0.18 + hRoll * 0.25);
        for (let i = 0; i < coilCountNow; i++) {
          const a = (i / coilCountNow) * Math.PI * 2;
          ctx.save();
          ctx.rotate(a);

          const coilW = R * (coilCountNow >= 12 ? 0.115 : 0.135);
          const innerY = -torusOuter - 3;
          const coilH = torusThick + 6;

          ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
          drawRoundedRect(ctx, -coilW * 0.62, innerY - 1, coilW * 1.24, coilH + 2, 3);
          ctx.fill();

          const metalGrad = ctx.createLinearGradient(-coilW * 0.5, 0, coilW * 0.5, 0);
          metalGrad.addColorStop(0, rgba(pal.deep, 0.95));
          metalGrad.addColorStop(0.24, '#18161A');
          metalGrad.addColorStop(0.5, '#2E292E');
          metalGrad.addColorStop(0.76, '#171518');
          metalGrad.addColorStop(1, rgba(pal.deep, 0.95));
          ctx.fillStyle = metalGrad;
          drawRoundedRect(ctx, -coilW * 0.5, innerY, coilW, coilH, 2.5);
          ctx.fill();

          ctx.strokeStyle = rgba(pal.metalTint, 0.34);
          ctx.lineWidth = 1.1;
          const grooves = 5;
          for (let g = 1; g <= grooves; g++) {
            const gy = innerY + (coilH * g) / (grooves + 1);
            ctx.beginPath();
            ctx.moveTo(-coilW * 0.42, gy);
            ctx.lineTo(coilW * 0.42, gy);
            ctx.stroke();
          }

          ctx.strokeStyle = rgba(pal.metalTint, 0.32 + energy * 0.35);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(-coilW * 0.48, innerY + 2);
          ctx.lineTo(-coilW * 0.48, innerY + coilH - 2);
          ctx.moveTo(coilW * 0.48, innerY + 2);
          ctx.lineTo(coilW * 0.48, innerY + coilH - 2);
          ctx.stroke();

          ctx.fillStyle = '#0D0B0E';
          ctx.fillRect(-coilW * 0.18, innerY + 1, coilW * 0.36, coilH - 2);
          ctx.strokeStyle = 'rgba(255, 230, 225, 0.15)';
          ctx.lineWidth = 0.7;
          ctx.strokeRect(-coilW * 0.18, innerY + 1, coilW * 0.36, coilH - 2);

          ctx.restore();
        }
        ctx.restore();
      } else if (activeStyle === 'holo') {
        // Sleek layered glowing HUD orbital bands matching the reference screenshot orb
        ctx.save();
        ctx.translate(px(0.14), py(0.14));
        ctx.rotate(-outerAngleRef.current * 0.95 + hRoll * 0.5);
        ctx.strokeStyle = rgba(pal.highlight, 0.9);
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgba(pal.primary, 0.95);
        ctx.shadowBlur = 18 * glowMult;
        for (let k = 0; k < 3; k++) {
          const sa = k * ((Math.PI * 2) / 3);
          ctx.beginPath();
          ctx.arc(0, 0, R * 0.87, sa, sa + 0.92);
          ctx.stroke();
        }
        ctx.rotate(outerAngleRef.current * 1.85);
        ctx.strokeStyle = rgba(pal.hot, 0.75);
        ctx.lineWidth = 1.6;
        ctx.setLineDash([14, 10, 3, 10]);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      } else if (activeStyle === 'plasma') {
        // Multi-axis 3D tilted orbital plasma ellipses + orbiting spark nodes
        ctx.save();
        ctx.translate(px(0.26), py(0.26));
        for (let o = 0; o < 3; o++) {
          ctx.save();
          ctx.rotate(outerAngleRef.current * (o % 2 === 0 ? 0.9 : -1.1) + (o * Math.PI) / 3 + hRoll * 0.4);
          ctx.strokeStyle = rgba(o === 0 ? pal.highlight : pal.hot, 0.55 + energy * 0.3);
          ctx.lineWidth = 1.7;
          ctx.shadowColor = rgba(pal.primary, 0.9);
          ctx.shadowBlur = 12 * glowMult;
          ctx.beginPath();
          ctx.ellipse(0, 0, R * 0.82, R * (0.28 + o * 0.08), 0, 0, Math.PI * 2);
          ctx.stroke();

          const pa = t * (2.2 + o * 0.7) * speedMult;
          const sx = Math.cos(pa) * R * 0.82;
          const sy = Math.sin(pa) * R * (0.28 + o * 0.08);
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // 7. Inner recessed chamber & 64-band live acoustic spectrum ring (depth +0.22)
      ctx.fillStyle = '#070406';
      ctx.beginPath();
      ctx.arc(cx, cy, torusInner - 1, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px(0.14), py(0.14), R * 0.565, 0, Math.PI * 2);
      ctx.stroke();

      const specBaseR = R * 0.485;
      const maxBarLen = R * 0.115;
      ctx.save();
      ctx.translate(px(0.24), py(0.24));
      for (let i = 0; i < telemetry.bins.length; i++) {
        const angle = (i / telemetry.bins.length) * Math.PI * 2 - Math.PI / 2;
        const mirrorIdx = i < 32 ? i * 2 : (63 - i) * 2;
        const amp = telemetry.bins[mirrorIdx % telemetry.bins.length] || 0;
        const idleBreath = ringing
          ? 0.36 + 0.3 * Math.sin(t * 14 + i * 0.5)
          : currentState === 'thinking'
          ? 0.24 + 0.22 * Math.sin(t * 9 + i * 0.35)
          : 0.07 + 0.03 * Math.sin(t * 2.5 + i * 0.4) + hPinch * 0.09;
        const bar = Math.max(idleBreath, amp) * maxBarLen;

        const alpha = 0.28 + Math.min(0.7, amp * 0.85 + energy * 0.2);
        ctx.strokeStyle = amp > 0.42 ? rgba(pal.highlight, alpha) : rgba(pal.hot, alpha);
        ctx.lineWidth = Math.max(1.5, R * 0.015);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(
          Math.cos(angle) * (specBaseR - bar * 0.22),
          Math.sin(angle) * (specBaseR - bar * 0.22)
        );
        ctx.lineTo(Math.cos(angle) * (specBaseR + bar), Math.sin(angle) * (specBaseR + bar));
        ctx.stroke();
      }
      ctx.restore();

      // 8. Awake / Follow-up countdown sweep arc
      const fProgress = followUpRef.current;
      if (fProgress > 0.005 && currentState === 'awake') {
        ctx.save();
        ctx.strokeStyle = rgba(pal.highlight, 0.92);
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.shadowColor = rgba(pal.primary, 0.95);
        ctx.shadowBlur = 12;
        const startA = -Math.PI / 2;
        ctx.beginPath();
        ctx.arc(px(0.28), py(0.28), R * 0.59, startA, startA + Math.PI * 2 * fProgress);
        ctx.stroke();
        ctx.restore();
      }

      // 9. Counter-rotating inner containment gimbal arcs (forward depth +0.44)
      ctx.save();
      ctx.translate(px(0.44), py(0.44));
      ctx.rotate(innerAngleRef.current - hRoll * 0.45);

      const gimbalR = R * 0.425;
      ctx.strokeStyle = rgba(pal.primary, 0.4 + energy * 0.42);
      ctx.lineWidth = 2.2;
      for (let g = 0; g < 3; g++) {
        const start = g * ((Math.PI * 2) / 3) + 0.16;
        const end = start + (Math.PI * 2) / 3 - 0.32;
        ctx.beginPath();
        ctx.arc(0, 0, gimbalR, start, end);
        ctx.stroke();
      }

      ctx.setLineDash([4, 7]);
      ctx.strokeStyle = rgba(pal.highlight, 0.22 + energy * 0.32);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.372, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      if (currentState === 'thinking') {
        ctx.save();
        ctx.rotate(innerAngleRef.current * 1.9);
        const beamGrad = ctx.createLinearGradient(-gimbalR, 0, gimbalR, 0);
        beamGrad.addColorStop(0, rgba(pal.highlight, 0));
        beamGrad.addColorStop(0.85, rgba(pal.hot, 0.85));
        beamGrad.addColorStop(1, rgba(pal.highlight, 1));
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = 3.2;
        ctx.shadowColor = rgba(pal.primary, 0.95);
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(0, 0, gimbalR + 5, -0.7, 0.7);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 10. Iconic Core Aperture (floating forward depth +0.64)
      const coreCx = px(0.64);
      const coreCy = py(0.64);
      const coreR = R * (0.315 + energy * 0.032);

      ctx.save();
      const coreGlow = ctx.createRadialGradient(
        coreCx,
        coreCy,
        coreR * 0.04,
        coreCx,
        coreCy,
        coreR * 1.32
      );
      coreGlow.addColorStop(0, rgba([255, 252, 250], 0.88 + energy * 0.12));
      coreGlow.addColorStop(0.24, rgba(pal.highlight, 0.78 + energy * 0.22));
      coreGlow.addColorStop(0.46, rgba(pal.hot, 0.76 + energy * 0.24));
      coreGlow.addColorStop(0.72, rgba(pal.deep, 0.5 + energy * 0.28));
      coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = coreGlow;
      ctx.shadowColor = rgba(pal.primary, 0.85);
      ctx.shadowBlur = (28 + energy * 28) * glowMult;
      ctx.beginPath();
      ctx.arc(coreCx, coreCy, coreR * 1.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Precision inverted rounded-triangle tungsten frame (bold glowing in Mark VI style)
      if (activeStyle !== 'holo') {
        ctx.save();
        ctx.translate(coreCx, coreCy);
        ctx.rotate(Math.PI + hRoll * 0.18 + (activeStyle === 'plasma' ? innerAngleRef.current * 0.35 : 0));
        const triR = activeStyle === 'triangle' ? R * 0.42 : R * 0.295;
        ctx.beginPath();
        for (let v = 0; v < 3; v++) {
          const a1 = (v * Math.PI * 2) / 3 - Math.PI / 2;
          const a2 = ((v + 1) * Math.PI * 2) / 3 - Math.PI / 2;
          const x1 = Math.cos(a1) * triR;
          const y1 = Math.sin(a1) * triR;
          const x2 = Math.cos(a2) * triR;
          const y2 = Math.sin(a2) * triR;
          const mx = (x1 + x2) * 0.5;
          const my = (y1 + y2) * 0.5;
          if (v === 0) ctx.moveTo(mx, my);
          ctx.quadraticCurveTo(
            x2 * 1.06,
            y2 * 1.06,
            (x2 + Math.cos(((v + 2) * Math.PI * 2) / 3 - Math.PI / 2) * triR) * 0.5,
            (y2 + Math.sin(((v + 2) * Math.PI * 2) / 3 - Math.PI / 2) * triR) * 0.5
          );
        }
        ctx.closePath();
        if (activeStyle === 'triangle') {
          ctx.fillStyle = rgba(pal.highlight, 0.22 + energy * 0.22);
          ctx.fill();
          ctx.shadowColor = rgba(pal.primary, 0.95);
          ctx.shadowBlur = 20 * glowMult;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(3, R * 0.03);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(18, 10, 12, 0.72)';
          ctx.lineWidth = Math.max(2.5, R * 0.022);
          ctx.stroke();
          ctx.strokeStyle = rgba(pal.highlight, 0.42 + energy * 0.4);
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Holo Ring crisp center double-arc monogram ring
        ctx.save();
        ctx.translate(coreCx, coreCy);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2.8, R * 0.028);
        ctx.lineCap = 'round';
        ctx.shadowColor = rgba(pal.primary, 0.9);
        ctx.shadowBlur = 16 * glowMult;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.25, -Math.PI * 0.72, Math.PI * 0.82);
        ctx.stroke();
        ctx.strokeStyle = rgba(pal.highlight, 0.85);
        ctx.lineWidth = Math.max(1.8, R * 0.016);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.16, Math.PI * 0.15, Math.PI * 1.65);
        ctx.stroke();
        ctx.restore();
      }

      // 3 Heavy machined struts locking core to inner housing (mechanical Mark III / VI only)
      if (activeStyle !== 'holo' && activeStyle !== 'plasma') {
        ctx.save();
        ctx.translate(px(0.32), py(0.32));
        for (let s = 0; s < 3; s++) {
          const a = (s * Math.PI * 2) / 3 - Math.PI / 2;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = '#120E10';
          ctx.beginPath();
          ctx.moveTo(-R * 0.024, -torusInner - 2);
          ctx.lineTo(R * 0.024, -torusInner - 2);
          ctx.lineTo(R * 0.015, -R * 0.255);
          ctx.lineTo(-R * 0.015, -R * 0.255);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = rgba(pal.metalTint, 0.22 + energy * 0.25);
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // Innermost white-hot fusion seed (highest holographic depth +0.86)
      const seedCx = px(0.86);
      const seedCy = py(0.86);
      const seedR = R * (0.14 + energy * 0.036);
      const seedGrad = ctx.createRadialGradient(seedCx, seedCy, 0, seedCx, seedCy, seedR);
      seedGrad.addColorStop(0, '#FFFFFF');
      seedGrad.addColorStop(0.45, rgba(pal.highlight, 0.96));
      seedGrad.addColorStop(0.8, rgba(pal.hot, 0.82 + energy * 0.18));
      seedGrad.addColorStop(1, rgba(pal.primary, 0));
      ctx.fillStyle = seedGrad;
      ctx.beginPath();
      ctx.arc(seedCx, seedCy, seedR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = rgba(pal.highlight, 0.36 + energy * 0.42);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(seedCx, seedCy, R * 0.165, 0, Math.PI * 2);
      ctx.stroke();

      // Specular glass reflection sweep shifting subtly with hand angle
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.89, 0, Math.PI * 2);
      ctx.clip();
      const glassGrad = ctx.createLinearGradient(
        cx - R + hx * R * 0.45,
        cy - R + hy * R * 0.45,
        cx + R * 0.5,
        cy + R * 0.6
      );
      glassGrad.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
      glassGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.012)');
      glassGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
      glassGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [handPoseRef]);

  const ariaLabel = isRinging
    ? 'Dismiss active timer or alarm alert'
    : state === 'idle'
    ? 'Start J.A.R.V.I.S. continuous wake-word listening'
    : state === 'listening'
    ? 'Wake J.A.R.V.I.S. immediately for a voice command'
    : state === 'speaking'
    ? 'Interrupt J.A.R.V.I.S. speech'
    : state === 'awake'
    ? 'J.A.R.V.I.S. is listening for your command. Click to return to standby.'
    : 'Arc Reactor control';

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={handleButtonClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      aria-label={ariaLabel}
      title="Tap to talk · Drag to spin the Arc Reactor"
      className={`group relative flex items-center justify-center rounded-full cursor-grab active:cursor-grabbing select-none touch-none will-change-transform focus-visible:outline-2 focus-visible:outline-red-500 focus-visible:outline-offset-8 ${
        sizeClassName ||
        'w-[min(64vw,320px)] h-[min(64vw,320px)] lg:w-[min(37vh,340px)] lg:h-[min(37vh,340px)] xl:w-[min(42vh,385px)] xl:h-[min(42vh,385px)]'
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />
    </button>
  );
}
