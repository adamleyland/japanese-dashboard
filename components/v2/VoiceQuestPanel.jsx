"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Lightbulb,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RotateCcw,
  Send,
  Shuffle,
  Sparkles,
  Trophy,
  Volume2,
} from "lucide-react";
import { VOICE_QUESTS } from "@/data/voiceQuests";
import { playBountyClaimSfx, playQuestObjectiveChime, unlockAudio } from "@/lib/sushiAudio";
import { hapticBank, hapticBoss, hapticSuccess, hapticTap } from "@/lib/haptics";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

const VOICE_ENGINE_STORAGE_KEY = "kotonoha_voice_engine_v1";
const VOICE_ENGINES = [
  { key: "openrouter", label: "GPT-Audio", sub: "OpenRouter" },
  { key: "live-mini", label: "Live Mini", sub: "GPT Live" },
  { key: "live-full", label: "Live Pro", sub: "GPT Live" },
];

function isRealtimeEngine(engine) {
  return engine === "live-mini" || engine === "live-full";
}

function getEngineLabel(engine) {
  if (engine === "live-full") return "GPT Live Pro";
  if (engine === "live-mini") return "GPT Live Mini";
  return "GPT-Audio";
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const SILENT_WAV_DATA_URL =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function uint8ToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

// Convert browser MediaRecorder output (webm/mp4) into clean 16kHz mono PCM16 WAV
// so openai/gpt-audio-mini accepts it reliably across iOS Safari, Chrome, and desktop.
async function encodeBlobToWavPayload(blob, fallbackFormat) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("No AudioContext");
    const arrBuf = await blob.arrayBuffer();
    const decodeCtx = new AudioCtx();
    let decoded;
    try {
      decoded = await decodeCtx.decodeAudioData(arrBuf.slice(0));
    } finally {
      void decodeCtx.close().catch(() => {});
    }

    const targetRate = 16000;
    const srcRate = decoded.sampleRate || 48000;
    const srcChannels = decoded.numberOfChannels || 1;
    const srcLen = decoded.length;
    const targetLen = Math.max(1, Math.round((srcLen * targetRate) / srcRate));

    // Mix down to mono + linear resample to 16kHz
    const mono = new Float32Array(srcLen);
    for (let c = 0; c < srcChannels; c += 1) {
      const ch = decoded.getChannelData(c);
      const gain = 1 / srcChannels;
      for (let i = 0; i < srcLen; i += 1) mono[i] += ch[i] * gain;
    }

    const pcmBytes = targetLen * 2;
    const wavBuf = new ArrayBuffer(44 + pcmBytes);
    const view = new DataView(wavBuf);
    const writeStr = (offset, s) => {
      for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + pcmBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, "data");
    view.setUint32(40, pcmBytes, true);

    const ratio = srcLen / targetLen;
    for (let i = 0; i < targetLen; i += 1) {
      const pos = i * ratio;
      const idx = Math.min(srcLen - 1, Math.floor(pos));
      const next = Math.min(srcLen - 1, idx + 1);
      const frac = pos - idx;
      const sample = Math.max(-1, Math.min(1, mono[idx] + (mono[next] - mono[idx]) * frac));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }

    return {
      audioBase64: uint8ToBase64(new Uint8Array(wavBuf)),
      format: "wav",
    };
  } catch {
    const audioBase64 = await blobToBase64(blob);
    return { audioBase64, format: fallbackFormat };
  }
}

function base64WavToObjectUrl(b64) {
  if (!b64) return "";
  try {
    const binary = window.atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  } catch {
    return "";
  }
}

