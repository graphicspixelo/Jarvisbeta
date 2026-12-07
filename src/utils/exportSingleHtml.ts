import type { JarvisSettings } from '../types';

/**
 * Generates a self-contained single-file index.html containing the glowing red
 * Arc Reactor canvas, continuous Web Speech API wake-word listener, Web Audio
 * chimes + vocal resonance playback, and server proxy calls to /api/jarvis/*.
 */
export function buildStandaloneIndexHtml(settings: JarvisSettings, apiOrigin: string): string {
  const safeOrigin = apiOrigin.replace(/\/+$/, '');
  const wakeWordsJson = JSON.stringify(settings.customWakeWords);
  const voiceName = JSON.stringify(settings.studioVoice);
  const formOfAddress = JSON.stringify(settings.formOfAddress);
  const lang = JSON.stringify(settings.recognitionLang);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>J.A.R.V.I.S. — Single-File Voice Assistant</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=DM+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #060608;
      --surface: #0c0c10;
      --border: rgba(255, 255, 255, 0.08);
      --text: #f4f2f2;
      --muted: #8e878a;
      --accent: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: var(--bg); color: var(--text); font-family: "DM Sans", system-ui, sans-serif; }
    body { display: flex; flex-direction: column; overflow: hidden; }
    header {
      height: 56px; padding: 0 24px; display: flex; align-items: center; justify-content: space-between;
      border-bottom: 1px solid var(--border); background: rgba(6, 6, 8, 0.9);
    }
    .brand { font-family: "Chakra Petch", sans-serif; font-weight: 700; letter-spacing: 0.14em; font-size: 16px; }
    .btn {
      font: 500 13px/1 "DM Sans", sans-serif; padding: 9px 16px; border-radius: 8px; border: 1px solid transparent;
      cursor: pointer; transition: background 150ms ease, border-color 150ms ease; white-space: nowrap;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-primary:hover { background: #dc2626; }
    .btn-stop { background: rgba(239,68,68,0.16); border-color: rgba(239,68,68,0.45); color: #fecaca; }
    main { flex: 1; display: grid; grid-template-columns: 1fr 380px; min-height: 0; }
    @media (max-width: 960px) { main { grid-template-columns: 1fr; overflow-y: auto; } aside { min-height: 300px; border-left: 0; border-top: 1px solid var(--border); } }
    .stage {
      display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 28px 24px 24px;
      background: radial-gradient(circle at 50% 44%, rgba(160, 18, 28, 0.14), rgba(6, 6, 8, 0) 58%);
    }
    .reactor-btn {
      background: none; border: 0; padding: 0; border-radius: 9999px; cursor: pointer;
      width: min(72vw, 420px); height: min(72vw, 420px); display: grid; place-items: center;
    }
    canvas { width: 100%; height: 100%; display: block; }
    .status { text-align: center; max-width: 580px; min-height: 64px; }
    .status-label { font-family: "Chakra Petch", sans-serif; font-size: 13px; letter-spacing: 0.08em; color: #fca5a5; }
    .caption { margin-top: 8px; font-size: 15px; line-height: 1.5; color: #e5dfe1; }
    .composer {
      width: 100%; max-width: 560px; display: flex; gap: 8px; padding: 6px;
      background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    }
    .composer input {
      flex: 1; background: transparent; border: 0; color: var(--text); padding: 8px 12px; font-size: 14px; outline: none;
    }
    aside { display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--surface); min-height: 0; }
    .aside-head { padding: 16px 20px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
    .aside-head h2 { font-family: "Chakra Petch", sans-serif; font-size: 14px; letter-spacing: 0.06em; }
    .log { flex: 1; overflow-y: auto; padding: 16px 20px; list-style: none; }
    .log li { padding: 14px 0; border-bottom: 1px solid var(--border); }
    .log .meta { font: 400 11px/1 "IBM Plex Mono", monospace; color: var(--muted); margin-bottom: 6px; display: flex; gap: 8px; }
    .log .who-model { color: #f87171; font-family: "Chakra Petch", sans-serif; font-weight: 600; }
    .log .body { font-size: 14px; line-height: 1.55; color: #ece6e8; }
    .err { color: #fca5a5; font-size: 12px; margin-top: 8px; text-align: center; }
  </style>
</head>
<body>
  <header>
    <div class="brand">J.A.R.V.I.S.</div>
    <button id="toggleBtn" class="btn btn-primary" type="button">Start listening</button>
  </header>
  <main>
    <section class="stage">
      <div style="height:4px"></div>
      <button id="reactorBtn" class="reactor-btn" type="button" aria-label="Toggle J.A.R.V.I.S. wake listening">
        <canvas id="reactor"></canvas>
      </button>
      <div class="status">
        <div id="stateLabel" class="status-label">Standby · Say "Jarvis" or "Hey Jarvis"</div>
        <div id="caption" class="caption">Press Start listening or click the Arc Reactor to begin.</div>
        <div id="errorLine" class="err" role="alert"></div>
      </div>
      <form id="composer" class="composer">
        <input id="cmdInput" type="text" placeholder='Type a command or say "Hey Jarvis"...' autocomplete="off" />
        <button class="btn btn-primary" type="submit">Send</button>
      </form>
    </section>
    <aside>
      <div class="aside-head">
        <h2>Transcript</h2>
        <button id="clearBtn" class="btn" style="background:transparent;color:var(--muted);padding:6px 10px" type="button">Clear</button>
      </div>
      <ol id="log" class="log"></ol>
    </aside>
  </main>
  <script>
    (function () {
      // Uses the same-origin Express proxy by default (with fallback to exported app origin)
      const API_BASE = window.location.protocol.startsWith("http") && window.location.pathname === "/"
        ? ""
        : ${JSON.stringify(safeOrigin)};
      const WAKE_WORDS = ${wakeWordsJson};
      const VOICE_NAME = ${voiceName};
      const FORM_OF_ADDRESS = ${formOfAddress};
      const REC_LANG = ${lang};

      const canvas = document.getElementById("reactor");
      const ctx = canvas.getContext("2d");
      const toggleBtn = document.getElementById("toggleBtn");
      const reactorBtn = document.getElementById("reactorBtn");
      const stateLabel = document.getElementById("stateLabel");
      const caption = document.getElementById("caption");
      const errorLine = document.getElementById("errorLine");
      const composer = document.getElementById("composer");
      const cmdInput = document.getElementById("cmdInput");
      const logEl = document.getElementById("log");
      const clearBtn = document.getElementById("clearBtn");

      let state = "idle";
      let shouldListen = false;
      let isBusy = false;
      let isSpeaking = false;
      let awakeTimer = null;
      let recognition = null;
      let audioCtx = null;
      let analyser = null;
      let activeSource = null;
      let shockwaves = [];
      let history = [];
      const bins = new Float32Array(64);
      const freqBuf = new Uint8Array(128);

      function setState(next, text) {
        state = next;
        const labels = {
          idle: 'Standby · Say "Jarvis" or "Hey Jarvis"',
          listening: 'Listening · Waiting for "Jarvis" or "Hey Jarvis"',
          awake: "Awake · Speak your command",
          thinking: "Thinking · Gemini Flash",
          speaking: "Speaking · J.A.R.V.I.S."
        };
        stateLabel.textContent = labels[next] || next;
        if (typeof text === "string") caption.textContent = text;
        toggleBtn.textContent = shouldListen ? "Stop listening" : "Start listening";
        toggleBtn.className = "btn " + (shouldListen ? "btn-stop" : "btn-primary");
      }

      function ensureAudio() {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        return audioCtx;
      }

      function chime(f1, f2, dur, vol, delay) {
        const ac = ensureAudio();
        if (!ac) return;
        const now = ac.currentTime + (delay || 0);
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.frequency.setValueAtTime(f1, now);
        osc.frequency.exponentialRampToValueAtTime(f2, now + dur);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(vol, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(g); g.connect(ac.destination);
        osc.start(now); osc.stop(now + dur + 0.02);
      }

      function appendLog(role, text) {
        const li = document.createElement("li");
        const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        const meta = document.createElement("div");
        meta.className = "meta";
        const who = document.createElement("span");
        who.textContent = role === "model" ? "J.A.R.V.I.S." : "You";
        if (role === "model") who.className = "who-model";
        const ts = document.createElement("span");
        ts.textContent = time;
        meta.append(who, document.createTextNode("·"), ts);
        const body = document.createElement("div");
        body.className = "body";
        body.textContent = text;
        li.append(meta, body);
        logEl.appendChild(li);
        logEl.scrollTop = logEl.scrollHeight;
      }

      function matchWake(str) {
        const aliases = [...new Set([...WAKE_WORDS, "hey jarvis", "okay jarvis", "jarvis", "jarvus", "jarves"])]
          .sort((a, b) => b.length - a.length);
        for (const p of aliases) {
          const esc = p.replace(/[.*+?^$()|[\\]\\\\]/g, "\\\\$&").replace(/\\s+/g, "[\\\\s,.-]+");
          const m = str.trim().match(new RegExp("(?:^|[\\\\s,.;:!?])(" + esc + ")(?:$|[\\\\s,.;:!?]+)(.*)$", "i"));
          if (m) return { matched: true, command: (m[2] || "").replace(/^[,.:;!?\\-\\s]+/, "").trim() };
        }
        return { matched: false, command: "" };
      }

      function stopSpeech() {
        isSpeaking = false;
        if (activeSource) { try { activeSource.stop(); } catch {} activeSource = null; }
        if ("speechSynthesis" in window) speechSynthesis.cancel();
      }

      async function speak(text) {
        stopSpeech();
        isSpeaking = true;
        setState("speaking", text);
        try {
          const res = await fetch(API_BASE + "/api/jarvis/speak", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, voiceName: VOICE_NAME })
          });
          if (!res.ok) throw new Error("TTS unavailable");
          const ac = ensureAudio();
          const buf = await ac.decodeAudioData(await res.arrayBuffer());
          await new Promise((resolve) => {
            const src = ac.createBufferSource();
            src.buffer = buf;
            analyser = ac.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            analyser.connect(ac.destination);
            activeSource = src;
            src.onended = () => { activeSource = null; resolve(); };
            src.start(0);
          });
        } catch {
          await new Promise((resolve) => {
            if (!("speechSynthesis" in window)) return resolve();
            const u = new SpeechSynthesisUtterance(text);
            const voices = speechSynthesis.getVoices();
            const gb = voices.find((v) => /google uk english male|daniel|arthur|oliver/i.test(v.name))
              || voices.find((v) => v.lang.toLowerCase() === "en-gb");
            if (gb) u.voice = gb;
            u.lang = gb ? gb.lang : "en-GB";
            u.pitch = 0.86; u.rate = 0.98;
            u.onend = resolve; u.onerror = resolve;
            speechSynthesis.speak(u);
          });
        }
        isSpeaking = false;
        if (shouldListen) { setState("listening", 'Listening for "Jarvis" or "Hey Jarvis"...'); startRec(); }
        else setState("idle", text);
      }

      async function sendCommand(text) {
        const clean = text.trim();
        if (!clean || isBusy) return;
        errorLine.textContent = "";
        isBusy = true;
        clearTimeout(awakeTimer);
        if (recognition) { try { recognition.stop(); } catch {} }
        appendLog("user", clean);
        setState("thinking", clean);
        try {
          const res = await fetch(API_BASE + "/api/jarvis/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              message: clean,
              history: history.slice(-16),
              clientTime: new Date().toLocaleString(),
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              formOfAddress: FORM_OF_ADDRESS
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Request failed");
          if (Array.isArray(data.actions)) {
            for (const act of data.actions) {
              if (act.type === "set_timer" && act.payload && act.payload.durationSeconds) {
                const secs = Math.max(1, Math.round(Number(act.payload.durationSeconds)));
                const lbl = String(act.payload.label || "Timer");
                const end = Date.now() + secs * 1000;
                const iv = setInterval(() => {
                  const rem = Math.max(0, Math.ceil((end - Date.now()) / 1000));
                  const mm = String(Math.floor(rem / 60)).padStart(2, "0");
                  const ss = String(rem % 60).padStart(2, "0");
                  stateLabel.textContent = lbl + " · " + mm + ":" + ss;
                  if (rem <= 0) {
                    clearInterval(iv);
                    chime(660, 880, 0.25, 0.08, 0);
                    chime(880, 1046, 0.3, 0.08, 0.2);
                    const doneMsg = "Pardon the interruption. Your " + lbl + " has concluded.";
                    appendLog("model", doneMsg);
                    speak(doneMsg);
                  }
                }, 500);
              }
            }
          }
          history.push({ role: "user", text: clean }, { role: "model", text: data.reply });
          appendLog("model", data.reply);
          isBusy = false;
          await speak(data.reply);
        } catch (err) {
          isBusy = false;
          errorLine.textContent = err.message || "Unable to reach J.A.R.V.I.S. backend.";
          setState(shouldListen ? "listening" : "idle");
          if (shouldListen) startRec();
        }
      }

      function enterAwake() {
        shockwaves.push(performance.now());
        chime(440, 587, 0.13, 0.05, 0);
        chime(880, 880, 0.18, 0.035, 0.07);
        setState("awake", "At your service. Speak your command...");
        clearTimeout(awakeTimer);
        awakeTimer = setTimeout(() => {
          if (state === "awake" && shouldListen) setState("listening", 'Listening for "Jarvis" or "Hey Jarvis"...');
        }, 10000);
      }

      function startRec() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
          errorLine.textContent = "Web Speech API is not supported in this browser. Type your command below.";
          shouldListen = false;
          setState("idle");
          return;
        }
        if (recognition) { try { recognition.onend = null; recognition.stop(); } catch {} }
        const rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = REC_LANG;
        rec.onresult = (ev) => {
          let interim = "";
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const tr = ev.results[i][0].transcript;
            if (ev.results[i].isFinal) {
              if (state === "awake") { sendCommand(tr); return; }
              const w = matchWake(tr);
              if (w.matched) {
                if (w.command.length > 1) { shockwaves.push(performance.now()); sendCommand(w.command); return; }
                enterAwake();
              }
            } else {
              interim += tr;
            }
          }
          if (interim.trim()) {
            caption.textContent = interim.trim();
            if (state === "listening" && matchWake(interim).matched) {
              shockwaves.push(performance.now());
            }
          }
        };
        rec.onerror = (ev) => {
          if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
            shouldListen = false;
            errorLine.textContent = "Microphone access was denied.";
            setState("idle");
          }
        };
        rec.onend = () => {
          if (shouldListen && !isBusy && !isSpeaking) setTimeout(startRec, 300);
        };
        recognition = rec;
        try { rec.start(); } catch {}
      }

      function toggleListening() {
        ensureAudio();
        if (shouldListen) {
          shouldListen = false;
          clearTimeout(awakeTimer);
          stopSpeech();
          if (recognition) { try { recognition.onend = null; recognition.stop(); } catch {} }
          setState("idle", "Microphone paused.");
        } else {
          errorLine.textContent = "";
          shouldListen = true;
          shockwaves.push(performance.now());
          chime(140, 280, 0.22, 0.04, 0);
          setState("listening", 'Listening for "Jarvis" or "Hey Jarvis"...');
          startRec();
        }
      }

      toggleBtn.addEventListener("click", toggleListening);
      reactorBtn.addEventListener("click", () => {
        if (isSpeaking) { stopSpeech(); if (shouldListen) { setState("listening"); startRec(); } else setState("idle"); }
        else if (!shouldListen) toggleListening();
        else if (state === "listening") enterAwake();
        else if (state === "awake") { clearTimeout(awakeTimer); setState("listening", 'Listening for "Jarvis" or "Hey Jarvis"...'); }
      });
      composer.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = cmdInput.value;
        cmdInput.value = "";
        sendCommand(v);
      });
      clearBtn.addEventListener("click", () => { history = []; logEl.innerHTML = ""; });

      // Red Arc Reactor Renderer
      let outerA = 0, innerA = 0, smoothE = 0.16, last = performance.now();
      function resize() {
        const r = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const s = Math.max(220, Math.round(Math.min(r.width, r.height)));
        canvas.width = s * dpr; canvas.height = s * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      resize(); window.addEventListener("resize", resize);

      function render(now) {
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        const t = now / 1000;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const size = canvas.width / dpr, cx = size / 2, cy = size / 2, R = size * 0.41;

        let lvl = 0;
        if (isSpeaking && activeSource && analyser) {
          analyser.getByteFrequencyData(freqBuf);
          for (let i = 0; i < 64; i++) { bins[i] = bins[i] * 0.4 + (freqBuf[i] / 255) * 0.6; lvl += bins[i]; }
          lvl = Math.min(1, (lvl / 64) * 1.9);
        } else if (isSpeaking) {
          for (let i = 0; i < 64; i++) {
            const v = Math.abs(Math.sin(t * 8 + i * 0.35)) * (0.45 + 0.35 * Math.sin(t * 3.1));
            bins[i] = bins[i] * 0.5 + v * 0.5; lvl += bins[i];
          }
          lvl /= 64;
        } else {
          for (let i = 0; i < 64; i++) bins[i] *= 0.86;
        }

        const targetE = state === "thinking" ? 0.58 + Math.sin(t * 8) * 0.14
          : state === "speaking" ? 0.48 + lvl * 0.65
          : state === "awake" ? 0.62 + Math.sin(t * 4) * 0.05
          : state === "listening" ? 0.32 + Math.sin(t * 2) * 0.04
          : 0.14 + Math.sin(t * 1.4) * 0.03;
        smoothE += (targetE - smoothE) * Math.min(1, dt * 10);
        outerA += (state === "thinking" ? 0.85 : state === "awake" ? 0.3 : 0.1) * dt;
        innerA -= (state === "thinking" ? 1.2 : state === "awake" ? 0.45 : 0.16) * dt;

        ctx.clearRect(0, 0, size, size);
        const halo = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.25);
        halo.addColorStop(0, "rgba(255,36,36," + (0.24 + smoothE * 0.28) + ")");
        halo.addColorStop(0.55, "rgba(180,14,24," + (0.1 + smoothE * 0.12) + ")");
        halo.addColorStop(1, "rgba(6,6,8,0)");
        ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, R * 1.25, 0, Math.PI * 2); ctx.fill();

        shockwaves = shockwaves.filter((st) => {
          const p = (now - st) / 850; if (p >= 1) return false;
          ctx.strokeStyle = "rgba(255,78,66," + ((1 - p) * 0.75) + ")";
          ctx.lineWidth = Math.max(1, (1 - p) * 4);
          ctx.beginPath(); ctx.arc(cx, cy, R * (0.48 + (1 - Math.pow(1 - p, 3)) * 0.72), 0, Math.PI * 2); ctx.stroke();
          return true;
        });

        ctx.fillStyle = "#110e12"; ctx.beginPath(); ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(255,220,215,0.14)"; ctx.lineWidth = 1.2; ctx.stroke();

        const mid = R * 0.735, thick = R * 0.23;
        ctx.save();
        const pg = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 0.86);
        pg.addColorStop(0, "rgba(140,12,20,0.6)");
        pg.addColorStop(0.5, "rgba(255,226,216," + (0.45 + smoothE * 0.5) + ")");
        pg.addColorStop(1, "rgba(245,28,36,0.75)");
        ctx.strokeStyle = pg; ctx.lineWidth = thick;
        ctx.shadowColor = "rgba(255,28,36,0.85)"; ctx.shadowBlur = 24 + smoothE * 22;
        ctx.beginPath(); ctx.arc(cx, cy, mid, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();

        ctx.save(); ctx.translate(cx, cy); ctx.rotate(outerA * 0.2);
        for (let i = 0; i < 10; i++) {
          ctx.save(); ctx.rotate((i / 10) * Math.PI * 2);
          ctx.fillStyle = "#1b1619"; ctx.fillRect(-R * 0.068, -R * 0.87, R * 0.136, thick + 8);
          ctx.strokeStyle = "rgba(255,92,82," + (0.28 + smoothE * 0.35) + ")"; ctx.lineWidth = 1;
          ctx.strokeRect(-R * 0.068, -R * 0.87, R * 0.136, thick + 8);
          ctx.restore();
        }
        ctx.restore();

        ctx.fillStyle = "#070406"; ctx.beginPath(); ctx.arc(cx, cy, R * 0.61, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(cx, cy);
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * Math.PI * 2 - Math.PI / 2;
          const b = Math.max(0.08, bins[i]) * R * 0.11;
          ctx.strokeStyle = bins[i] > 0.4 ? "rgba(255,228,216,0.9)" : "rgba(255,58,52,0.65)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * R * 0.48, Math.sin(a) * R * 0.48);
          ctx.lineTo(Math.cos(a) * (R * 0.48 + b), Math.sin(a) * (R * 0.48 + b));
          ctx.stroke();
        }
        ctx.rotate(innerA);
        ctx.strokeStyle = "rgba(255,64,56," + (0.4 + smoothE * 0.4) + ")"; ctx.lineWidth = 2;
        for (let g = 0; g < 3; g++) {
          const s = g * (Math.PI * 2 / 3) + 0.16;
          ctx.beginPath(); ctx.arc(0, 0, R * 0.42, s, s + Math.PI * 2 / 3 - 0.32); ctx.stroke();
        }
        ctx.restore();

        const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, R * 0.36);
        cg.addColorStop(0, "#ffffff");
        cg.addColorStop(0.3, "#ffd8cc");
        cg.addColorStop(0.55, "rgba(255,44,36,0.88)");
        cg.addColorStop(1, "rgba(120,0,10,0)");
        ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, R * (0.34 + smoothE * 0.04), 0, Math.PI * 2); ctx.fill();

        requestAnimationFrame(render);
      }
      requestAnimationFrame(render);
    })();
  </script>
</body>
</html>
`;
}

export function downloadStandaloneHtml(settings: JarvisSettings): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const html = buildStandaloneIndexHtml(settings, origin);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'index.html';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
