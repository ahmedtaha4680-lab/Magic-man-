import { useCallback, useEffect, useRef, useState } from "react";
import { Game, GESTURE_SPELL } from "./game/engine";
import type { Hud, SpellId } from "./game/engine";
import { HandTracker, drawSkeleton } from "./game/tracking";
import type { Gesture } from "./game/tracking";

const SPELLS: {
  id: SpellId;
  ar: string;
  en: string;
  icon: string;
  gesture: string;
  how: string;
  color: string;
}[] = [
  { id: "fireball", ar: "كرة نار", en: "FIREBALL", icon: "🔥", gesture: "✋", how: "افتح كفك وسيبه يتشحن، وبعدين اقفل إيدك أو اضرب بيها لقدام", color: "#ff8a2a" },
  { id: "lightning", ar: "برق", en: "LIGHTNING", icon: "⚡", gesture: "✌️", how: "ارفع صباعين (السبابة والوسطى) ووجّه ناحية الأعداء", color: "#7aa8ff" },
  { id: "cleave", ar: "شق", en: "CLEAVE", icon: "🌙", gesture: "☝️", how: "شاور بصباع واحد، ارسم خط في الهوا وبعدين سيب الإشارة", color: "#ffd36b" },
  { id: "explosion", ar: "انفجار", en: "EXPLOSION", icon: "💥", gesture: "✊", how: "اقفل إيدك وانزل بيها لتحت بسرعة (ضربة أرض)", color: "#ff5a2a" },
  { id: "frost", ar: "صقيع", en: "FROST", icon: "❄️", gesture: "٣☝", how: "ارفع ٣ صوابع (السبابة والوسطى والبنصر) وبس الخنصر مقفول", color: "#6ac8ff" },
  { id: "meteor", ar: "شهب", en: "METEORS", icon: "☄️", gesture: "🤘", how: "السبابة والخنصر مرفوعين (إشارة الروك) — الشهب هتنزل من السما", color: "#ff6a3a" },
];

const isMobile = () =>
  /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent) || Math.min(window.innerWidth, window.innerHeight) < 700;

