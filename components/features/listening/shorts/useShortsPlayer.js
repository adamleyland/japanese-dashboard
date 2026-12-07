"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const API_URL = "https://www.youtube.com/iframe_api";
const VIDEO_ERRORS = new Set([2, 5, 100, 101, 150]);

export function preloadYouTubePlayerApi() {
  if (typeof window === "undefined" || window.YT?.Player) return;
  if (document.querySelector(`script[src="${API_URL}"]`)) return;
  const script = document.createElement("script");
  script.src = API_URL;
  script.async = true;
  document.head.append(script);
}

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
    }, 60);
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
  return {
    videoId,
    playing: false,
    sample: null,
    triedMuted: false,
    playingSince: 0,
    startPosition: 0,
    loadedAt: performance.now(),
  };
}

export function useShortsPlayer(
  videoId,
  onWatch,
  initialSound = true,
  onEnded = null,
  open = true,
  initialCaptions = false,
) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const openRef = useRef(open);
  const playbackRef = useRef(newPlayback());
  const targetVideoIdRef = useRef(videoId);
  const loadedVideoIdRef = useRef("");
  const onWatchRef = useRef(onWatch);
  const onEndedRef = useRef(onEnded);
  const soundRef = useRef(initialSound);
  const captionsRef = useRef(initialCaptions);
  const [soundOn, setSoundOn] = useState(initialSound);
  const [captionsOn, setCaptionsOn] = useState(initialCaptions);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [ready, setReady] = useState(false);
  const [feedback, setFeedback] = useState({ kind: "loading" });
  const [playedVideoId, setPlayedVideoId] = useState("");
  const [revealedVideoId, setRevealedVideoId] = useState("");
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    onWatchRef.current = onWatch;
  }, [onWatch]);

  useLayoutEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);

  useLayoutEffect(() => {
    targetVideoIdRef.current = videoId;
  }, [videoId]);

  useLayoutEffect(() => {
    openRef.current = open;
  }, [open]);

  const flushPlayback = useCallback(() => {
    const playback = playbackRef.current;
    const player = playerRef.current;
    const reportedVideoId = player?.getVideoData?.()?.video_id;
    const playerState = player?.getPlayerState?.();
    const playingState = window.YT?.PlayerState?.PLAYING;
    if (
      !openRef.current || !playback.playing || document.hidden || !player || !playback.videoId ||
      (reportedVideoId && reportedVideoId !== playback.videoId) ||
      (typeof playerState === "number" && typeof playingState === "number" && playerState !== playingState)
    ) {
      if (
        playback.playing &&
        (!openRef.current || (typeof playerState === "number" && typeof playingState === "number" && playerState !== playingState))
      ) {
        playback.playing = false;
      }
      playback.sample = null;
      return false;
    }

    const position = player.getCurrentTime?.();
    const now = performance.now();
    const rate = player.getPlaybackRate?.() || 1;
    if (typeof position !== "number" || !Number.isFinite(position)) {
      playback.sample = null;
      return true;
    }

    const previous = playback.sample;
    if (!previous) {
      playback.sample = { position, now };
      return true;
    }

    if (position === previous.position) return true;

    const elapsed = (now - previous.now) / 1000;
    const advanced = (position - previous.position) / rate;
    playback.sample = { position, now };
    if (advanced > 0 && elapsed > 0 && advanced <= elapsed + 0.75) {
      onWatchRef.current(Math.min(advanced, elapsed));
    }
    return true;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const host = hostRef.current;
    let readyTimeout;

    function applySoundPreference(player) {
      if (soundRef.current) {
        if (player.getVolume?.() === 0) player.setVolume(100);
        player.unMute?.();
      } else {
        player.mute?.();
      }
    }

    function applyCaptionsPreference(player, { force = false } = {}) {
      if (!captionsRef.current && !force) return;
      try {
        if (captionsRef.current) {
          player.loadModule?.("captions");
          const tracks = player.getOption?.("captions", "tracklist");
          if (Array.isArray(tracks) && tracks.length) {
            const japaneseTrack =
              tracks.find((track) => track?.languageCode === "ja") ||
              tracks.find((track) => String(track?.languageCode || "").startsWith("ja")) ||
              tracks[0];
            player.setOption?.("captions", "track", japaneseTrack);
          } else {
            player.setOption?.("captions", "track", { languageCode: "ja" });
          }
        } else {
          player.setOption?.("captions", "track", {});
          player.unloadModule?.("captions");
        }
      } catch {
        // Ignore if this video has no caption tracks available.
      }
    }

    function onApiChange(event) {
      if (event.target !== playerRef.current) return;
      applyCaptionsPreference(event.target);
    }

    function onReady(event) {
      if (controller.signal.aborted || event.target !== playerRef.current) return;
      window.clearTimeout(readyTimeout);
      readyRef.current = true;
      applySoundPreference(event.target);
      applyCaptionsPreference(event.target);
      setReady(true);

      const currentVideoId = targetVideoIdRef.current;
      if (!currentVideoId || document.hidden) return;

      if (!openRef.current) {
        // Stay silently cued and warm until the user taps the Shorts button.
        if (loadedVideoIdRef.current !== currentVideoId) {
          loadedVideoIdRef.current = currentVideoId;
          playbackRef.current = newPlayback(currentVideoId);
          event.target.cueVideoById(currentVideoId);
        }
        return;
      }

      if (loadedVideoIdRef.current !== currentVideoId) {
        loadedVideoIdRef.current = currentVideoId;
        playbackRef.current = newPlayback(currentVideoId);
        event.target.loadVideoById(currentVideoId);
        return;
      }

      const playerState = event.target.getPlayerState?.();
      const state = window.YT?.PlayerState;
      if (state && playerState !== state.PLAYING && playerState !== state.BUFFERING) {
        event.target.playVideo?.();
      }
    }

    function onStateChange(event) {
      if (event.target !== playerRef.current) return;
      const playback = playbackRef.current;
      const reportedVideoId = event.target.getVideoData?.()?.video_id;
      if (!playback.videoId || (reportedVideoId && reportedVideoId !== playback.videoId)) return;
      const state = window.YT.PlayerState;
      if (event.data === state.PLAYING && !document.hidden) {
        if (!openRef.current) {
          event.target.pauseVideo?.();
          return;
        }
        playback.playing = true;
        if (!playback.playingSince) {
          playback.playingSince = performance.now();
          playback.startPosition = event.target.getCurrentTime?.() || 0;
        }
        applyCaptionsPreference(event.target);
        flushPlayback();
        setPlayedVideoId(playback.videoId);
        setFeedback({ kind: "playing", videoId: playback.videoId });
        return;
      }

      flushPlayback();
      playback.playing = false;
      playback.sample = null;
      if (openRef.current) {
        setFeedback({
          kind: event.data === state.BUFFERING ? "loading" : "paused",
          videoId: playback.videoId,
        });
      }
      if (event.data === state.ENDED && !document.hidden && openRef.current) {
        if (onEndedRef.current?.() === true) return;
        event.target.seekTo(0, true);
        event.target.playVideo();
      }
    }

    function onAutoplayBlocked(event) {
      const playback = playbackRef.current;
      if (event.target !== playerRef.current || document.hidden || !openRef.current) return;
      if (soundRef.current && !playback.triedMuted) {
        playback.triedMuted = true;
        event.target.mute?.();
        soundRef.current = false;
        setSoundOn(false);
        setNeedsSoundTap(true);
        event.target.playVideo?.();
        return;
      }
      flushPlayback();
      playback.playing = false;
      playback.sample = null;
      setFeedback({ kind: "tap", videoId: playback.videoId });
    }

    function onError(event) {
      if (event.target !== playerRef.current) return;
      const reportedVideoId = event.target.getVideoData?.()?.video_id;
      if (reportedVideoId && reportedVideoId !== playbackRef.current.videoId) return;
      flushPlayback();
      playbackRef.current.playing = false;
      playbackRef.current.sample = null;
      if (openRef.current) {
        setFeedback({
          kind: VIDEO_ERRORS.has(event.data) ? "unavailable" : "error",
          videoId: playbackRef.current.videoId,
        });
      }
    }

    function mountPlayer(Player) {
      if (controller.signal.aborted || !host) return;
      // YouTube replaces this child with the iframe. React owns the parent.
      const mount = document.createElement("div");
      host.replaceChildren(mount);
      const initialVideoId = targetVideoIdRef.current;
      loadedVideoIdRef.current = initialVideoId;
      playbackRef.current = newPlayback(initialVideoId);
      playerRef.current = new Player(mount, {
        width: "100%",
        height: "100%",
        ...(initialVideoId ? { videoId: initialVideoId } : {}),
        playerVars: {
          autoplay: openRef.current ? 1 : 0,
          mute: soundRef.current ? 0 : 1,
          playsinline: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          rel: 0,
          hl: "ja",
          cc_lang_pref: "ja",
          cc_load_policy: captionsRef.current ? 1 : 0,
          origin: window.location.origin,
        },
        events: { onReady, onStateChange, onApiChange, onAutoplayBlocked, onError },
      });
      readyTimeout = window.setTimeout(() => {
        if (openRef.current) setFeedback({ kind: "error" });
      }, 12_000);
    }

    if (window.YT?.Player) {
      mountPlayer(window.YT.Player);
    } else {
      void loadPlayerApi(controller.signal).then(mountPlayer).catch(() => {
        if (!controller.signal.aborted && openRef.current) setFeedback({ kind: "error" });
      });
    }

    return () => {
      controller.abort();
      window.clearTimeout(readyTimeout);
      flushPlayback();
      readyRef.current = false;
      loadedVideoIdRef.current = "";
      playbackRef.current = newPlayback();
      const player = playerRef.current;
      playerRef.current = null;
      player?.destroy?.();
    };
  }, [attempt, flushPlayback]);

  useEffect(() => {
    const player = playerRef.current;
    if (!ready || !player) return;

    if (!open) {
      flushPlayback();
      playbackRef.current.playing = false;
      playbackRef.current.sample = null;
      player.pauseVideo?.();
      return;
    }

    if (!videoId) {
      flushPlayback();
      loadedVideoIdRef.current = "";
      playbackRef.current = newPlayback();
      player.pauseVideo();
      return;
    }

    if (loadedVideoIdRef.current !== videoId) {
      flushPlayback();
      loadedVideoIdRef.current = videoId;
      playbackRef.current = newPlayback(videoId);
      if (soundRef.current) {
        if (player.getVolume?.() === 0) player.setVolume(100);
        player.unMute?.();
      } else {
        player.mute?.();
      }
      if (document.hidden) {
        player.cueVideoById(videoId);
        return;
      }
      player.loadVideoById(videoId);
    } else if (!document.hidden) {
      // Skip calling playVideo() if loadVideoNow() just called loadVideoById() for this video;
      // firing playVideo() while YouTube is still UNSTARTED wakes YouTube's play/pause HUD overlay.
      const recentlyLoaded = performance.now() - (playbackRef.current.loadedAt || 0) < 3500;
      const playerState = player.getPlayerState?.();
      const state = window.YT?.PlayerState;
      if (
        !recentlyLoaded &&
        state &&
        (playerState === state.PAUSED || playerState === state.CUED || playerState === state.ENDED)
      ) {
        if (soundRef.current) {
          if (player.getVolume?.() === 0) player.setVolume(100);
          player.unMute?.();
        }
        player.playVideo?.();
      }
    } else {
      return;
    }

    const timeout = window.setTimeout(() => {
      setFeedback((current) => current.videoId === videoId
        ? current
        : { kind: "error", videoId });
    }, 15_000);
    return () => window.clearTimeout(timeout);
  }, [videoId, ready, open, flushPlayback]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!openRef.current) return;
      const playback = playbackRef.current;
      const wasPlaying = playback.playing;
      const stillPlaying = flushPlayback();
      if (stillPlaying && playback.videoId && playback.playingSince) {
        const position = playerRef.current?.getCurrentTime?.() || 0;
        const elapsedSincePlay = performance.now() - playback.playingSince;
        if (position - playback.startPosition >= 0.2 || position >= 0.25 || elapsedSincePlay >= 380) {
          const idToReveal = playback.videoId;
          setRevealedVideoId((current) => (current === idToReveal ? current : idToReveal));
        }
      }
      if (wasPlaying && !stillPlaying) {
        setFeedback((current) => current.kind === "playing"
          ? { kind: "paused", videoId: playbackRef.current.videoId }
          : current);
      }
    }, 80);
    function pauseWhenHidden() {
      if (!document.hidden) return;
      flushPlayback();
      playbackRef.current.playing = false;
      playbackRef.current.sample = null;
      setFeedback((current) => current.kind === "playing"
        ? { kind: "paused", videoId: playbackRef.current.videoId }
        : current);
      playerRef.current?.pauseVideo?.();
    }
    document.addEventListener("visibilitychange", pauseWhenHidden);
    window.addEventListener("pagehide", flushPlayback);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      window.removeEventListener("pagehide", flushPlayback);
    };
  }, [flushPlayback]);

  // Invoked synchronously inside the Shorts button click handler so mobile browsers
  // propagate the user gesture directly into the already-warm YouTube iframe with sound on.
  function startWithGesture() {
    openRef.current = true;
    soundRef.current = true;
    setSoundOn(true);
    setNeedsSoundTap(false);
    playbackRef.current.triedMuted = false;

    const player = playerRef.current;
    const currentVideoId = targetVideoIdRef.current;
    if (!readyRef.current || !player || !currentVideoId) return;

    if (player.getVolume?.() === 0) player.setVolume(100);
    player.unMute?.();
    if (loadedVideoIdRef.current !== currentVideoId) {
      loadedVideoIdRef.current = currentVideoId;
      playbackRef.current = newPlayback(currentVideoId);
      player.loadVideoById(currentVideoId);
    } else {
      player.playVideo?.();
    }
  }

  function unmuteAndPlay() {
    const player = playerRef.current;
    if (!ready || !player) return;
    flushPlayback();
    if (player.getVolume?.() === 0) player.setVolume(100);
    player.unMute?.();
    soundRef.current = true;
    setSoundOn(true);
    setNeedsSoundTap(false);
    if (!playbackRef.current.playing) player.playVideo?.();
  }

  function toggleSound() {
    const player = playerRef.current;
    if (!ready || !player) return;
    flushPlayback();
    const next = !soundRef.current || Boolean(player.isMuted?.());
    if (next) {
      if (player.getVolume?.() === 0) player.setVolume(100);
      player.unMute?.();
      setNeedsSoundTap(false);
      if (feedback.kind === "tap") player.playVideo?.();
    } else {
      player.mute?.();
      setNeedsSoundTap(false);
    }
    soundRef.current = next;
    setSoundOn(next);
    return next;
  }

  function toggleCaptions() {
    const player = playerRef.current;
    const next = !captionsRef.current;
    captionsRef.current = next;
    setCaptionsOn(next);
    if (ready && player) {
      try {
        if (next) {
          player.loadModule?.("captions");
          const tracks = player.getOption?.("captions", "tracklist");
          if (Array.isArray(tracks) && tracks.length) {
            const japaneseTrack =
              tracks.find((track) => track?.languageCode === "ja") ||
              tracks.find((track) => String(track?.languageCode || "").startsWith("ja")) ||
              tracks[0];
            player.setOption?.("captions", "track", japaneseTrack);
          } else {
            player.setOption?.("captions", "track", { languageCode: "ja" });
          }
        } else {
          player.setOption?.("captions", "track", {});
          player.unloadModule?.("captions");
        }
      } catch {
        // Ignore if this video has no caption tracks available.
      }
    }
    return next;
  }

  function loadVideoNow(nextVideoId) {
    const player = playerRef.current;
    if (!readyRef.current || !player || !nextVideoId || document.hidden) return;
    if (loadedVideoIdRef.current === nextVideoId) return;
    flushPlayback();
    loadedVideoIdRef.current = nextVideoId;
    playbackRef.current = newPlayback(nextVideoId);
    if (soundRef.current) {
      if (player.getVolume?.() === 0) player.setVolume(100);
      player.unMute?.();
    } else {
      player.mute?.();
    }
    player.loadVideoById(nextVideoId);
  }

  function retry() {
    readyRef.current = false;
    loadedVideoIdRef.current = "";
    setReady(false);
    setPlayedVideoId("");
    setRevealedVideoId("");
    setFeedback({ kind: "loading" });
    setAttempt((value) => value + 1);
  }

  function playPlayback() {
    const player = playerRef.current;
    if (!ready || !player || !playbackRef.current.videoId) return;
    if (soundRef.current) {
      if (player.getVolume?.() === 0) player.setVolume(100);
      player.unMute?.();
    }
    player.playVideo?.();
  }

  function pausePlayback() {
    flushPlayback();
    playbackRef.current.playing = false;
    playbackRef.current.sample = null;
    setFeedback((current) => current.kind === "playing"
      ? { kind: "paused", videoId: playbackRef.current.videoId }
      : current);
    playerRef.current?.pauseVideo?.();
  }

  function togglePlayback() {
    if (playbackRef.current.playing) pausePlayback();
    else playPlayback();
  }

  const status = feedback.videoId && feedback.videoId !== videoId ? "loading" : feedback.kind;
  const isPlaying = open && Boolean(videoId) && status === "playing";
  const hasStarted = open && Boolean(videoId) && playedVideoId === videoId;
  const isRevealed = open && Boolean(videoId) && revealedVideoId === videoId;

  return {
    hostRef,
    status,
    ready,
    isPlaying,
    hasStarted,
    isRevealed,
    soundOn,
    captionsOn,
    needsSoundTap,
    startWithGesture,
    loadVideoNow,
    unmuteAndPlay,
    toggleSound,
    toggleCaptions,
    retry,
    flushPlayback,
    playPlayback,
    pausePlayback,
    togglePlayback,
  };
}
