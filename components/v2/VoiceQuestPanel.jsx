"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Compass,
  Eye,
  EyeOff,
  Gauge,
  Lightbulb,
  Loader2,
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
  X,
} from "lucide-react";
import {
  getDifficultyLevel,
  VOICE_DIFFICULTY_LEVELS,
  VOICE_QUEST_CATEGORIES,
  VOICE_QUESTS,
} from "@/data/voiceQuests";
import { playBountyClaimSfx, playQuestObjectiveChime, unlockAudio } from "@/lib/sushiAudio";
import { hapticBank, hapticBoss, hapticSuccess, hapticTap } from "@/lib/haptics";
import { TappableText } from "./TappableText";
import styles from "./Kotonoha.module.css";

const VOICE_ENGINE_STORAGE_KEY = "kotonoha_voice_engine_v1";
const VOICE_LEVEL_STORAGE_KEY = "kotonoha_voice_level_v1";
const VOICE_CLEARED_STORAGE_KEY = "kotonoha_voice_quests_cleared_v1";
const VOICE_ENGINES = [
  { key: "live-mini", label: "Live Mini", sub: "Fast WebRTC" },
  { key: "live-full", label: "Live Pro", sub: "Flagship" },
  { key: "openrouter", label: "GPT-Audio", sub: "Turn-based" },
];

const CARD_SHELL_STYLE = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  width: "100%",
  maxWidth: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  overflow: "hidden",
};