// ChatGPT-Live-Style Organic Animated Voice Orb
function LiveVoiceOrb({ phase, micLevel = 0, idleLabel = "Hands-free · GPT Live Mini", celebrateBanner = "" }) {
  // phase: "idle" | "connecting" | "speaking" | "listening" | "thinking"
  const celebrating = Boolean(celebrateBanner);
  const palette = celebrating
    ? {
        core: "radial-gradient(circle at 35% 30%, #fef08a 0%, #10b981 52%, #047857 100%)",
        glow: "rgba(16, 185, 129, 0.62)",
        ring: "rgba(250, 204, 21, 0.72)",
        label: celebrateBanner,
      }
    : phase === "listening"
      ? {
          core: "radial-gradient(circle at 35% 30%, #6ee7b7 0%, #10b981 45%, #0f766e 100%)",
          glow: "rgba(16, 185, 129, 0.45)",
          ring: "rgba(52, 211, 153, 0.45)",
          label: "Listening… speak naturally",
        }
      : phase === "speaking"
        ? {
            core: "radial-gradient(circle at 35% 30%, #fda4af 0%, #e11d48 48%, #9f1239 100%)",
            glow: "rgba(225, 29, 72, 0.48)",
            ring: "rgba(251, 113, 133, 0.48)",
            label: "Speaking…",
          }
        : phase === "thinking" || phase === "connecting"
          ? {
              core: "radial-gradient(circle at 35% 30%, #c4b5fd 0%, #6366f1 48%, #312e81 100%)",
              glow: "rgba(99, 102, 241, 0.45)",
              ring: "rgba(165, 180, 252, 0.45)",
              label: phase === "connecting" ? "Connecting live voice…" : "Thinking…",
            }
          : {
              core: "radial-gradient(circle at 35% 30%, #fda4af 0%, #e11d48 46%, #4f46e5 100%)",
              glow: "rgba(225, 29, 72, 0.28)",
              ring: "rgba(225, 29, 72, 0.22)",
              label: idleLabel,
            };

  const liveScale = celebrating ? 1.14 : phase === "listening" ? 1 + Math.min(0.28, micLevel * 2.4) : 1;

  return (
    <div style={{ display: "grid", justifyItems: "center", gap: "12px", padding: "10px 0 4px" }}>
      <div style={{ position: "relative", width: "126px", height: "126px", display: "grid", placeItems: "center" }}>
        {/* Outer Ambient Ripple Ring 1 */}
        <motion.div
          animate={
            phase === "speaking"
              ? { scale: [1, 1.32, 1], opacity: [0.55, 0.08, 0.55] }
              : phase === "listening"
                ? { scale: [1, 1.18 + Math.min(0.25, micLevel * 2.2), 1], opacity: [0.45, 0.14, 0.45] }
                : phase === "thinking" || phase === "connecting"
                  ? { rotate: [0, 360], scale: [1.04, 1.16, 1.04], opacity: [0.35, 0.65, 0.35] }
                  : { scale: [1, 1.08, 1], opacity: [0.25, 0.4, 0.25] }
          }
          transition={{ duration: phase === "speaking" ? 1.15 : 2.1, repeat: Infinity, ease: "easeInOut" }}
          style={{
            position: "absolute",
            width: "112px",
            height: "112px",
            borderRadius: "999px",
            border: `2px solid ${palette.ring}`,
            boxShadow: `0 0 28px ${palette.glow}`,
            pointerEvents: "none",
          }}
        />

        {/* Secondary Wave Ring when Speaking or Listening */}
        {(phase === "speaking" || phase === "listening") && (
          <motion.div
            animate={{ scale: [0.95, 1.42], opacity: [0.45, 0] }}
            transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }}
            style={{
              position: "absolute",
              width: "102px",
              height: "102px",
              borderRadius: "999px",
              border: `1.5px solid ${palette.ring}`,
              pointerEvents: "none",
            }}
          />
        )}

        {/* Main Glowing Liquid Orb */}
        <motion.div
          animate={
            celebrating
              ? { scale: [1, 1.18, 1.07, 1.14, 1.05] }
              : phase === "speaking"
                ? { scale: [0.98, 1.09, 0.96, 1.06, 0.98] }
                : phase === "listening"
                  ? { scale: liveScale }
                  : phase === "thinking" || phase === "connecting"
                    ? { scale: [0.95, 1.05, 0.95], rotate: [0, 180, 360] }
                    : { scale: [1, 1.03, 1] }
          }
          transition={
            celebrating
              ? { duration: 0.75, ease: "easeOut" }
              : phase === "listening"
                ? { type: "spring", stiffness: 280, damping: 18 }
                : { duration: phase === "speaking" ? 1.3 : 2.6, repeat: Infinity, ease: "easeInOut" }
          }
          style={{
            width: "92px",
            height: "92px",
            borderRadius: "999px",
            background: palette.core,
            boxShadow: `0 12px 34px ${palette.glow}, inset 0 -10px 22px rgba(0,0,0,0.28), inset 0 6px 14px rgba(255,255,255,0.38)`,
            position: "relative",
            overflow: "hidden",
          }}
        >
          {/* Specular liquid highlight */}
          <div
            style={{
              position: "absolute",
              top: "12px",
              left: "18px",
              width: "34px",
              height: "18px",
              borderRadius: "999px",
              background: "rgba(255,255,255,0.34)",
              filter: "blur(3px)",
              transform: "rotate(-22deg)",
            }}
          />
        </motion.div>
      </div>

      <span
        style={{
          fontSize: "12px",
          fontWeight: 800,
          color: celebrating ? "#059669" : "var(--k-text-muted)",
          letterSpacing: "0.02em",
          padding: celebrating ? "4px 12px" : 0,
          borderRadius: "999px",
          background: celebrating ? "rgba(16, 185, 129, 0.14)" : "transparent",
          border: celebrating ? "1px solid rgba(16, 185, 129, 0.32)" : "1px solid transparent",
          transition: "all 0.2s ease",
        }}
      >
        {palette.label}
      </span>
    </div>
  );
}