type Phase = "menu" | "loading" | "playing";

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pipCanvasRef = useRef<HTMLCanvasElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const [phase, setPhase] = useState<Phase>("menu");
  const [mode, setMode] = useState<"camera" | "touch">("touch");
  const [hud, setHud] = useState<Hud | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [showHelp, setShowHelp] = useState(false);
  const [selected, setSelected] = useState<SpellId>("fireball");
  const [pip, setPip] = useState(true);
  const [webglFail, setWebglFail] = useState(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // ---- create the game once
  useEffect(() => {
    const canvas = canvasRef.current!;
    let game: Game;
    try {
      game = new Game(canvas, {
        mobile: isMobile(),
        onHud: (h) => setHud(h),
        onAim: (x, y, vis, g: Gesture) => {
          const el = reticleRef.current;
          const wrap = wrapRef.current;
          if (!el || !wrap) return;
          el.style.opacity = vis ? "1" : "0";
          el.style.transform = `translate(${x * wrap.clientWidth}px, ${y * wrap.clientHeight}px)`;
          const sp = GESTURE_SPELL[g];
          const c = SPELLS.find((s) => s.id === sp)?.color ?? "#ffffff";
          el.style.setProperty("--rc", c);
        },
      });
    } catch (e) {
      console.error(e);
      setWebglFail(true);
      return;
    }
    gameRef.current = game;
    game.start();
    const onResize = () => game.resize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      game.dispose();
    };
  }, []);

  // ---- webcam picture-in-picture skeleton overlay
  useEffect(() => {
    if (mode !== "camera" || phase !== "playing") return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const c = pipCanvasRef.current;
      const t = trackerRef.current;
      if (!c || !t) return;
      const v = videoRef.current;
      if (v && v.videoWidth && c.width !== v.videoWidth) {
        c.width = v.videoWidth;
        c.height = v.videoHeight;
      }
      const ctx = c.getContext("2d");
      if (ctx) drawSkeleton(ctx, t.latest.raw, c.width, c.height, "#ffcf5a");
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode, phase]);

  const begin = useCallback((m: "camera" | "touch") => {
    const g = gameRef.current;
    if (!g) return;
    setMode(m);
    g.sfx.init();
    g.active = true;
    g.restart();
    g.setTouch(false, 0.5, 0.5);
    setPhase("playing");
  }, []);

  const startCamera = useCallback(async () => {
    const g = gameRef.current;
    if (!g || !videoRef.current) return;
    setError("");
    setPhase("loading");
    setStatus("بنطلب إذن الكاميرا...");
    g.sfx.init();
    const tracker = new HandTracker();
    try {
      await tracker.start(videoRef.current, (s) => {
        if (s === "camera") setStatus("بنفتح الكاميرا...");
        if (s === "model") setStatus("بنحمّل نموذج تتبع اليد (مرة واحدة)...");
        if (s === "ready") setStatus("جاهز!");
      });
      trackerRef.current = tracker;
      g.setTracker(tracker);
      begin("camera");
    } catch (e: any) {
      console.error(e);
      tracker.stop();
      trackerRef.current = null;
      g.setTracker(null);
      const name = e?.name || e?.message || "";
      setError(
        name === "NotAllowedError" || name === "PermissionDeniedError"
          ? "الكاميرا اتمنعت. اسمح للموقع باستخدام الكاميرا من إعدادات المتصفح وجرب تاني، أو العب باللمس."
          : name === "nocamera"
            ? "الكاميرا مش متاحة هنا (لازم الموقع يفتح عبر HTTPS). تقدر تلعب باللمس."
            : "حصلت مشكلة في تشغيل تتبع اليد (تأكد من اتصال الإنترنت لتحميل النموذج). تقدر تلعب باللمس.",
      );
      setPhase("menu");
    }
  }, [begin]);

  const startTouch = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    trackerRef.current?.stop();
    trackerRef.current = null;
    g.setTracker(null);
    begin("touch");
  }, [begin]);

  const backToMenu = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    g.active = false;
    g.restart();
    g.active = false;
    trackerRef.current?.stop();
    trackerRef.current = null;
    g.setTracker(null);
    setPhase("menu");
    setHud(null);
  }, []);

  // ---- touch input
  const onPointer = (e: React.PointerEvent, down?: boolean) => {
    const g = gameRef.current;
    const wrap = wrapRef.current;
    if (!g || !wrap || phase !== "playing" || modeRef.current !== "touch") return;
    const r = wrap.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (down === true) {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      g.setTouch(true, x, y);
    } else if (down === false) g.setTouch(false, x, y);
    else if (g.touch.active) g.setTouch(true, x, y);
  };

  const pickSpell = (id: SpellId) => {
    setSelected(id);
    gameRef.current?.selectSpell(id);
  };

  const activeSpell = hud?.spell ?? null;
  const spellInfo = SPELLS.find((s) => s.id === (mode === "touch" ? selected : activeSpell));
  const dead = hud?.state === "gameover";

  return (
    <div ref={wrapRef} dir="ltr" className="relative w-full h-full overflow-hidden bg-[#0b0714] text-white select-none">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />

      {webglFail && (
        <div className="absolute inset-0 flex items-center justify-center p-8 text-center bg-black/90 z-50" dir="rtl">
          <p className="text-lg">الجهاز أو المتصفح ده مش بيدعم WebGL، جرب متصفح تاني (Chrome / Safari حديث).</p>
        </div>
      )}

      {/* camera preview (always mounted so the stream can attach) */}
      <div
        className={`absolute z-20 left-2 overflow-hidden rounded-xl border-2 border-[#d9a441]/80 shadow-[0_0_18px_rgba(255,180,60,0.35)] bg-black transition-opacity ${
          mode === "camera" && phase !== "menu" && pip ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 10px)", width: "min(34vw, 190px)", aspectRatio: "4/3" }}
      >
        <div className="absolute inset-0" style={{ transform: "scaleX(-1)" }}>
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />
          <canvas ref={pipCanvasRef} className="absolute inset-0 w-full h-full" />
        </div>
        <div className="absolute top-1 right-1 text-[10px] px-1.5 py-0.5 rounded bg-black/60 text-amber-200" dir="rtl">
          {hud?.present ? "✋ شايف إيدك" : "ورّيني إيدك"}
        </div>
      </div>

      {/* Atmosphere */}
      <div className="absolute inset-0 vignette pointer-events-none z-10" />
      {hud && hud.hurt > 0 && <div key={hud.hurt} className="absolute inset-0 hurt-flash pointer-events-none z-30" />}

      {/* Touch layer + reticle */}
      <div
        className="absolute inset-0 z-10"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => onPointer(e, true)}
        onPointerMove={(e) => onPointer(e)}
        onPointerUp={(e) => onPointer(e, false)}
        onPointerCancel={(e) => onPointer(e, false)}
      >
        <div ref={reticleRef} className="reticle" style={{ opacity: 0 }} />
      </div>

      {/* HUD */}
      {phase === "playing" && hud && (
        <>
          <div className="absolute top-0 inset-x-0 z-20 px-2 pointer-events-none" style={{ paddingTop: "calc(env(safe-area-inset-top) + 8px)" }}>
            <div className="flex items-start justify-between gap-2">
              {/* spell medallions */}
              <div className="flex gap-1.5 pointer-events-auto">
                {SPELLS.map((s) => {
                  const isActive = activeSpell === s.id;
                  const isSel = mode === "touch" && selected === s.id;
                  return (
                    <button
                      key={s.id}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => pickSpell(s.id)}
                      className={`medallion flex flex-col items-center justify-center w-[46px] h-[46px] sm:w-14 sm:h-14 ${isActive ? "active" : ""} ${isSel ? "active" : ""}`}
                      style={{ ["--glow" as any]: s.color }}
                    >
                      <span className="text-xl sm:text-2xl leading-none">{s.icon}</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col items-end gap-1 pointer-events-auto">
                <div className="flex gap-1.5">
                  <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setShowHelp(true)} className="btn-ghost w-9 h-9 text-lg">📖</button>
                  {mode === "camera" && (
                    <button onPointerDown={(e) => e.stopPropagation()} onClick={() => setPip((p) => !p)} className="btn-ghost w-9 h-9 text-lg">📷</button>
                  )}
                  <button onPointerDown={(e) => e.stopPropagation()} onClick={backToMenu} className="btn-ghost w-9 h-9 text-lg">✕</button>
                </div>
              </div>
            </div>

            <div className="mt-2 flex items-start justify-between gap-3">
              <div className="flex-1 max-w-[260px]">
                <div className="h-3.5 rounded-full bg-black/60 border border-red-300/40 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-red-700 to-red-400 transition-[width] duration-200" style={{ width: `${hud.hp}%` }} />
                </div>
                <div className="h-2.5 mt-1 rounded-full bg-black/60 border border-sky-300/40 overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-indigo-500 to-cyan-300 transition-[width] duration-100" style={{ width: `${hud.mana}%` }} />
                </div>
              </div>
              <div className="text-right" dir="rtl">
                <div className="font-fantasy font-black text-2xl gold-text leading-none">{hud.score.toLocaleString("en")}</div>
                <div className="text-[11px] text-amber-100/90 spell-caption">
                  موجة {hud.wave} • أعداء {hud.enemies} • أبراج {hud.towers}%
                </div>
                {hud.combo > 1 && <div className="text-sm font-extrabold text-orange-300 spell-caption">كومبو ×{hud.combo}</div>}
              </div>
            </div>

            {spellInfo && (
              <div className="mt-2 text-center" dir="rtl">
                <div className="font-fantasy text-sm tracking-[0.25em] text-amber-100/90 spell-caption">{spellInfo.en}</div>
                <div className="text-xs italic text-amber-50/80 spell-caption">
                  {mode === "touch" ? "المس الشاشة واسحب للتصويب • " : ""}
                  {spellInfo.how}
                </div>
              </div>
            )}
          </div>

          {hud.charge > 0 && (
            <div className="absolute z-20 left-1/2 -translate-x-1/2 bottom-24 w-40 h-2 rounded bg-black/50 overflow-hidden pointer-events-none">
              <div className="h-full bg-gradient-to-r from-orange-500 to-yellow-200" style={{ width: `${hud.charge * 100}%` }} />
            </div>
          )}

          {mode === "camera" && !hud.present && !dead && (
            <div className="absolute z-20 inset-x-0 top-[38%] text-center pointer-events-none" dir="rtl">
              <div className="inline-block px-4 py-2 rounded-2xl bg-black/55 border border-amber-300/40 text-amber-100 font-bold floaty">
                ✋ ارفع إيدك قدام الكاميرا
              </div>
            </div>
          )}

          {hud.banner && !dead && (
            <div key={hud.banner} className="absolute z-20 inset-x-0 top-[24%] text-center pointer-events-none banner-pop" dir="rtl">
              <div className="text-sm tracking-[0.4em] text-amber-100 font-fantasy">WAVE</div>
              <div className="gold-text font-black text-6xl font-fantasy">الموجة {hud.banner}</div>
            </div>
          )}

          {mode === "touch" && (
            <div className="absolute z-20 bottom-3 inset-x-0 text-center text-[11px] text-white/70 pointer-events-none spell-caption" dir="rtl">
              اختار التعويذة من فوق، وبعدين المس الشاشة (اضغط مطوّلاً للشحن / اسحب للتصويب)
            </div>
          )}
        </>
      )}

      {/* Game over */}
      {phase === "playing" && dead && hud && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm" dir="rtl">
          <div className="text-center px-8 py-8 rounded-3xl bg-[#1a1026]/90 border border-amber-400/40 max-w-[88vw]">
            <div className="text-5xl mb-2">💀</div>
            <h2 className="gold-text font-black text-4xl mb-2">انتهت المعركة</h2>
            <p className="text-amber-100/90 mb-1">النقاط: <b className="text-2xl">{hud.score.toLocaleString("en")}</b></p>
            <p className="text-amber-100/80 mb-5 text-sm">وصلت للموجة {hud.wave} • قتلت {hud.kills} عدو</p>
            <div className="flex gap-3 justify-center">
              <button className="btn-magic px-6 py-3 text-lg" onClick={() => gameRef.current?.restart()}>العب تاني</button>
              <button className="btn-ghost px-5 py-3" onClick={backToMenu}>القائمة</button>
            </div>
          </div>
        </div>
      )}

      {/* Help / spellbook */}
      {showHelp && <SpellBook onClose={() => setShowHelp(false)} mode={mode} />}

      {/* Menu */}
      {phase !== "playing" && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center px-5 text-center bg-gradient-to-b from-black/60 via-[#1a0e2b]/55 to-black/75 overflow-y-auto" dir="rtl">
          <div className="w-full max-w-md py-6">
            <div className="text-5xl floaty mb-1">🧙‍♂️</div>
            <div className="font-fantasy text-[13px] tracking-[0.5em] text-amber-100/90">ARCANE HANDS</div>
            <h1 className="gold-text font-black text-5xl leading-tight mb-1">سحر اليدين</h1>
            <p className="text-amber-50/90 text-[15px] mb-4">
              إنت الساحر. اعمل حركات بإيدك قدام الكاميرا عشان تطلّع نار وبرق وشهب، وسيبها تدمّر كل حاجة!
            </p>

            <div className="grid grid-cols-3 gap-2 mb-5">
              {SPELLS.map((s) => (
                <div key={s.id} className="rounded-2xl bg-black/40 border border-amber-300/25 py-2 px-1">
                  <div className="text-2xl leading-none">{s.gesture}</div>
                  <div className="text-lg leading-none mt-1">{s.icon}</div>
                  <div className="text-[12px] font-bold text-amber-100 mt-1">{s.ar}</div>
                </div>
              ))}
            </div>

            {error && <div className="mb-3 text-sm text-red-200 bg-red-900/40 border border-red-400/40 rounded-xl p-3">{error}</div>}

            {phase === "loading" ? (
              <div className="py-4">
                <div className="mx-auto w-10 h-10 rounded-full border-4 border-amber-300/30 border-t-amber-300 animate-spin" />
                <div className="mt-3 text-amber-100 font-bold">{status}</div>
                <div className="text-xs text-amber-100/70 mt-1">لو ظهر طلب إذن الكاميرا اضغط «سماح»</div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <button onClick={startCamera} className="btn-magic w-full py-4 text-xl">🖐️ ابدأ بالكاميرا (تتبع اليد)</button>
                <button onClick={startTouch} className="btn-ghost w-full py-3 text-base">👆 العب باللمس (بدون كاميرا)</button>
                <button onClick={() => setShowHelp(true)} className="text-amber-200/80 text-sm underline underline-offset-4">📖 كتاب التعاويذ</button>
              </div>
            )}
            <p className="mt-4 text-[11px] text-white/50 leading-relaxed">
              نصيحة: اقعد في مكان منوّر، وخلي إيدك واضحة قدام الكاميرا الأمامية. الفيديو مش بيتخزن ولا بيتبعت لأي مكان — كل حاجة بتتحلل على جهازك.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function SpellBook({ onClose, mode }: { onClose: () => void; mode: string }) {
  return (
    <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl" onPointerDown={(e) => e.stopPropagation()}>
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl bg-[#1a1026] border border-amber-400/40 p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="gold-text font-black text-2xl">📖 كتاب التعاويذ</h3>
          <button onClick={onClose} className="btn-ghost w-9 h-9 text-lg">✕</button>
        </div>
        <div className="flex flex-col gap-2.5">
          {SPELLS.map((s) => (
            <div key={s.id} className="flex items-center gap-3 rounded-2xl bg-black/35 border border-white/10 p-2.5">
              <div className="medallion w-12 h-12 shrink-0 flex items-center justify-center text-2xl" style={{ ["--glow" as any]: s.color }}>{s.icon}</div>
              <div className="flex-1">
                <div className="font-bold text-amber-100">
                  {s.ar} <span className="font-fantasy text-[10px] tracking-widest text-amber-200/60">{s.en}</span>
                </div>
                <div className="text-[12.5px] text-white/75 leading-snug">{s.how}</div>
              </div>
              <div className="text-3xl w-12 text-center">{s.gesture}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 text-[12px] text-white/60 leading-relaxed">
          • حرّك إيدك ناحية حافة الشاشة عشان تلف الكاميرا.<br />
          • الأعداء بتتجمد بالصقيع، وأي انفجار بيكسرهم وبيعمل ضرر مضاعف.<br />
          • اضرب الأبراج والأشجار وشوف الدمار! المانا بتتجدد مع الوقت.
          {mode === "touch" && <><br />• في وضع اللمس: اختار التعويذة من الأيقونات وبعدين اضغط على الشاشة.</>}
        </div>
        <button onClick={onClose} className="btn-magic w-full mt-4 py-3 text-lg">تمام</button>
      </div>
    </div>
  );
}