const STACK_GRID_STYLE = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  minWidth: 0,
  maxWidth: "100%",
  boxSizing: "border-box",
};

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
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr)",
        justifyItems: "center",
        gap: "12px",
        padding: "10px 0 4px",
        width: "100%",
        maxWidth: "100%",
        minWidth: 0,
      }}
    >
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
          textAlign: "center",
          maxWidth: "100%",
          overflowWrap: "break-word",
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
  syncedClearedQuests,
  syncedVoiceSettings,
  onCloudQuestCleared,
  onCloudVoiceSettings,
  onCloudVoiceScore,
  onCelebrateCircuit,
}) {
  const [questIdx, setQuestIdx] = useState(() => Math.floor(Date.now() / 86400000) % VOICE_QUESTS.length);
  const quest = VOICE_QUESTS[questIdx % VOICE_QUESTS.length];

  const [voiceEngine, setVoiceEngine] = useState(() => {
    if (VOICE_ENGINES.some((e) => e.key === syncedVoiceSettings?.engine)) {
      return syncedVoiceSettings.engine;
    }
    if (typeof window === "undefined") return "live-mini";
    const saved = window.localStorage.getItem(VOICE_ENGINE_STORAGE_KEY);
    return VOICE_ENGINES.some((e) => e.key === saved) ? saved : "live-mini";
  });
  const [voiceLevel, setVoiceLevel] = useState(() => {
    if (VOICE_DIFFICULTY_LEVELS.some((l) => l.id === syncedVoiceSettings?.level)) {
      return syncedVoiceSettings.level;
    }
    if (typeof window === "undefined") return "n3";
    const saved = window.localStorage.getItem(VOICE_LEVEL_STORAGE_KEY);
    return VOICE_DIFFICULTY_LEVELS.some((l) => l.id === saved) ? saved : "n3";
  });
  const [clearedQuestIds, setClearedQuestIds] = useState(() => {
    const base = Array.isArray(syncedClearedQuests) ? syncedClearedQuests : [];
    if (typeof window === "undefined") return base;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(VOICE_CLEARED_STORAGE_KEY) || "[]");
      const localArr = Array.isArray(parsed) ? parsed : [];
      return [...new Set([...localArr, ...base])];
    } catch {
      return base;
    }
  });
  const [showLibrary, setShowLibrary] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [showEngineDrawer, setShowEngineDrawer] = useState(false);
  const [showFullTranscript, setShowFullTranscript] = useState(false);
  const [micMuted, setMicMuted] = useState(false);

  const [active, setActive] = useState(false);
  const [phase, setPhase] = useState("idle"); // "idle" | "connecting" | "speaking" | "listening" | "thinking"
  const [micLevel, setMicLevel] = useState(0);
  const [messages, setMessages] = useState([]);
  const [completed, setCompleted] = useState(() => quest.objectives.map(() => false));
  const [questCleared, setQuestCleared] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showPhraseHint, setShowPhraseHint] = useState(false);
  const [celebrateBanner, setCelebrateBanner] = useState("");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const celebrateTimerRef = useRef(null);
  const voiceLevelRef = useRef(voiceLevel);

  const markQuestClearedPersist = useCallback(
    (questId) => {
      if (!questId) return;
      setClearedQuestIds((prev) => {
        const next = prev.includes(questId) ? prev : [...prev, questId];
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(VOICE_CLEARED_STORAGE_KEY, JSON.stringify(next));
          } catch {}
        }
        onCloudQuestCleared?.(next);
        return next;
      });
    },
    [onCloudQuestCleared],
  );

  const selectVoiceLevel = useCallback(
    (nextLevel) => {
      hapticTap();
      setVoiceLevel(nextLevel);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(VOICE_LEVEL_STORAGE_KEY, nextLevel);
        } catch {}
      }
      onCloudVoiceSettings?.({ level: nextLevel, engine: voiceEngine });
    },
    [onCloudVoiceSettings, voiceEngine],
  );

  // Hydrate live cross-device cloud updates (Desktop <-> Phone!)
  useEffect(() => {
    if (!Array.isArray(syncedClearedQuests) || syncedClearedQuests.length === 0) return;
    setClearedQuestIds((prev) => {
      const merged = [...new Set([...prev, ...syncedClearedQuests])];
      if (merged.length === prev.length) return prev;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(VOICE_CLEARED_STORAGE_KEY, JSON.stringify(merged));
        } catch {}
      }
      return merged;
    });
  }, [syncedClearedQuests]);

  useEffect(() => {
    if (!syncedVoiceSettings || typeof syncedVoiceSettings !== "object") return;
    if (VOICE_DIFFICULTY_LEVELS.some((l) => l.id === syncedVoiceSettings.level)) {
      setVoiceLevel(syncedVoiceSettings.level);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(VOICE_LEVEL_STORAGE_KEY, syncedVoiceSettings.level);
        } catch {}
      }
    }
    if (VOICE_ENGINES.some((e) => e.key === syncedVoiceSettings.engine)) {
      setVoiceEngine(syncedVoiceSettings.engine);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, syncedVoiceSettings.engine);
        } catch {}
      }
    }
  }, [syncedVoiceSettings]);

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

  const selectVoiceEngine = useCallback(
    (nextKey) => {
      hapticTap();
      setVoiceEngine(nextKey);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, nextKey);
        } catch {}
      }
      onCloudVoiceSettings?.({ level: voiceLevelRef.current, engine: nextKey });
    },
    [onCloudVoiceSettings],
  );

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
  useEffect(() => {
    voiceLevelRef.current = voiceLevel;
  }, [voiceLevel]);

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
            level: voiceLevelRef.current,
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
        const totalObj = currentQuest.objectives.length;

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
          markQuestClearedPersist(currentQuest.id);
          triggerObjectiveCelebrate(`★ Mission Complete! ${totalObj}/${totalObj}`, {
            isVictory: true,
            stepNum: totalObj,
          });
          onNotify?.("Quest Complete! Time counts toward Shadowing.");
        } else if (nextDone > prevDone) {
          triggerObjectiveCelebrate(`✓ Objective ${nextDone}/${totalObj} Clear!`, {
            isVictory: false,
            stepNum: nextDone,
          });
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
    [markQuestClearedPersist, onNotify, playNpcAndResumeListen, questCleared, triggerObjectiveCelebrate],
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
            level: voiceLevelRef.current,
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

              const totalObj = currentQuest.objectives.length;
              if (nextCompleted.every(Boolean) && !questClearedRef.current) {
                questClearedRef.current = true;
                setQuestCleared(true);
                markQuestClearedPersist(currentQuest.id);
                triggerObjectiveCelebrate(`★ Mission Complete! ${totalObj}/${totalObj}`, {
                  isVictory: true,
                  stepNum: totalObj,
                });
                onNotify?.("Quest Complete! Time counts toward Shadowing.");
              } else if (nextDone > prevDone) {
                triggerObjectiveCelebrate(`✓ Objective ${idx + 1} Clear! (${nextDone}/${totalObj})`, {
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
    [markQuestClearedPersist, onNotify, stopListening, stopRealtime, triggerObjectiveCelebrate],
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
        body: JSON.stringify({ action: "start", questId: quest.id, level: voiceLevelRef.current }),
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

  const [recap, setRecap] = useState(null); // Post-call AI Scorecard & tappable phrase mining!

  const handleEndConversation = useCallback(() => {
    activeRef.current = false;
    sessionSeqRef.current += 1;
    stopAudio();
    stopRealtime();
    stopListening(true);

    const bankedSeconds = elapsedSec;
    if (bankedSeconds >= 10) {
      hapticBank();
      onBankShadowingSeconds?.(bankedSeconds);
      onNotify?.(`Banked ${Math.max(1, Math.round(bankedSeconds / 60))}m to Shadowing`);
    }

    const currentMessages = messagesRef.current;
    const currentCompleted = completedRef.current;
    const totalObjectives = quest.objectives.length;
    const doneCount = currentCompleted.filter(Boolean).length;
    const wasCleared = questCleared || (totalObjectives > 0 && doneCount >= totalObjectives);
    if (wasCleared) {
      markQuestClearedPersist(quest.id);
    }

    const npcTurns = currentMessages.filter((m) => m.role === "npc" && m.text);
    const userTurns = currentMessages.filter((m) => m.role === "user" && m.text);
    const latestCoachTip =
      [...currentMessages].reverse().find((m) => m.role === "npc" && m.coachTip)?.coachTip || "";

    if (userTurns.length > 0) {
      const recapId = `recap_${Date.now()}`;
      setShowFullTranscript(false);
      setRecap({
        id: recapId,
        questId: quest.id,
        questEmoji: quest.emoji,
        questTitle: quest.title,
        levelLabel: getDifficultyLevel(voiceLevelRef.current).label,
        cleared: wasCleared,
        doneCount,
        totalObjectives,
        elapsedSec: bankedSeconds,
        phrases: npcTurns.slice(-4).map((m) => ({ id: m.id, text: m.text, audioUrl: m.audioUrl || "" })),
        coachNote: latestCoachTip,
        loadingReview: true,
        reviewError: "",
        review: null,
      });

      // Kick off fast Post-Call AI Feedback Scorecard asynchronously
      fetch("/api/japanese/voice-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questId: quest.id,
          level: voiceLevelRef.current,
          completed: currentCompleted,
          messages: currentMessages.map((m) => ({ role: m.role, text: m.text })),
        }),
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.review) {
            throw new Error(data?.error || "Could not load feedback scorecard.");
          }
          setRecap((prev) =>
            prev && prev.id === recapId ? { ...prev, loadingReview: false, review: data.review } : prev,
          );
          onCloudVoiceScore?.({
            id: recapId,
            questId: quest.id,
            questTitle: quest.title,
            score: Number(data.review.overallScore || 0),
            ratingLabel: data.review.ratingLabel || "",
            cleared: wasCleared,
            level: voiceLevelRef.current,
            elapsedSec: bankedSeconds,
            createdAt: new Date().toISOString(),
          });
        })
        .catch((err) => {
          setRecap((prev) =>
            prev && prev.id === recapId
              ? { ...prev, loadingReview: false, reviewError: err?.message || "Scorecard unavailable." }
              : prev,
          );
        });
    }

    setActive(false);
    setPhase("idle");
    setElapsedSec(0);
    if (wasCleared) {
      onCompleteStage?.();
    }
  }, [
    elapsedSec,
    markQuestClearedPersist,
    onBankShadowingSeconds,
    onCloudVoiceScore,
    onCompleteStage,
    onNotify,
    quest.emoji,
    quest.id,
    quest.objectives.length,
    quest.title,
    questCleared,
    stopAudio,
    stopListening,
    stopRealtime,
  ]);

  const pickNextUnplayedQuest = useCallback(() => {
    hapticTap();
    setRecap(null);
    const total = VOICE_QUESTS.length;
    for (let step = 1; step <= total; step += 1) {
      const idx = (questIdx + step) % total;
      if (!clearedQuestIds.includes(VOICE_QUESTS[idx].id)) {
        setQuestIdx(idx);
        return;
      }
    }
    setQuestIdx((i) => (i + 1) % total);
  }, [clearedQuestIds, questIdx]);

  const shuffleQuest = useCallback(() => {
    hapticTap();
    const pool =
      selectedCategory === "all"
        ? VOICE_QUESTS
        : VOICE_QUESTS.filter((q) => q.category === selectedCategory);
    if (pool.length <= 1) {
      setQuestIdx((i) => (i + 1) % VOICE_QUESTS.length);
      return;
    }
    const candidates = pool.filter((q) => q.id !== quest.id);
    const next = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    const nextIdx = VOICE_QUESTS.findIndex((q) => q.id === next.id);
    if (nextIdx >= 0) setQuestIdx(nextIdx);
  }, [quest.id, selectedCategory]);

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

  const activeLevelObj = getDifficultyLevel(voiceLevel);
  const completedCount = completed.filter(Boolean).length;
  const totalObjectives = quest.objectives.length;
  const activeObjectiveIdx = completed.findIndex((done) => !done);
  const currentHintPhrase =
    activeObjectiveIdx >= 0 ? quest.objectiveHints?.[activeObjectiveIdx] || "" : "";
  const isCurrentQuestPreviouslyCleared = clearedQuestIds.includes(quest.id);
  const filteredQuests =
    selectedCategory === "all"
      ? VOICE_QUESTS
      : VOICE_QUESTS.filter((q) => q.category === selectedCategory);

  const latestNpc = [...messages].reverse().find((m) => m.role === "npc") || null;
  const latestUser = [...messages].reverse().find((m) => m.role === "user") || null;

  // POST-CALL FEEDBACK SCORECARD VIEW (Modern Coaching Loop!)
  if (!active && recap) {
    const rev = recap.review;
    const score = rev?.overallScore ?? null;
    const scoreColor =
      score === null ? "var(--k-indigo)" : score >= 85 ? "var(--k-emerald)" : score >= 70 ? "var(--k-indigo)" : "var(--k-accent)";

    return (
      <div className={styles.card} style={{ ...CARD_SHELL_STYLE, gap: "14px" }}>
        {/* Scorecard Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
            <div
              style={{
                width: "42px",
                height: "42px",
                borderRadius: "14px",
                background: recap.cleared ? "var(--k-emerald-soft)" : "var(--k-accent-soft)",
                display: "grid",
                placeItems: "center",
                fontSize: "20px",
                flexShrink: 0,
              }}
            >
              {recap.questEmoji}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "15px", fontWeight: 900 }}>Session Scorecard</span>
                {recap.cleared && (
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 900,
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "var(--k-emerald-soft)",
                      color: "var(--k-emerald)",
                      letterSpacing: "0.04em",
                    }}
                  >
                    MISSION CLEAR
                  </span>
                )}
              </div>
              <div className={styles.cardSub} style={{ fontSize: "11.5px" }}>
                {recap.questTitle} · {recap.levelLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: "32px", height: "32px", flexShrink: 0 }}
            onClick={() => {
              hapticTap();
              setRecap(null);
            }}
            aria-label="Close scorecard"
          >
            <X size={15} />
          </button>
        </div>

        {/* Metrics Strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
          <div
            style={{
              padding: "10px 8px",
              borderRadius: "14px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "18px", fontWeight: 900, color: scoreColor, fontVariantNumeric: "tabular-nums" }}>
              {recap.loadingReview ? "…" : score !== null ? score : "—"}
            </div>
            <div style={{ fontSize: "10px", fontWeight: 800, color: "var(--k-text-muted)", marginTop: "2px" }}>
              {rev?.ratingLabel || "Fluency Score"}
            </div>
          </div>

          <div
            style={{
              padding: "10px 8px",
              borderRadius: "14px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: "18px",
                fontWeight: 900,
                color: recap.cleared ? "var(--k-emerald)" : "var(--k-text)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {recap.doneCount}/{recap.totalObjectives}
            </div>
            <div style={{ fontSize: "10px", fontWeight: 800, color: "var(--k-text-muted)", marginTop: "2px" }}>
              Objectives
            </div>
          </div>

          <div
            style={{
              padding: "10px 8px",
              borderRadius: "14px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "18px", fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>
              {formatClock(recap.elapsedSec)}
            </div>
            <div style={{ fontSize: "10px", fontWeight: 800, color: "var(--k-text-muted)", marginTop: "2px" }}>
              Speaking Time
            </div>
          </div>
        </div>

        {/* AI Coaching Feedback */}
        {recap.loadingReview ? (
          <div
            style={{
              padding: "18px 14px",
              borderRadius: "15px",
              background: "var(--k-surface-soft)",
              border: "1px solid var(--k-border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "9px",
              fontSize: "12.5px",
              fontWeight: 800,
              color: "var(--k-text-muted)",
            }}
          >
            <Loader2 size={16} className="animate-spin" style={{ color: "var(--k-indigo)" }} />
            <span>Analyzing your Japanese for native phrasing tips…</span>
          </div>
        ) : rev ? (
          <div style={{ display: "grid", gap: "11px" }}>
            {rev.summary && (
              <div
                style={{
                  padding: "10px 13px",
                  borderRadius: "14px",
                  background: "var(--k-surface-soft)",
                  border: "1px solid var(--k-border)",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  lineHeight: 1.45,
                  color: "var(--k-text)",
                }}
              >
                {rev.summary}
              </div>
            )}

            {/* What You Nailed */}
            {rev.nailed?.length > 0 && (
              <div
                style={{
                  padding: "11px 13px",
                  borderRadius: "15px",
                  background: "var(--k-emerald-soft)",
                  border: "1px solid rgba(5,150,105,0.28)",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    fontSize: "10.5px",
                    fontWeight: 900,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    color: "var(--k-emerald)",
                  }}
                >
                  <Award size={13} /> What You Nailed
                </div>
                {rev.nailed.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "8px 10px",
                      borderRadius: "11px",
                      background: "var(--k-surface)",
                      border: "1px solid var(--k-border)",
                      display: "grid",
                      gap: "3px",
                    }}
                  >
                    <div style={{ fontSize: "13.5px", fontWeight: 800, lineHeight: 1.45 }}>
                      <TappableText
                        text={item.jp}
                        savedWordsSet={savedWordsSet}
                        activeWord={activeWord}
                        onTapWord={onTapWord}
                      />
                    </div>
                    {item.note && (
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--k-text-muted)" }}>
                        {item.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* How a Native Would Say It */}
            {rev.upgrades?.length > 0 && (
              <div
                style={{
                  padding: "11px 13px",
                  borderRadius: "15px",
                  background: "var(--k-indigo-soft)",
                  border: "1px solid rgba(79,70,229,0.25)",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px",
                    fontSize: "10.5px",
                    fontWeight: 900,
                    letterSpacing: "0.06em",
                    textTransform: "uppercase",
                    color: "var(--k-indigo)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                    <Sparkles size={13} /> How a Native Would Say It
                  </span>
                  <span style={{ fontSize: "9.5px", opacity: 0.78, textTransform: "none", letterSpacing: 0 }}>
                    Tap words to mine
                  </span>
                </div>
                {rev.upgrades.map((u, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "9px 11px",
                      borderRadius: "12px",
                      background: "var(--k-surface)",
                      border: "1px solid var(--k-border)",
                      display: "grid",
                      gap: "4px",
                    }}
                  >
                    {u.said && (
                      <div style={{ fontSize: "11.5px", color: "var(--k-text-muted)", lineHeight: 1.38 }}>
                        <span style={{ fontWeight: 800, marginRight: "5px" }}>You:</span>
                        <span>{u.said}</span>
                      </div>
                    )}
                    <div style={{ fontSize: "14px", fontWeight: 800, color: "var(--k-text)", lineHeight: 1.48 }}>
                      <TappableText
                        text={u.native}
                        savedWordsSet={savedWordsSet}
                        activeWord={activeWord}
                        onTapWord={onTapWord}
                      />
                    </div>
                    {u.note && (
                      <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--k-indigo)", lineHeight: 1.38 }}>
                        {u.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Next Call Focus */}
            {rev.nextFocus && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "13px",
                  background: "var(--k-surface-soft)",
                  border: "1px solid var(--k-border)",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  fontSize: "12px",
                  lineHeight: 1.42,
                }}
              >
                <Lightbulb size={15} style={{ color: "var(--k-accent)", flexShrink: 0, marginTop: "2px" }} />
                <div>
                  <span style={{ fontWeight: 900, marginRight: "5px" }}>Next focus:</span>
                  <span style={{ color: "var(--k-text-soft)", fontWeight: 600 }}>{rev.nextFocus}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          recap.coachNote && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "13px",
                background: "var(--k-surface-soft)",
                border: "1px solid var(--k-border)",
                fontSize: "12px",
                fontWeight: 700,
                color: "var(--k-text-soft)",
              }}
            >
              💡 Coach note: {recap.coachNote}
            </div>
          )
        )}

        {/* Collapsible NPC Phrases for Mining */}
        {recap.phrases?.length > 0 && (
          <div style={{ display: "grid", gap: "7px" }}>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setShowFullTranscript((v) => !v);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "8px 11px",
                borderRadius: "12px",
                border: "1px solid var(--k-border)",
                background: "var(--k-surface-soft)",
                color: "var(--k-text-soft)",
                fontSize: "11.5px",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              <span>NPC Key Phrases · Tap words to mine ({recap.phrases.length})</span>
              {showFullTranscript ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            <AnimatePresence>
              {showFullTranscript && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ overflow: "hidden", display: "grid", gap: "6px" }}
                >
                  {recap.phrases.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "11px",
                        background: "var(--k-surface-soft)",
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
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Seamless Feedback Loop Actions */}
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.4fr)", gap: "8px", paddingTop: "2px", minWidth: 0 }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ width: "100%", padding: "12px 12px", fontSize: "13px" }}
            onClick={() => {
              hapticTap();
              setRecap(null);
              void handleStartLiveConversation();
            }}
          >
            <RotateCcw size={14} /> Retry
          </button>
          {recap.cleared && onCelebrateCircuit ? (
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "12px 14px", fontSize: "13.5px", background: "var(--k-emerald)" }}
              onClick={() => {
                hapticTap();
                setRecap(null);
                onCelebrateCircuit();
              }}
            >
              <Trophy size={15} /> <span>Finish Circuit</span>
            </button>
          ) : (
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ width: "100%", padding: "12px 14px", fontSize: "13.5px" }}
              onClick={pickNextUnplayedQuest}
            >
              <span>Next Quest</span> <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    );
  }

  // STANDBY VIEW: Modern 24-Quest Browser + JLPT Level Selector + 1-Tap Start (Zero auto-fetch!)
  if (!active) {
    return (
      <div className={styles.card} style={{ ...CARD_SHELL_STYLE, gap: "13px" }}>
        {/* Mission Header + 24-Scenario Library Trigger */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "9px", minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "13px",
                background: isCurrentQuestPreviouslyCleared ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
                border: `1px solid ${isCurrentQuestPreviouslyCleared ? "rgba(5,150,105,0.3)" : "var(--k-border)"}`,
                display: "grid",
                placeItems: "center",
                fontSize: "20px",
                flexShrink: 0,
              }}
            >
              {quest.emoji}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span
                  style={{
                    fontSize: "14.5px",
                    fontWeight: 900,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {quest.title}
                </span>
                {isCurrentQuestPreviouslyCleared && (
                  <CheckCircle2 size={14} style={{ color: "var(--k-emerald)", flexShrink: 0 }} />
                )}
              </div>
              <div
                className={styles.cardSub}
                style={{ fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
              >
                {quest.jpTitle} · {quest.npcName}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
            <button
              type="button"
              className={showLibrary ? styles.primaryBtn : styles.secondaryBtn}
              style={{
                height: "34px",
                padding: "0 10px",
                borderRadius: "11px",
                fontSize: "11.5px",
                gap: "5px",
              }}
              onClick={() => {
                hapticTap();
                setShowLibrary((v) => !v);
              }}
              aria-label="Browse all 24 scenarios"
            >
              <Compass size={13} />
              <span>{VOICE_QUESTS.length}</span>
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              style={{ width: "34px", height: "34px" }}
              onClick={shuffleQuest}
              title="Random scenario"
              aria-label="Shuffle conversation mission"
            >
              <Shuffle size={14} />
            </button>
          </div>
        </div>

        {/* Categorized 24-Scenario Picker Drawer */}
        <AnimatePresence>
          {showLibrary && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              style={{ overflow: "hidden" }}
            >
              <div
                style={{
                  ...STACK_GRID_STYLE,
                  padding: "11px",
                  borderRadius: "16px",
                  background: "var(--k-surface-soft)",
                  border: "1px solid var(--k-border)",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                  <span className={styles.eyebrow}>
                    Scenarios ({clearedQuestIds.length}/{VOICE_QUESTS.length} cleared)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowLibrary(false)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--k-text-muted)",
                      fontSize: "11px",
                      fontWeight: 800,
                      cursor: "pointer",
                      padding: "2px 4px",
                    }}
                  >
                    Close
                  </button>
                </div>

                {/* Category Filter Pills */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                  {VOICE_QUEST_CATEGORIES.map((cat) => {
                    const activeCat = selectedCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          hapticTap();
                          setSelectedCategory(cat.id);
                        }}
                        style={{
                          padding: "5px 9px",
                          borderRadius: "999px",
                          border: activeCat ? "1px solid var(--k-accent)" : "1px solid var(--k-border)",
                          background: activeCat ? "var(--k-accent)" : "var(--k-surface)",
                          color: activeCat ? "#ffffff" : "var(--k-text-soft)",
                          fontSize: "11px",
                          fontWeight: 800,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <span>{cat.emoji}</span>
                        <span>{cat.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Scrollable Scenario Cards */}
                <div
                  style={{
                    ...STACK_GRID_STYLE,
                    maxHeight: "238px",
                    overflowY: "auto",
                    overflowX: "hidden",
                    gap: "6px",
                    paddingRight: "2px",
                  }}
                >
                  {filteredQuests.map((q) => {
                    const isSelected = q.id === quest.id;
                    const isCleared = clearedQuestIds.includes(q.id);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          hapticTap();
                          const nextIdx = VOICE_QUESTS.findIndex((item) => item.id === q.id);
                          if (nextIdx >= 0) setQuestIdx(nextIdx);
                          setShowLibrary(false);
                        }}
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "8px 10px",
                          borderRadius: "12px",
                          border: isSelected ? "1.5px solid var(--k-accent)" : "1px solid var(--k-border)",
                          background: isSelected ? "var(--k-accent-soft)" : "var(--k-surface)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "9px",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                          <span style={{ fontSize: "17px", lineHeight: 1, flexShrink: 0 }}>{q.emoji}</span>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: "12.5px",
                                fontWeight: 800,
                                color: "var(--k-text)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {q.title}
                            </div>
                            <div style={{ fontSize: "10.5px", color: "var(--k-text-muted)", fontWeight: 600 }}>
                              {q.jpTitle} · {q.objectives.length} goals
                            </div>
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                          <span
                            style={{
                              fontSize: "9.5px",
                              fontWeight: 900,
                              padding: "2px 6px",
                              borderRadius: "999px",
                              background: "var(--k-surface-soft)",
                              color: "var(--k-text-muted)",
                              border: "1px solid var(--k-border)",
                            }}
                          >
                            {q.level}
                          </span>
                          {isCleared && <Check size={14} style={{ color: "var(--k-emerald)" }} />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* JLPT Level / Speaking Pace Selector */}
        <div style={{ ...STACK_GRID_STYLE, gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px", minWidth: 0 }}>
            <span className={styles.eyebrow} style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
              <Gauge size={11} /> Speaking Level
            </span>
            <button
              type="button"
              onClick={() => {
                hapticTap();
                setShowEngineDrawer((v) => !v);
              }}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--k-text-muted)",
                fontSize: "10.5px",
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "2px 4px",
              }}
            >
              <Radio size={11} />
              <span>{getEngineLabel(voiceEngine)}</span>
              {showEngineDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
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
            {VOICE_DIFFICULTY_LEVELS.map((lvl) => {
              const selected = voiceLevel === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => selectVoiceLevel(lvl.id)}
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
                  <span>{lvl.label}</span>
                  <span style={{ fontSize: "9.5px", fontWeight: 700, opacity: selected ? 0.88 : 0.62 }}>
                    {lvl.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Voice Engine Switcher (clean & unobtrusive!) */}
        <AnimatePresence>
          {showEngineDrawer && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              style={{ overflow: "hidden" }}
            >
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
                        padding: "6px 5px",
                        borderRadius: "9px",
                        border: "none",
                        background: selected ? "var(--k-indigo)" : "transparent",
                        color: selected ? "#ffffff" : "var(--k-text-soft)",
                        fontSize: "11px",
                        fontWeight: 800,
                        cursor: "pointer",
                        display: "grid",
                        gap: "1px",
                        textAlign: "center",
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
            </motion.div>
          )}
        </AnimatePresence>

        <LiveVoiceOrb
          phase="idle"
          idleLabel={`${activeLevelObj.label} · ${getEngineLabel(voiceEngine)} · Logs to Shadowing`}
        />

        {/* Mission Objectives Preview */}
        <div
          style={{
            ...STACK_GRID_STYLE,
            padding: "11px 13px",
            borderRadius: "15px",
            background: "var(--k-surface-soft)",
            border: "1px solid var(--k-border)",
            gap: "7px",
          }}
        >
          <div style={{ ...STACK_GRID_STYLE, gap: "2px" }}>
            <span className={styles.eyebrow}>Mission Objectives ({totalObjectives})</span>
            <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--k-text-muted)", lineHeight: 1.35 }}>
              {quest.setting}
            </span>
          </div>
          {quest.objectives.map((obj, idx) => (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "8px",
                minWidth: 0,
                fontSize: "12.5px",
                fontWeight: 600,
                lineHeight: 1.38,
              }}
            >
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

        <button
          type="button"
          className={styles.primaryBtn}
          style={{ width: "100%", padding: "14px 16px", fontSize: "14.5px" }}
          onClick={() => {
            hapticTap();
            setShowLibrary(false);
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
    <div className={styles.card} style={{ ...CARD_SHELL_STYLE, gap: "12px" }} data-no-circuit-swipe="true">
      {/* Live Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", minWidth: 0 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: "14px", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {quest.emoji} {quest.title}
          </div>
          <div
            className={styles.cardSub}
            style={{ fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {quest.npcName} · {activeLevelObj.label} · {getEngineLabel(voiceEngine)}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          <span
            className={`${styles.badge} ${questCleared ? styles.badgeEmerald : styles.badgeAccent}`}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {completedCount}/{totalObjectives}
          </span>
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

      {/* Live Monitored Objective Checklist + Smooth Progress Bar */}
      <div
        style={{
          ...STACK_GRID_STYLE,
          padding: "10px 12px",
          borderRadius: "14px",
          background: questCleared ? "var(--k-emerald-soft)" : "var(--k-surface-soft)",
          border: `1px solid ${questCleared ? "rgba(5,150,105,0.42)" : "var(--k-border)"}`,
          gap: "7px",
        }}
      >
        <div
          style={{
            height: "4px",
            borderRadius: "999px",
            background: "var(--k-border)",
            overflow: "hidden",
          }}
        >
          <motion.div
            animate={{ width: `${Math.round((completedCount / Math.max(1, totalObjectives)) * 100)}%` }}
            transition={{ type: "spring", stiffness: 220, damping: 24 }}
            style={{
              height: "100%",
              borderRadius: "999px",
              background: questCleared ? "var(--k-emerald)" : "var(--k-accent)",
            }}
          />
        </div>

        {questCleared && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 900, color: "var(--k-emerald)" }}>
            <Trophy size={14} /> Mission Complete! Keep chatting or tap End for your Scorecard.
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
            ...STACK_GRID_STYLE,
            padding: "11px 13px",
            borderRadius: "15px",
            background: "var(--k-surface-soft)",
            border: "1px solid var(--k-border)",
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

      {/* Interactive Live Call Controls (Hint · Slower · Mute/Send · End & Review) */}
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
          <PhoneOff size={15} /> End &amp; Review
        </button>
      </div>
    </div>
  );
}
