"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const API_URL = "https://www.youtube.com/iframe_api";
const VIDEO_ERRORS = new Set([2, 5, 100, 101, 150]);

function loadPlayerApi(signal) {
  if (window.YT?.Player) return Promise.resolve(window.YT.Player);

  return new Promise((resolve, reject) => {
    let script = document.querySelector(`script[src="${API_URL}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = API_URL;
      script.async = true;
      document.head.append(script);
    }

    const interval = window.setInterval(() => {
      if (!window.YT?.Player) return;
      cleanUp();
      resolve(window.YT.Player);
    }, 75);
    const timeout = window.setTimeout(fail, 12_000);

    function cleanUp() {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
      script.removeEventListener("error", fail);
      signal.removeEventListener("abort", abort);
    }

    function fail() {
      cleanUp();
      if (!window.YT?.Player) script.remove();
      reject(new Error("YouTube could not load."));
    }

    function abort() {
      cleanUp();
      reject(signal.reason);
    }

    script.addEventListener("error", fail, { once: true });
    signal.addEventListener("abort", abort, { once: true });
  });
}

function newPlayback(videoId = "") {
  return { videoId, playing: false, sample: null, triedMuted: false };
}

export function useShortsPlayer(videoId, onWatch, initialSound) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const playbackRef = useRef(newPlayback());
  const onWatchRef = useRef(onWatch);
  const soundRef = useRef(initialSound);
  const [soundOn, setSoundOn] = useState(initialSound);
  const [ready, setReady] = useState(false);
  const [feedback, setFeedback] = useState({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    onWatchRef.current = onWatch;
  }, [onWatch]);

  const samplePlayback = useCallback(() => {
    const playback = playbackRef.current;
    const player = playerRef.current;
    if (
      !playback.playing || document.hidden || !player ||
      player.getVideoData?.()?.video_id !== playback.videoId ||
      player.isMuted?.() || player.getVolume?.() === 0
    ) {
      playback.sample = null;
      return;
    }

    const position = player.getCurrentTime();
    const now = performance.now();
    const rate = player.getPlaybackRate?.() || 1;
    const previous = playback.sample;
    playback.sample = { position, now };
    if (!previous) return;

    const elapsed = (now - previous.now) / 1000;
    const advanced = (position - previous.position) / rate;
    if (advanced > 0 && advanced <= elapsed + 0.5) {
      onWatchRef.current(Math.min(advanced, elapsed));
    }
  }, []);

  const flushPlayback = samplePlayback;

  useEffect(() => {
    const controller = new AbortController();
    const host = hostRef.current;
    let readyTimeout;

    function onReady(event) {
      if (controller.signal.aborted || event.target !== playerRef.current) return;
      window.clearTimeout(readyTimeout);
      if (soundRef.current) event.target.unMute();
      else event.target.mute();
      setReady(true);
    }

    function onStateChange(event) {
      if (event.target !== playerRef.current) return;
      const playback = playbackRef.current;
      if (event.target.getVideoData?.()?.video_id !== playback.videoId) return;
      const state = window.YT.PlayerState;
      if (event.data === state.PLAYING && !document.hidden) {
        playback.playing = true;
        samplePlayback();
        setFeedback({ kind: "playing", videoId: playback.videoId });
        return;
      }

      flushPlayback();
      playback.playing = false;
      playback.sample = null;
      if (event.data === state.ENDED && !document.hidden) {
        event.target.seekTo(0, true);
        event.target.playVideo();
      }
    }

    function onAutoplayBlocked(event) {
      const playback = playbackRef.current;
      if (event.target !== playerRef.current || document.hidden) return;
      if (soundRef.current && !playback.triedMuted) {
        playback.triedMuted = true;
        event.target.mute();
        soundRef.current = false;
        setSoundOn(false);
        event.target.playVideo();
        return;
      }
      setFeedback({ kind: "tap", videoId: playback.videoId });
    }

    function onError(event) {
      if (event.target !== playerRef.current) return;
      const reportedVideoId = event.target.getVideoData?.()?.video_id;
      if (reportedVideoId && reportedVideoId !== playbackRef.current.videoId) return;
      flushPlayback();
      playbackRef.current.playing = false;
      setFeedback({
        kind: VIDEO_ERRORS.has(event.data) ? "unavailable" : "error",
        videoId: playbackRef.current.videoId,
      });
    }

    void loadPlayerApi(controller.signal).then((Player) => {
      if (controller.signal.aborted || !host) return;
      // YouTube replaces this child with the iframe. React owns the parent.
      const mount = document.createElement("div");
      host.replaceChildren(mount);
      playerRef.current = new Player(mount, {
        width: "100%",
        height: "100%",
        playerVars: {
          playsinline: 1,
          controls: 1,
          rel: 0,
          hl: "ja",
          cc_lang_pref: "ja",
          origin: window.location.origin,
        },
        events: { onReady, onStateChange, onAutoplayBlocked, onError },
      });
      readyTimeout = window.setTimeout(() => setFeedback({ kind: "error" }), 12_000);
    }).catch(() => {
      if (!controller.signal.aborted) setFeedback({ kind: "error" });
    });

    return () => {
      controller.abort();
      window.clearTimeout(readyTimeout);
      flushPlayback();
      playbackRef.current = newPlayback();
      const player = playerRef.current;
      playerRef.current = null;
      player?.destroy?.();
    };
  }, [attempt, flushPlayback, samplePlayback]);

  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;
    flushPlayback();
    playbackRef.current = newPlayback(videoId);
    if (!videoId) {
      player.pauseVideo();
      return;
    }
    if (document.hidden) {
      player.cueVideoById(videoId);
      return;
    }

    player.loadVideoById(videoId);
    const timeout = window.setTimeout(() => {
      setFeedback((current) => current.videoId === videoId
        ? current
        : { kind: "error", videoId });
    }, 15_000);
    return () => window.clearTimeout(timeout);
  }, [videoId, ready, flushPlayback]);

  useEffect(() => {
    const timer = window.setInterval(samplePlayback, 250);
    function pauseWhenHidden() {
      if (!document.hidden) return;
      flushPlayback();
      playbackRef.current.playing = false;
      playerRef.current?.pauseVideo?.();
    }
    document.addEventListener("visibilitychange", pauseWhenHidden);
    window.addEventListener("pagehide", flushPlayback);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      window.removeEventListener("pagehide", flushPlayback);
    };
  }, [flushPlayback, samplePlayback]);

  function toggleSound() {
    const player = playerRef.current;
    if (!ready || !player) return;
    samplePlayback();
    const next = player.isMuted() || player.getVolume() === 0;
    if (next) {
      if (player.getVolume() === 0) player.setVolume(80);
      player.unMute();
      player.playVideo();
    } else {
      player.mute();
    }
    soundRef.current = next;
    setSoundOn(next);
    return next;
  }

  function retry() {
    setReady(false);
    setFeedback({ kind: "loading" });
    setAttempt((value) => value + 1);
  }

  function pausePlayback() {
    flushPlayback();
    playbackRef.current.playing = false;
    playbackRef.current.sample = null;
    playerRef.current?.pauseVideo?.();
  }

  const status = feedback.videoId && feedback.videoId !== videoId ? "loading" : feedback.kind;
  return { hostRef, status, ready, soundOn, toggleSound, retry, flushPlayback, pausePlayback };
}
