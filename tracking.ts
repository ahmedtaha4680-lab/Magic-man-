import * as THREE from 'three';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';

export type Gesture = 'none' | 'open' | 'fist' | 'point' | 'peace' | 'three' | 'horns';

export interface TrackResult {
  present: boolean;
  gesture: Gesture;
  x: number; // palm, screen space 0..1 (already mirrored)
  y: number;
  tipX: number; // index fingertip
  tipY: number;
  pose: THREE.Vector3[]; // metric landmarks in camera-ish space
  raw: NormalizedLandmark[] | null;
}

const WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm',
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm',
];
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export class HandTracker {
  video: HTMLVideoElement | null = null;
  landmarker: HandLandmarker | null = null;
  stream: MediaStream | null = null;
  latest: TrackResult;
  private lastTime = -1;
  private ext = [false, false, false, false];
  private busy = false;
  running = false;
  lostFrames = 0;

  constructor() {
    this.latest = this.empty();
  }

  private empty(): TrackResult {
    const pose: THREE.Vector3[] = [];
    for (let i = 0; i < 21; i++) pose.push(new THREE.Vector3());
    return { present: false, gesture: 'none', x: 0.5, y: 0.5, tipX: 0.5, tipY: 0.5, pose, raw: null };
  }

  async start(video: HTMLVideoElement, onStatus: (s: string) => void) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocamera');
    onStatus('camera');
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video = video;
    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play().catch(() => {});
    onStatus('model');
    let vision: any = null;
    for (const u of WASM_URLS) {
      try {
        vision = await FilesetResolver.forVisionTasks(u);
        break;
      } catch {
        /* try next */
      }
    }
    if (!vision) throw new Error('wasm');
    const make = (delegate: 'GPU' | 'CPU') =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
    try {
      this.landmarker = await make('GPU');
    } catch {
      this.landmarker = await make('CPU');
    }
    this.running = true;
    onStatus('ready');
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    try {
      this.landmarker?.close();
    } catch {
      /* ignore */
    }
    this.landmarker = null;
  }

  step() {
    const v = this.video;
    if (!this.running || !this.landmarker || !v || v.readyState < 2 || this.busy) return;
    if (v.currentTime === this.lastTime) return;
    this.lastTime = v.currentTime;
    this.busy = true;
    try {
      const res = this.landmarker.detectForVideo(v, performance.now());
      if (res.landmarks && res.landmarks.length > 0) {
        this.lostFrames = 0;
        this.process(res.landmarks[0], res.worldLandmarks[0], v.videoWidth / Math.max(1, v.videoHeight));
      } else {
        this.lostFrames++;
        if (this.lostFrames > 4) {
          this.latest.present = false;
          this.latest.raw = null;
          this.latest.gesture = 'none';
        }
      }
    } catch {
      /* ignore frame errors */
    }
    this.busy = false;
  }

  private process(lm: NormalizedLandmark[], wl: { x: number; y: number; z: number }[], aspect: number) {
    const L = this.latest;
    L.present = true;
    L.raw = lm;
    const d2 = (a: number, b: number) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
    const tips = [8, 12, 16, 20];
    const mcps = [5, 9, 13, 17];
    for (let i = 0; i < 4; i++) {
      const dm = d2(0, mcps[i]) + 1e-6;
      const ratio = d2(0, tips[i]) / dm;
      this.ext[i] = this.ext[i] ? ratio > 1.42 : ratio > 1.65;
    }
    const [i, m, r, p] = this.ext;
    let g: Gesture = 'none';
    if (i && m && r && p) g = 'open';
    else if (!i && !m && !r && !p) g = 'fist';
    else if (i && !m && !r && !p) g = 'point';
    else if (i && m && !r && !p) g = 'peace';
    else if (i && m && r && !p) g = 'three';
    else if (i && !m && !r && p) g = 'horns';
    L.gesture = g;
    // palm center
    let cx = 0;
    let cy = 0;
    for (const k of [0, 5, 9, 13, 17]) {
      cx += lm[k].x;
      cy += lm[k].y;
    }
    cx /= 5;
    cy /= 5;
    const amp = 1.45;
    const cl = (v: number) => Math.min(0.97, Math.max(0.03, v));
    L.x = cl(0.5 + (1 - cx - 0.5) * amp);
    L.y = cl(0.5 + (cy - 0.5) * amp);
    L.tipX = cl(0.5 + (1 - lm[8].x - 0.5) * amp);
    L.tipY = cl(0.5 + (lm[8].y - 0.5) * amp);
    for (let k = 0; k < 21; k++) {
      // mirrored selfie view, camera looks toward -Z
      L.pose[k].set(-wl[k].x, -wl[k].y, -wl[k].z);
    }
  }
}

export function drawSkeleton(ctx: CanvasRenderingContext2D, lm: NormalizedLandmark[] | null, w: number, h: number, color: string) {
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(lm[a].x * w, lm[a].y * h);
    ctx.lineTo(lm[b].x * w, lm[b].y * h);
  }
  ctx.stroke();
  ctx.fillStyle = '#fff';
  for (const p of lm) {
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}