export default function VoiceQuestPanel({
  savedWordsSet,
  activeWord,
  onTapWord,
  onBankShadowingSeconds,
  onCompleteStage,
  onNotify,
}) {
  const [questIdx, setQuestIdx] = useState(() => Math.floor(Date.now() / 86400000) % VOICE_QUESTS.length);
  const quest = VOICE_QUESTS[questIdx % VOICE_QUESTS.length];

  const [voiceEngine, setVoiceEngine] = useState(() => {
    if (typeof window === "undefined") return "live-mini";
    const saved = window.localStorage.getItem(VOICE_ENGINE_STORAGE_KEY);
    return VOICE_ENGINES.some((e) => e.key === saved) ? saved : "live-mini";
  });
  const [micMuted, setMicMuted] = useState(false);

  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState("idle"); // "idle" | "connecting" | "speaking" | "listening" | "thinking"
  const [micLevel, setMicLevel] = useState(0);
  const [messages, setMessages] = useState([]);
  const [completed, setCompleted] = useState([false, false, false]);
  const [questCleared, setQuestCleared] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showPhraseHint, setShowPhraseHint] = useState(false);
  const [celebrateBanner, setCelebrateBanner] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const celebrateTimerRef = useRef(null);

  const triggerObjectiveCelebrate = useCallback((bannerText, { isVictory = false, stepNum = 1 } = {}) => {
    setCelebrateBanner(bannerText);
    setShowPhraseHint(false);
    window.clearTimeout(celebrateTimerRef.current);
    celebrateTimerRef.current = window.setTimeout(() => setCelebrateBanner(""), isVictory ? 3200 : 2100);
    if (isVictory) {
      playBountyClaimSfx();
      hapticBoss();
    } else {
      playQuestObjectiveChime(stepNum);
      hapticSuccess();
    }
  }, []);

  const activeRef = useRef(false);
  const sessionSeqRef = useRef(0);
  const audioRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const pcRef = useRef(null);
  const dcRef = useRef(null);
  const liveNpcMsgIdRef = useRef("");
  const handledCallIdsRef = useRef(new Set());
  const questClearedRef = useRef(false);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const vadCtxRef = useRef(null);
  const vadRafRef = useRef(0);
  const maxRecTimerRef = useRef(null);
  const chunksRef = useRef([]);
  const heardSpeechRef = useRef(false);
  const manualSendRef = useRef(false);
  const messagesRef = useRef(messages);
  const completedRef = useRef(completed);
  const questRef = useRef(quest);
  const createdUrlsRef = useRef([]);
  const startHandsFreeListenRef = useRef(null);

  const selectVoiceEngine = useCallback((nextKey) => {
    hapticTap();
    setVoiceEngine(nextKey);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, nextKey);
      } catch {}
    }
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    completedRef.current = completed;
  }, [completed]);
  useEffect(() => {
    questRef.current = quest;
  }, [quest]);
  useEffect(() => {
    questClearedRef.current = questCleared;
  }, [questCleared]);

  const getOrCreateAudioEl = useCallback(() => {
    if (!audioRef.current && typeof Audio !== "undefined") {
      const el = new Audio();
      el.playsInline = true;
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
    }
  }, []);

  const stopListening = useCallback((releaseStream = false) => {
    window.clearTimeout(maxRecTimerRef.current);
    window.cancelAnimationFrame(vadRafRef.current);
    setMicLevel(0);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    if (releaseStream) {
      if (vadCtxRef.current) {
        try {
          void vadCtxRef.current.close();
        } catch {}
        vadCtxRef.current = null;
      }
      if (mediaStreamRef.current) {
        try {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        } catch {}
        mediaStreamRef.current = null;
      }
    }
  }, []);

  const stopRealtime = useCallback(() => {
    liveNpcMsgIdRef.current = "";
    handledCallIdsRef.current.clear();
    if (dcRef.current) {
      try {
        dcRef.current.onmessage = null;
        dcRef.current.onopen = null;
        dcRef.current.onclose = null;
        dcRef.current.onerror = null;
        dcRef.current.close();
      } catch {}
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {}
    }
    setMicMuted(false);
  }, []);

  // Live Shadowing timer while conversation is active
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  useEffect(
    () => () => {
      activeRef.current = false;
      sessionSeqRef.current += 1;
      window.clearTimeout(celebrateTimerRef.current);
      stopAudio();
      stopRealtime();
      stopListening(true);
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [stopAudio, stopListening, stopRealtime],
  );

  const playNpcAndResumeListen = useCallback(
    (url, seq) => {
      stopAudio();
      if (!url) {
        if (activeRef.current && seq === sessionSeqRef.current) {
          void startHandsFreeListenRef.current?.(seq);
        }
        return;
      }
      setPhase("speaking");
      const audio = getOrCreateAudioEl();
      if (!audio) {
        if (activeRef.current && seq === sessionSeqRef.current) {
          void startHandsFreeListenRef.current?.(seq);
        }
        return;
      }
      audio.src = url;
      audio.currentTime = 0;
      audio.onended = () => {
        if (activeRef.current && seq === sessionSeqRef.current) {
          window.setTimeout(() => {
            if (activeRef.current && seq === sessionSeqRef.current) {
              void startHandsFreeListenRef.current?.(seq);
            }
          }, 260);
        }
      };
      audio.onerror = () => {
        if (activeRef.current && seq === sessionSeqRef.current) {
          void startHandsFreeListenRef.current?.(seq);
        }
      };
      audio.play().catch(() => {
        if (activeRef.current && seq === sessionSeqRef.current) {
          void startHandsFreeListenRef.current?.(seq);
        }
      });
    },
    [getOrCreateAudioEl, stopAudio],
  );

  const sendTurn = useCallback(
    async (blob, format, seq) => {
      if (!activeRef.current || seq !== sessionSeqRef.current) return;
      setPhase("thinking");
      setErrorMsg("");
      const currentQuest = questRef.current;

      try {
        const encoded = await encodeBlobToWavPayload(blob, format);
        if (!activeRef.current || seq !== sessionSeqRef.current) return;

        const history = messagesRef.current.map((m) => ({
          role: m.role === "user" ? "user" : "assistant",
          text: m.text,
        }));

        const res = await fetch("/api/japanese/voice-quest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "turn",
            questId: currentQuest.id,
            audioBase64: encoded.audioBase64,
            format: encoded.format,
            history,
            completed: completedRef.current,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        if (!res.ok) throw new Error(data?.error || "Voice turn failed.");

        const prevDone = completedRef.current.filter(Boolean).length;
        const nextCompleted = Array.isArray(data?.completed) ? data.completed : completedRef.current;
        const nextDone = nextCompleted.filter(Boolean).length;

        const audioUrl = base64WavToObjectUrl(data?.npcAudioBase64 || "");
        if (audioUrl) createdUrlsRef.current.push(audioUrl);

        setCompleted(nextCompleted);
        setMessages((prev) => [
          ...prev,
          ...(data?.userTranscript
            ? [{ id: `usr_${Date.now()}`, role: "user", text: data.userTranscript }]
            : []),
          {
            id: `npc_${Date.now() + 1}`,
            role: "npc",
            text: data?.npcReply || "",
            audioUrl,
            coachTip: data?.coachTip || "",
          },
        ]);

        if (data?.questCleared && !questCleared) {
          setQuestCleared(true);
          triggerObjectiveCelebrate("★ Mission Complete! 3/3", { isVictory: true, stepNum: 3 });
          onNotify?.("Quest Complete! Time counts toward Shadowing.");
        } else if (nextDone > prevDone) {
          triggerObjectiveCelebrate(`✓ Objective ${nextDone}/3 Clear!`, { isVictory: false, stepNum: nextDone });
        }

        playNpcAndResumeListen(audioUrl, seq);
      } catch (err) {
        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        setErrorMsg(err?.message || "Connection hiccup — listening again…");
        window.setTimeout(() => {
          if (activeRef.current && seq === sessionSeqRef.current) {
            void startHandsFreeListenRef.current?.(seq);
          }
        }, 1200);
      }
    },
    [onNotify, playNpcAndResumeListen, questCleared, triggerObjectiveCelebrate],
  );

  // ALWAYS HANDS-FREE AUTO-VAD LISTENING LOOP
  const startHandsFreeListen = useCallback(
    async (seq) => {
      if (!activeRef.current || seq !== sessionSeqRef.current) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setErrorMsg("Microphone recording is not supported on this browser.");
        return;
      }

      stopListening(false);
      heardSpeechRef.current = false;
      manualSendRef.current = false;

      try {
        let stream = mediaStreamRef.current;
        const live = Boolean(stream && stream.active && stream.getAudioTracks().some((t) => t.readyState === "live"));
        if (!live) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!activeRef.current || seq !== sessionSeqRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          mediaStreamRef.current = stream;
        }

        const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";
        const format = mimeType.includes("mp4") ? "mp4" : "webm";
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
        };

        recorder.onstop = () => {
          window.cancelAnimationFrame(vadRafRef.current);
          window.clearTimeout(maxRecTimerRef.current);
          setMicLevel(0);
          if (!activeRef.current || seq !== sessionSeqRef.current) return;

          const chunks = chunksRef.current;
          chunksRef.current = [];
          if (!chunks.length || (!heardSpeechRef.current && !manualSendRef.current)) {
            // Silence window elapsed without speaking — seamlessly reopen hands-free listening!
            window.setTimeout(() => {
              if (activeRef.current && seq === sessionSeqRef.current) {
                void startHandsFreeListenRef.current?.(seq);
              }
            }, 220);
            return;
          }

          const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
          void sendTurn(blob, format, seq);
        };

        setPhase("listening");
        recorder.start(250);

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          if (!vadCtxRef.current || vadCtxRef.current.state === "closed") {
            vadCtxRef.current = new AudioCtx();
          }
          const ctx = vadCtxRef.current;
          if (ctx.state === "suspended") await ctx.resume().catch(() => {});
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);

          const buf = new Uint8Array(analyser.fftSize);
          let speechFrames = 0;
          let silenceStart = 0;
          let lastLevelPaint = 0;

          const monitor = (ts) => {
            if (
              !activeRef.current ||
              seq !== sessionSeqRef.current ||
              mediaRecorderRef.current !== recorder ||
              recorder.state !== "recording"
            ) {
              return;
            }
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (ts - lastLevelPaint > 55) {
              lastLevelPaint = ts;
              setMicLevel(rms);
            }

            if (rms > 0.017) {
              speechFrames += 1;
              if (speechFrames >= 3) heardSpeechRef.current = true;
              silenceStart = 0;
            } else if (heardSpeechRef.current) {
              if (!silenceStart) silenceStart = performance.now();
              else if (performance.now() - silenceStart > 1150) {
                // User finished their Japanese sentence -> automatically send!
                stopListening(false);
                return;
              }
            }
            vadRafRef.current = window.requestAnimationFrame(monitor);
          };
          vadRafRef.current = window.requestAnimationFrame(monitor);
        }

        // Max 14s turn safeguard
        maxRecTimerRef.current = window.setTimeout(() => {
          stopListening(false);
        }, 14000);
      } catch {
        setErrorMsg("Allow microphone access for hands-free live conversation.");
        setPhase("idle");
      }
    },
    [sendTurn, stopListening],
  );

  useEffect(() => {
    startHandsFreeListenRef.current = startHandsFreeListen;
  }, [startHandsFreeListen]);

  // TRUE WEBRTC LIVE VOICE CALL (OpenAI Realtime API: sub-300ms replies, natural barge-in, live tool calls!)
  const startRealtimeWebRtc = useCallback(
    async (seq, currentQuest, engineKey) => {
      try {
        // 1. Mint short-lived ephemeral token from our Next.js backend
        const tokenRes = await fetch("/api/japanese/realtime-session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questId: currentQuest.id,
            engine: engineKey,
          }),
        });
        const tokenData = await tokenRes.json().catch(() => ({}));
        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        if (!tokenRes.ok || !tokenData?.clientSecret) {
          throw new Error(tokenData?.error || "Could not start GPT Live session.");
        }

        // 2. Create WebRTC PeerConnection & wire remote NPC audio stream
        const pc = new RTCPeerConnection();
        pcRef.current = pc;

        if (!remoteAudioRef.current && typeof Audio !== "undefined") {
          const el = new Audio();
          el.autoplay = true;
          el.playsInline = true;
          remoteAudioRef.current = el;
        }
        const remoteAudioEl = remoteAudioRef.current;

        pc.ontrack = (event) => {
          if (!activeRef.current || seq !== sessionSeqRef.current) return;
          if (remoteAudioEl && event.streams?.[0]) {
            remoteAudioEl.srcObject = event.streams[0];
            remoteAudioEl.play().catch(() => {});
          }
        };

        pc.onconnectionstatechange = () => {
          if (!activeRef.current || seq !== sessionSeqRef.current) return;
          if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
            setErrorMsg("Live call disconnected — tap End & start again.");
            setPhase("idle");
          }
        };

        // 3. Attach microphone track + live orb RMS meter
        const stream = mediaStreamRef.current;
        const audioTrack = stream?.getAudioTracks?.()?.[0];
        if (!audioTrack) {
          throw new Error("Microphone track unavailable.");
        }
        pc.addTrack(audioTrack, stream);

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx && stream) {
          if (!vadCtxRef.current || vadCtxRef.current.state === "closed") {
            vadCtxRef.current = new AudioCtx();
          }
          const ctx = vadCtxRef.current;
          if (ctx.state === "suspended") await ctx.resume().catch(() => {});
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          let lastPaint = 0;

          const paintMic = (ts) => {
            if (!activeRef.current || seq !== sessionSeqRef.current || pcRef.current !== pc) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            if (ts - lastPaint > 60) {
              lastPaint = ts;
              setMicLevel(audioTrack.enabled ? Math.sqrt(sum / buf.length) : 0);
            }
            vadRafRef.current = window.requestAnimationFrame(paintMic);
          };
          vadRafRef.current = window.requestAnimationFrame(paintMic);
        }

        // 4. Data channel for real-time transcripts, turn phase & quest objective tool calls
        const dc = pc.createDataChannel("oai-events");
        dcRef.current = dc;

        const sendEvent = (payload) => {
          if (dc.readyState === "open") {
            dc.send(JSON.stringify(payload));
          }
        };

        const handleObjectiveToolCall = (callId, argsRaw, hasAudioInResponse = false) => {
          if (!callId || handledCallIdsRef.current.has(callId)) return;
          handledCallIdsRef.current.add(callId);
          try {
            const args = typeof argsRaw === "string" ? JSON.parse(argsRaw) : argsRaw || {};
            const idx = Number(args?.objective_index || 0) - 1;
            const coachTip = String(args?.coach_tip || "").trim();

            if (idx >= 0 && idx < currentQuest.objectives.length) {
              const prevDone = completedRef.current.filter(Boolean).length;
              const nextCompleted = currentQuest.objectives.map(
                (_, i) => Boolean(completedRef.current[i]) || i === idx,
              );
              const nextDone = nextCompleted.filter(Boolean).length;
              completedRef.current = nextCompleted;
              setCompleted(nextCompleted);

              if (coachTip) {
                setMessages((prev) => {
                  const copy = [...prev];
                  for (let i = copy.length - 1; i >= 0; i -= 1) {
                    if (copy[i].role === "npc") {
                      copy[i] = { ...copy[i], coachTip };
                      break;
                    }
                  }
                  return copy;
                });
              }

              if (nextCompleted.every(Boolean) && !questClearedRef.current) {
                questClearedRef.current = true;
                setQuestCleared(true);
                triggerObjectiveCelebrate("★ Mission Complete! 3/3", { isVictory: true, stepNum: 3 });
                onNotify?.("Quest Complete! Time counts toward Shadowing.");
              } else if (nextDone > prevDone) {
                triggerObjectiveCelebrate(`✓ Objective ${idx + 1} Clear! (${nextDone}/3)`, {
                  isVictory: false,
                  stepNum: nextDone,
                });
              }
            }
          } catch {}

          // Dynamically steer GPT Live toward the exact next uncompleted objective (guardrails!)
          const nextRemainingIdx = completedRef.current.findIndex((done) => !done);
          const nextSteeringGoal =
            nextRemainingIdx >= 0
              ? `Next objective to guide the learner toward in character: ${currentQuest.objectives[nextRemainingIdx]}`
              : "ALL_OBJECTIVES_COMPLETE — praise/react warmly in character and wrap up the scene naturally in 1–2 Japanese sentences.";

          // Always acknowledge the tool call back to Realtime API
          sendEvent({
            type: "conversation.item.create",
            item: {
              type: "function_call_output",
              call_id: callId,
              output: JSON.stringify({
                ok: true,
                completed: completedRef.current,
                next_steering_instruction: nextSteeringGoal,
              }),
            },
          });
          if (!hasAudioInResponse) {
            sendEvent({ type: "response.create" });
          }
        };

        dc.onopen = () => {
          if (!activeRef.current || seq !== sessionSeqRef.current) return;
          setPhase("speaking");
          // Kick off the NPC's natural Japanese opening greeting immediately
          sendEvent({
            type: "response.create",
            response: {
              instructions: `Start the roleplay right now by speaking this warm Japanese opening line naturally (verbatim or very close): ${currentQuest.openingLine}`,
            },
          });
        };

        dc.onmessage = (e) => {
          if (!activeRef.current || seq !== sessionSeqRef.current) return;
          let event;
          try {
            event = JSON.parse(e.data);
          } catch {
            return;
          }
          const t = String(event?.type || "");

          if (t === "input_audio_buffer.speech_started") {
            setPhase("listening");
          } else if (t === "input_audio_buffer.speech_stopped") {
            setPhase("thinking");
          } else if (t === "output_audio_buffer.started") {
            setPhase("speaking");
          } else if (t === "output_audio_buffer.stopped" || t === "output_audio_buffer.cleared") {
            setPhase("listening");
          } else if (t === "conversation.item.input_audio_transcription.completed") {
            const transcript = String(event?.transcript || "").trim();
            if (transcript) {
              setMessages((prev) => [
                ...prev,
                { id: `usr_${event.item_id || Date.now()}`, role: "user", text: transcript },
              ]);
            }
          } else if (t === "response.output_audio_transcript.delta" || t === "response.audio_transcript.delta") {
            const delta = String(event?.delta || "");
            if (!delta) return;
            setPhase("speaking");
            const msgId = `npc_${event?.response_id || event?.item_id || "live"}`;
            liveNpcMsgIdRef.current = msgId;
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === msgId);
              if (existingIdx >= 0) {
                const copy = [...prev];
                copy[existingIdx] = { ...copy[existingIdx], text: `${copy[existingIdx].text}${delta}` };
                return copy;
              }
              return [...prev, { id: msgId, role: "npc", text: delta, audioUrl: "" }];
            });
          } else if (t === "response.output_audio_transcript.done" || t === "response.audio_transcript.done") {
            const finalText = String(event?.transcript || "").trim();
            if (!finalText) return;
            const msgId = `npc_${event?.response_id || event?.item_id || liveNpcMsgIdRef.current || Date.now()}`;
            setMessages((prev) => {
              const existingIdx = prev.findIndex((m) => m.id === msgId);
              if (existingIdx >= 0) {
                const copy = [...prev];
                copy[existingIdx] = { ...copy[existingIdx], text: finalText };
                return copy;
              }
              return [...prev, { id: msgId, role: "npc", text: finalText, audioUrl: "" }];
            });
          } else if (t === "response.function_call_arguments.done") {
            // Fire chime + checkmark IMMEDIATELY the instant GPT Live completes the tool call (zero waiting!)
            if (event?.name === "complete_quest_objective" && event?.call_id) {
              handleObjectiveToolCall(event.call_id, event.arguments, true);
            }
          } else if (t === "response.done") {
            const output = Array.isArray(event?.response?.output) ? event.response.output : [];
            const hasSpokenMsg = output.some((item) => item?.type === "message");
            for (const item of output) {
              if (item?.type === "function_call" && item?.name === "complete_quest_objective") {
                handleObjectiveToolCall(item.call_id, item.arguments, hasSpokenMsg);
              }
            }
          } else if (t === "error") {
            const msg = event?.error?.message || "GPT Live voice error";
            setErrorMsg(msg);
          }
        };

        // 5. SDP Offer / Answer exchange directly with OpenAI Realtime WebRTC endpoint
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const sdpRes = await fetch("https://api.openai.com/v1/realtime/calls", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tokenData.clientSecret}`,
            "Content-Type": "application/sdp",
          },
          body: offer.sdp,
        });

        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        if (!sdpRes.ok) {
          const errTxt = await sdpRes.text().catch(() => "");
          throw new Error(errTxt.slice(0, 140) || `WebRTC handshake failed (${sdpRes.status})`);
        }

        const answerSdp = await sdpRes.text();
        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        await pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
      } catch (err) {
        if (!activeRef.current || seq !== sessionSeqRef.current) return;
        stopRealtime();
        stopListening(true);
        activeRef.current = false;
        setActive(false);
        setPhase("idle");
        setErrorMsg(err?.message || "Could not connect GPT Live voice.");
      }
    },
    [onNotify, stopListening, stopRealtime, triggerObjectiveCelebrate],
  );

  // 1-TAP INSTANT LIVE CONVERSATION START!
  const handleStartLiveConversation = useCallback(async () => {
    unlockAudio();
    // Synchronously prime persistent audio elements inside the user tap gesture so iOS Safari allows async NPC audio playback!
    try {
      const el = getOrCreateAudioEl();
      if (el) {
        el.src = SILENT_WAV_DATA_URL;
        el.muted = true;
        await el.play().catch(() => {});
        el.pause();
        el.muted = false;
      }
    } catch {}

    const seq = ++sessionSeqRef.current;
    activeRef.current = true;
    setActive(true);
    setPhase("connecting");
    setErrorMsg("");
    setMessages([]);
    setCompleted(quest.objectives.map(() => false));
    setQuestCleared(false);
    setShowPhraseHint(false);
    setCelebrateBanner("");
    setMicMuted(false);
    setElapsedSec(0);

    // Pre-request microphone permission with echoCancellation right inside the user tap gesture!
    try {
      if (navigator.mediaDevices?.getUserMedia && !mediaStreamRef.current) {
        mediaStreamRef.current = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      }
    } catch {
      setErrorMsg("Please allow microphone access to talk hands-free.");
      activeRef.current = false;
      setActive(false);
      setPhase("idle");
      return;
    }

    // Branch cleanly between GPT Live (OpenAI Realtime WebRTC) and GPT-Audio (OpenRouter turn-by-turn)
    if (isRealtimeEngine(voiceEngine)) {
      await startRealtimeWebRtc(seq, quest, voiceEngine);
      return;
    }

    try {
      const res = await fetch("/api/japanese/voice-quest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", questId: quest.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!activeRef.current || seq !== sessionSeqRef.current) return;

      const url = base64WavToObjectUrl(data?.npcAudioBase64 || "");
      if (url) createdUrlsRef.current.push(url);

      setMessages([
        {
          id: `npc_open_${Date.now()}`,
          role: "npc",
          text: data?.npcReply || quest.openingLine,
          audioUrl: url,
        },
      ]);
      playNpcAndResumeListen(url, seq);
    } catch {
      if (!activeRef.current || seq !== sessionSeqRef.current) return;
      setMessages([{ id: `npc_open_${Date.now()}`, role: "npc", text: quest.openingLine, audioUrl: "" }]);
      void startHandsFreeListen(seq);
    }
  }, [getOrCreateAudioEl, playNpcAndResumeListen, quest, startHandsFreeListen, startRealtimeWebRtc, voiceEngine]);

  const [recap, setRecap] = useState(null); // Post-conversation key phrases & coach tips for mining!

  const handleEndConversation = useCallback(() => {
    activeRef.current = false;
    sessionSeqRef.current += 1;
    stopAudio();
    stopRealtime();
    stopListening(true);
    if (elapsedSec >= 10) {
      hapticBank();
      onBankShadowingSeconds?.(elapsedSec);
      onNotify?.(`Banked ${Math.max(1, Math.round(elapsedSec / 60))}m to Shadowing`);
    }
    // Capture key phrases & coach notes from this quest so the learner can tap & mine them straight into KaitenKotoba!
    const npcTurns = messages.filter((m) => m.role === "npc" && m.text).slice(-3);
    const latestCoachTip =
      [...messages].reverse().find((m) => m.role === "npc" && m.coachTip)?.coachTip || "";
    if (npcTurns.length > 0 && messages.some((m) => m.role === "user")) {
      setRecap({
        questTitle: quest.title,
        cleared: questCleared,
        phrases: npcTurns.map((m) => ({ id: m.id, text: m.text, audioUrl: m.audioUrl || "" })),
        coachNote: latestCoachTip,
      });
    }
    const wasCleared = questCleared;
    setActive(false);
    setPhase("idle");
    setElapsedSec(0);
    if (wasCleared) {
      onCompleteStage?.();
    }
  }, [elapsedSec, messages, onBankShadowingSeconds, onCompleteStage, onNotify, quest.title, questCleared, stopAudio, stopListening, stopRealtime]);

  const handleToggleMute = useCallback(() => {
    const track = mediaStreamRef.current?.getAudioTracks?.()?.[0];
    if (!track) return;
    const nextMuted = !micMuted;
    track.enabled = !nextMuted;
    setMicMuted(nextMuted);
    hapticTap();
  }, [micMuted]);

  const handleSendEarly = useCallback(() => {
    if (phase !== "listening") return;
    manualSendRef.current = true;
    stopListening(false);
  }, [phase, stopListening]);

  const handleAskSlower = useCallback(() => {
    hapticTap();
    if (!dcRef.current || dcRef.current.readyState !== "open") return;
    try {
      dcRef.current.send(
        JSON.stringify({
          type: "response.create",
          response: {
            instructions:
              "Repeat your last Japanese line slightly slower and in clear, friendly Japanese while staying 100% in character (1–2 short sentences).",
          },
        }),
      );
      setPhase("thinking");
    } catch {}
  }, []);

  const activeObjectiveIdx = completed.findIndex((done) => !done);
  const currentHintPhrase =
    activeObjectiveIdx >= 0 ? quest.objectiveHints?.[activeObjectiveIdx] || "" : "";

  const latestNpc = [...messages].reverse().find((m) => m.role === "npc") || null;
  const latestUser = [...messages].reverse().find((m) => m.role === "user") || null;

  // STANDBY VIEW: 1-Tap "Start Conversation" + Today's Mission Card + Orb Preview (Zero auto-fetch!)
  if (!active) {
    return (
      <div className={styles.card} style={{ display: "grid", gap: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <span style={{ fontSize: "20px", lineHeight: 1 }}>{quest.emoji}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "14.5px", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {quest.title}
              </div>
              <div className={styles.cardSub} style={{ fontSize: "11px" }}>
                {quest.jpTitle} · {quest.level} · Logs to Shadowing
              </div>
            </div>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "34px", height: "34px" }}
            onClick={() => setQuestIdx((i) => (i + 1) % VOICE_QUESTS.length)}
            title="Different topic"
            aria-label="Shuffle conversation mission"
          >
            <Shuffle size={14} />
          </button>
        </div>

        {/* Voice Model Toggle: OpenRouter GPT-Audio vs OpenAI GPT Live (Realtime WebRTC) */}
        <div style={{ display: "grid", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
            <span className={styles.eyebrow} style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <Radio size={11} /> Voice Engine
            </span>
            <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--k-text-muted)" }}>
              {isRealtimeEngine(voiceEngine) ? "WebRTC · Instant Barge-In" : "OpenRouter · Turn-by-Turn"}
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "5px",
              padding: "4px",
              borderRadius: "13px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
            }}
          >
            {VOICE_ENGINES.map((eng) => {
              const selected = voiceEngine === eng.key;
              return (
                <button
                  key={eng.key}
                  type="button"
                  onClick={() => selectVoiceEngine(eng.key)}
                  style={{
                    padding: "7px 6px",
                    borderRadius: "10px",
                    border: "none",
                    background: selected ? "var(--k-accent)" : "transparent",
                    color: selected ? "#ffffff" : "var(--k-text-soft)",
                    fontSize: "11.5px",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "grid",
                    gap: "1px",
                    textAlign: "center",
                    transition: "background 160ms ease, color 160ms ease",
                  }}
                >
                  <span>{eng.label}</span>
                  <span style={{ fontSize: "9.5px", fontWeight: 700, opacity: selected ? 0.88 : 0.6 }}>
                    {eng.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <LiveVoiceOrb
          phase="idle"
          idleLabel={`${isRealtimeEngine(voiceEngine) ? "WebRTC" : "Hands-free"} · ${getEngineLabel(voiceEngine)}`}
        />

        {/* Mission Objectives Preview */}
        <div
          style={{
            padding: "11px 13px",
            borderRadius: "15px",
            background: "var(--k-surface-soft)",
            border: "1px solid var(--k-border)",
            display: "grid",
            gap: "7px",
          }}
        >
          <div className={styles.eyebrow}>Mission Objectives</div>
          {quest.objectives.map((obj, idx) => (
            <div key={idx} style={{ display: "flex", alignItems: "flex-start", gap: "7px", fontSize: "12.5px", fontWeight: 600, lineHeight: 1.38 }}>
              <span
                style={{
                  width: "18px",
                  height: "18px",
                  borderRadius: "999px",
                  background: "var(--k-accent-soft)",
                  color: "var(--k-accent)",
                  fontSize: "10px",
                  fontWeight: 900,
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  marginTop: "1px",
                }}
              >
                {idx + 1}
              </span>
              <span>{obj}</span>
            </div>
          ))}
        </div>

        {errorMsg && (
          <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-accent)", textAlign: "center" }}>
            {errorMsg}
          </div>
        )}

        {/* Post-Conversation Replay & Mine Recap (feeds spoken phrases straight into KaitenKotoba!) */}
        {recap && (
          <div
            style={{
              padding: "11px 13px",
              borderRadius: "15px",
              background: "var(--k-emerald-soft)",
              border: "1px solid rgba(5,150,105,0.3)",
              display: "grid",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 900, color: "var(--k-emerald)", letterSpacing: "0.05em", textTransform: "uppercase" }}>
                {recap.cleared ? "✓ Quest Complete · Tap words to mine" : "Key Phrases · Tap words to mine"}
              </span>
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setRecap(null);
                }}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "var(--k-text-muted)",
                  fontSize: "11px",
                  fontWeight: 700,
                  cursor: "pointer",
                  padding: "2px 4px",
                }}
              >
                Dismiss
              </button>
            </div>
            <div style={{ display: "grid", gap: "6px" }}>
              {recap.phrases.map((p) => (
                <div
                  key={p.id}
                  style={{
                    padding: "7px 10px",
                    borderRadius: "11px",
                    background: "var(--k-surface)",
                    border: "1px solid var(--k-border)",
                    fontSize: "13px",
                    lineHeight: 1.5,
                  }}
                >
                  <TappableText
                    text={p.text}
                    savedWordsSet={savedWordsSet}
                    activeWord={activeWord}
                    onTapWord={onTapWord}
                  />
                </div>
              ))}
            </div>
            {recap.coachNote && (
              <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--k-text-soft)", lineHeight: 1.4 }}>
                Coach note: {recap.coachNote}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className={styles.primaryBtn}
          style={{ width: "100%", padding: "14px 16px", fontSize: "14.5px" }}
          onClick={() => {
            hapticTap();
            setRecap(null);
            void handleStartLiveConversation();
          }}
        >
          <Sparkles size={16} /> Start Conversation
        </button>
      </div>
    );
  }

  // LIVE HANDS-FREE CONVERSATION VIEW (ChatGPT Live Style!)
  return (
    <div className={styles.card} style={{ display: "grid", gap: "12px" }} data-no-circuit-swipe="true">
      {/* Live Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: "14px", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {quest.emoji} {quest.title}
          </div>
          <div className={styles.cardSub} style={{ fontSize: "11px" }}>
            {quest.npcName} · {getEngineLabel(voiceEngine)}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", flexShrink: 0 }}>
          <span
            className={`${styles.badge} ${phase === "listening" ? styles.badgeEmerald : styles.badgeAccent}`}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatClock(elapsedSec)}
          </span>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "32px", height: "32px" }}
            onClick={() => setShowCaptions((v) => !v)}
            title={showCaptions ? "Hide captions" : "Show captions"}
            aria-label="Toggle captions"
          >
            {showCaptions ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </div>

      {/* Live Monitored Objective Checklist (highlights the active NEXT goal & pops emerald on chime!) */}
      <div
        style={{
          padding: "9px 12px",
          borderRadius: "14px",
          background: questCleared ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
          border: `1px solid ${questCleared ? "rgba(5,150,105,0.42)" : "var(--k-border)"}`,
          display: "grid",
          gap: "6px",
        }}
      >
        {questCleared && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 900, color: "var(--k-emerald)" }}>
            <Trophy size={14} /> Mission Complete! Keep chatting or tap End to bank.
          </div>
        )}
        {quest.objectives.map((obj, idx) => {
          const isDone = Boolean(completed[idx]);
          const isNext = !questCleared && idx === activeObjectiveIdx;
          return (
            <motion.div
              key={idx}
              animate={isDone ? { scale: [1, 1.03, 1] } : { scale: 1 }}
              transition={{ duration: 0.32 }}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "7px",
                padding: isNext ? "6px 8px" : "2px 4px",
                borderRadius: "10px",
                background: isNext ? "var(--k-surface)" : "transparent",
                border: isNext ? "1px solid rgba(225,29,72,0.28)" : "1px solid transparent",
                fontSize: "11.5px",
                fontWeight: isDone || isNext ? 800 : 600,
                color: isDone ? "var(--k-emerald)" : isNext ? "var(--k-text)" : "var(--k-text-muted)",
                textDecoration: isDone ? "line-through" : "none",
                lineHeight: 1.35,
              }}
            >
              {isDone ? (
                <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: "1px" }} />
              ) : (
                <Circle
                  size={13}
                  style={{
                    flexShrink: 0,
                    marginTop: "2px",
                    color: isNext ? "var(--k-accent)" : undefined,
                    opacity: isNext ? 1 : 0.45,
                  }}
                />
              )}
              <span style={{ flex: 1 }}>{obj}</span>
              {isNext && (
                <span
                  style={{
                    fontSize: "9px",
                    fontWeight: 900,
                    letterSpacing: "0.06em",
                    padding: "2px 6px",
                    borderRadius: "999px",
                    background: "var(--k-accent-soft)",
                    color: "var(--k-accent)",
                    flexShrink: 0,
                  }}
                >
                  NEXT
                </span>
              )}
            </motion.div>
          );
        })}
      </div>

      {/* Centerpiece Animated Live Voice Orb + Instant Objective Celebration Pill */}
      <LiveVoiceOrb phase={phase} micLevel={micLevel} celebrateBanner={celebrateBanner} />

      {/* 1-Tap Natural Japanese Phrase Hint Card (for the active NEXT objective!) */}
      <AnimatePresence>
        {showPhraseHint && currentHintPhrase && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            style={{
              padding: "9px 12px",
              borderRadius: "13px",
              background: "var(--k-indigo-soft)",
              border: "1px solid rgba(79,70,229,0.28)",
              display: "grid",
              gap: "3px",
            }}
          >
            <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--k-indigo)" }}>
              Try saying for Objective {activeObjectiveIdx + 1}:
            </div>
            <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--k-text)", lineHeight: 1.45 }}>
              「{currentHintPhrase}」
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live Captions & Subtle Coach Tip */}
      {showCaptions && latestNpc && (
        <div
          style={{
            padding: "11px 13px",
            borderRadius: "15px",
            background: "var(--k-surface-soft)",
            border: "1px solid var(--k-border)",
            display: "grid",
            gap: "6px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <TappableText
                text={latestNpc.text}
                savedWordsSet={savedWordsSet}
                activeWord={activeWord}
                onTapWord={onTapWord}
              />
            </div>
            {latestNpc.audioUrl && (
              <button
                type="button"
                className={styles.iconBtn}
                style={{ width: "30px", height: "30px", flexShrink: 0 }}
                onClick={() => {
                  stopListening(false);
                  playNpcAndResumeListen(latestNpc.audioUrl, sessionSeqRef.current);
                }}
                aria-label="Replay last reply"
              >
                <Volume2 size={14} />
              </button>
            )}
          </div>
          {latestUser && (
            <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)", borderTop: "1px solid var(--k-border)", paddingTop: "5px" }}>
              You: {latestUser.text}
            </div>
          )}
          {latestNpc.coachTip && (
            <div style={{ fontSize: "11.5px", fontWeight: 700, color: "var(--k-indigo)" }}>
              💡 {latestNpc.coachTip}
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--k-accent)", textAlign: "center" }}>
          {errorMsg}
        </div>
      )}

      {/* Interactive Live Call Controls (Hint · Slower · Mute/Send · End & Bank) */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: "8px", paddingTop: "2px" }}>
        {currentHintPhrase && (
          <button
            type="button"
            className={showPhraseHint ? styles.primaryBtn : styles.iconBtn}
            style={{
              height: "42px",
              borderRadius: "999px",
              padding: "0 12px",
              gap: "5px",
              fontSize: "12px",
              background: showPhraseHint ? "var(--k-indigo)" : undefined,
            }}
            onClick={() => {
              hapticTap();
              setShowPhraseHint((v) => !v);
            }}
            title="Show a natural Japanese phrase hint for your current objective"
            aria-label="Toggle phrase hint"
          >
            <Lightbulb size={15} />
            <span>Hint</span>
          </button>
        )}

        {isRealtimeEngine(voiceEngine) ? (
          <>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ height: "42px", borderRadius: "999px", padding: "0 12px", gap: "5px", fontSize: "12px" }}
              onClick={handleAskSlower}
              title="Ask the speaker to repeat slightly slower in Japanese"
              aria-label="Repeat slower"
            >
              <RotateCcw size={14} />
              <span>Slower</span>
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "999px",
                color: micMuted ? "var(--k-accent)" : undefined,
              }}
              onClick={handleToggleMute}
              title={micMuted ? "Unmute microphone" : "Mute microphone"}
              aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
            >
              {micMuted ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          </>
        ) : (
          <>
            {latestNpc?.audioUrl && (
              <button
                type="button"
                className={styles.iconBtn}
                style={{ width: "42px", height: "42px", borderRadius: "999px" }}
                onClick={() => {
                  stopListening(false);
                  playNpcAndResumeListen(latestNpc.audioUrl, sessionSeqRef.current);
                }}
                title="Replay last line"
                aria-label="Replay"
              >
                <RotateCcw size={16} />
              </button>
            )}
            {phase === "listening" && (
              <button
                type="button"
                className={styles.secondaryBtn}
                style={{ height: "42px", borderRadius: "999px", padding: "0 14px" }}
                onClick={handleSendEarly}
                title="Send now without waiting for pause"
              >
                <Send size={14} /> Send
              </button>
            )}
          </>
        )}

        <button
          type="button"
          className={styles.primaryBtn}
          style={{
            height: "42px",
            borderRadius: "999px",
            padding: "0 18px",
            background: questCleared ? "var(--k-emerald)" : "#e11d48",
          }}
          onClick={handleEndConversation}
        >
          <PhoneOff size={15} /> End &amp; Bank
        </button>
      </div>
    </div>
  );
}
