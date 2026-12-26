"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { listen, Playback } from "./hands-free";
import { api } from "@/lib/api";

export type VoiceMsg = { role: "assistant" | "user" | "system"; text: string };

type ServerEvent =
  | { type: "ready"; callSessionId: string; sessionId: string; businessName: string; greeting: string }
  | { type: "assistant_text"; text: string }
  | { type: "user_text"; text: string }
  | { type: "assistant_audio"; audioBase64: string; mime: string }
  | { type: "status"; status: string }
  | { type: "error"; message: string }
  | { type: "ended"; summary?: string | null }
  | { type: "interrupted" }
  | { type: "pong" };

export type VoiceStatusInfo = {
  mode?: string;
  ollama?: { ok: boolean; model: string; error?: string };
  stt?: { provider?: string };
  tts?: { provider?: string };
} | null;

type VoiceCallContextValue = {
  reviewEnabled: boolean;
  toggleReview: (enabled: boolean) => void;
  reviewClip: Blob | null;
  handsFree: boolean;
  toggleHandsFree: () => void;
  connected: boolean;
  busyStatus: string;
  messages: VoiceMsg[];
  error: string | null;
  callId: string | null;
  voiceStatus: VoiceStatusInfo;
  isRecording: boolean;
  recordSeconds: number;
  connect: () => void;
  disconnect: () => void;
  sendText: (text: string) => void;
  startRecording: () => Promise<void>;
  stopRecordingAndSend: () => Promise<void>;
  cancelRecording: () => void;
  clearError: () => void;
};

const VoiceCallContext = createContext<VoiceCallContextValue | null>(null);

function wsUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_VOICE_WS_URL;
  if (explicit) return explicit;
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
  const url = new URL(apiBase);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/voice";
  url.search = "";
  return url.toString();
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    let chunk = "";
    for (let j = 0; j < sub.length; j++) chunk += String.fromCharCode(sub[j]);
    binary += chunk;
  }
  return btoa(binary);
}

async function blobToWavBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    const sampleRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * sampleRate));
    const offline = new OfflineAudioContext(1, frameCount, sampleRate);
    const source = offline.createBufferSource();
    const mono = offline.createBuffer(1, decoded.length, decoded.sampleRate);
    const tmp = new Float32Array(decoded.length);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < data.length; i++) tmp[i] += data[i] / decoded.numberOfChannels;
    }
    mono.copyToChannel(tmp, 0);
    source.buffer = mono;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const wav = encodeWav(pcm, sampleRate);
    return uint8ToBase64(new Uint8Array(wav));
  } finally {
    await audioCtx.close().catch(() => undefined);
  }
}

function encodeWav(samples: Int16Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) view.setInt16(offset, samples[i], true);
  return buffer;
}

export function VoiceCallProvider({ children }: { children: React.ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [busyStatus, setBusyStatus] = useState<string>("idle");
  const [messages, setMessages] = useState<VoiceMsg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [callId, setCallId] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusInfo>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordIntervalRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);
  const resolveStopRef = useRef<((blob: Blob | null) => void) | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [reviewClip, setReviewClip] = useState<Blob | null>(null);
  const [reviewEnabled, setReviewEnabled] = useState(false);
  const review = useRef(false);
  const toggleReview = useCallback((enabled: boolean) => {
    review.current = enabled;
    setReviewEnabled(enabled);
    setReviewClip(null);
  }, []);
  const [loadingMic, setLoadingMic] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [playing, setPlaying] = useState(false);
  const auto = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const muted = useRef(0);
  const [player] = useState(() => new Playback(setPlaying,
    () => setError("Playback blocked. Allow audio in the browser or read the transcript.")));

  const interrupt = useCallback(() => {
    player.stop();
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      muted.current++;
      ws.send(JSON.stringify({ type: "interrupt" }));
    }
  }, [player]);

  const stopListening = useCallback(() => {
    auto.current?.abort();
    auto.current = null;
    setHandsFree(false);
    setLoadingMic(false);
    setDetecting(false);
  }, []);

  const toggleHandsFree = useCallback(() => {
    if (auto.current) return stopListening();
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || mediaRecorderRef.current) return;
    const controller = new AbortController();
    auto.current = controller;
    setHandsFree(true);
    setError(null);
    setLoadingMic(true);
    const fail = (message: string) => {
      if (controller.signal.aborted) return;
      stopListening();
      setBusyStatus("idle");
      setError(message);
    };
    void listen(ws, controller.signal, () => ++sequence.current, active => {
      if (active) interrupt();
      setDetecting(active);
    }, fail, {
      playbackActive: () => player.echoRisk(),
      reviewEnabled: () => review.current,
      onReview: samples => setReviewClip(new Blob([encodeWav(samples, 16000)], { type: "audio/wav" })),
    }).then(() => {
      if (!controller.signal.aborted) setLoadingMic(false);
    }).catch(e => fail("Hands-free unavailable. Check mic permissions or type. " + e.message));
  }, [interrupt, player, stopListening]);

  useEffect(() => {
    api.get<{ mode?: string; ollama?: { ok: boolean; model: string; error?: string }; stt?: { provider?: string }; tts?: { provider?: string } }>("/voice/status")
      .then((r) => setVoiceStatus(r.data))
      .catch(() => undefined);
  }, []);

  const append = useCallback((m: VoiceMsg) => setMessages((prev) => [...prev, m]), []);

  const cleanupRecording = useCallback(() => {
    if (recordTimerRef.current) { window.clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
    if (recordIntervalRef.current) { window.clearInterval(recordIntervalRef.current); recordIntervalRef.current = null; }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try { mediaRecorderRef.current.stop(); } catch {}
    }
    resolveStopRef.current?.(null);
    resolveStopRef.current = null;
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    recordChunksRef.current = [];
    setIsRecording(false);
    setRecordSeconds(0);
  }, []);

  const connect = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) return;
    setError(null);
    muted.current = 0;
    setBusyStatus("connecting");
    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "start" }));
    };
    ws.onmessage = (ev) => {
      if (wsRef.current !== ws) return;
      let msg: ServerEvent;
      try { msg = JSON.parse(String(ev.data)) as ServerEvent; } catch { return; }
      if (msg.type === "ready") {
        setConnected(true);
        setBusyStatus("idle");
        setCallId(msg.callSessionId);
        append({ role: "system", text: `Connected to ${msg.businessName}.` });
      } else if (msg.type === "assistant_text") {
        append({ role: "assistant", text: msg.text });
      } else if (msg.type === "user_text") {
        setError(null);
        append({ role: "user", text: msg.text });
      } else if (msg.type === "assistant_audio") {
        if (!muted.current) player.push(msg.audioBase64);
      } else if (msg.type === "interrupted") {
        muted.current = Math.max(0, muted.current - 1);
      } else if (msg.type === "status") {
        if (msg.status === "tts_unavailable") setError("Voice output unavailable. Read the transcript or check Kokoro.");
        else if (msg.status === "checking_availability") setBusyStatus("Checking availability");
        else setBusyStatus(msg.status);
      } else if (msg.type === "error") {
        setBusyStatus("idle");
        setError(msg.message);
      } else if (msg.type === "ended") {
        setConnected(false);
        setBusyStatus("ended");
        append({ role: "system", text: msg.summary ? `Call ended. Summary: ${msg.summary}` : "Call ended." });
      }
    };
    ws.onclose = (event) => {
      if (wsRef.current !== ws) return;
      toggleReview(false);
      stopListening();
      cleanupRecording();
      player.stop();
      if (!event.wasClean) setError("Call disconnected. Check the API and sign in again before restarting.");
      setConnected(false);
      setBusyStatus((s) => (s === "ended" ? s : "idle"));
      if (wsRef.current === ws) wsRef.current = null;
    };
    ws.onerror = () => { setError("WebSocket connection failed. Is the backend running?"); };
  }, [append, cleanupRecording, player, stopListening, toggleReview]);

  const disconnect = useCallback(() => {
    toggleReview(false);
    stopListening();
    player.stop();
    cleanupRecording();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "end" }));
    }
    ws?.close();
    wsRef.current = null;
    setConnected(false);
    setBusyStatus("ended");
  }, [cleanupRecording, player, stopListening, toggleReview]);

  const sendText = useCallback((text: string) => {
    const content = text.trim();
    if (!content || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    interrupt();
    wsRef.current.send(JSON.stringify({ type: "user_text", text: content }));
  }, [interrupt]);

  const sendRecordedBlob = useCallback(async (blob: Blob) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    try {
      setBusyStatus("processing");
      const socket = wsRef.current;
      const b64 = await blobToWavBase64(blob);
      if (socket !== wsRef.current) return;
      if (!b64) throw new Error("Recorded audio was empty");
      wsRef.current.send(JSON.stringify({ type: "audio", data: b64, mime: "audio/wav" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to process recording");
      setBusyStatus("idle");
    }
  }, []);

  const startRecording = useCallback(async () => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    if (isRecording || auto.current) return;
    const socket = wsRef.current;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (socket !== wsRef.current || auto.current || mediaStreamRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      interrupt();
      mediaStreamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      mediaRecorderRef.current = recorder;
      recordChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (e) => { if (mediaRecorderRef.current === recorder && e.data.size > 0) recordChunksRef.current.push(e.data); };
      recorder.onstop = () => {
        if (mediaRecorderRef.current !== recorder) return;
        const shouldDiscard = discardRecordingRef.current;
        const blob = shouldDiscard ? null : new Blob(recordChunksRef.current, { type: mime });
        recordChunksRef.current = [];
        if (recordTimerRef.current) { window.clearTimeout(recordTimerRef.current); recordTimerRef.current = null; }
        if (recordIntervalRef.current) { window.clearInterval(recordIntervalRef.current); recordIntervalRef.current = null; }
        if (mediaStreamRef.current) { mediaStreamRef.current.getTracks().forEach((t) => t.stop()); mediaStreamRef.current = null; }
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordSeconds(0);
        const resolver = resolveStopRef.current;
        resolveStopRef.current = null;
        if (resolver) resolver(blob);
        else if (blob?.size) void sendRecordedBlob(blob);
      };

      recorder.start(250);
      setIsRecording(true);
      setBusyStatus("recording");
      setRecordSeconds(0);
      recordIntervalRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
      recordTimerRef.current = window.setTimeout(() => {
        const rec = mediaRecorderRef.current;
        if (rec && rec.state !== "inactive") {
          try { rec.stop(); } catch {}
        }
      }, 60_000);
    } catch (e) {
      cleanupRecording();
      setError(e instanceof Error ? e.message : "Microphone permission/error");
      setBusyStatus("idle");
    }
  }, [cleanupRecording, isRecording, interrupt, sendRecordedBlob]);

  const stopRecordingAndSend = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setBusyStatus("processing");
    const blob = await new Promise<Blob | null>((resolve) => {
      resolveStopRef.current = resolve;
      discardRecordingRef.current = false;
      try { recorder.stop(); } catch { resolve(null); }
    });
    if (!blob || blob.size === 0) {
      setBusyStatus("idle");
      return;
    }
    await sendRecordedBlob(blob);
  }, [sendRecordedBlob]);

  const cancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      cleanupRecording();
      setBusyStatus("idle");
      return;
    }
    discardRecordingRef.current = true;
    try { recorder.stop(); } catch { cleanupRecording(); }
    setBusyStatus("idle");
  }, [cleanupRecording]);

  const clearError = useCallback(() => setError(null), []);

  // Clean up only when provider unmounts (leaving dashboard), not on page navigation.
  useEffect(() => {
    return () => {
      stopListening();
      player.stop();
      cleanupRecording();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify({ type: "end" })); } catch {}
      }
      try { ws?.close(); } catch {}
      wsRef.current = null;
    };
  }, [cleanupRecording, player, stopListening]);

  const value = useMemo<VoiceCallContextValue>(() => ({
    reviewEnabled, toggleReview, reviewClip,
    connected,
    handsFree,
    toggleHandsFree,
    busyStatus: loadingMic ? "starting microphone" : detecting || isRecording ? "recording" : playing ? "speaking" :
      handsFree && busyStatus === "idle" ? "listening" : busyStatus,
    messages,
    error,
    callId,
    voiceStatus,
    isRecording,
    recordSeconds,
    connect,
    disconnect,
    sendText,
    startRecording,
    stopRecordingAndSend,
    cancelRecording,
    clearError,
  }), [reviewEnabled, toggleReview, reviewClip, connected, handsFree, toggleHandsFree, detecting, playing, loadingMic, busyStatus, messages, error, callId, voiceStatus, isRecording, recordSeconds, connect, disconnect, sendText, startRecording, stopRecordingAndSend, cancelRecording, clearError]);

  return <VoiceCallContext.Provider value={value}>{children}</VoiceCallContext.Provider>;
}

export function useVoiceCall() {
  const ctx = useContext(VoiceCallContext);
  if (!ctx) throw new Error("useVoiceCall must be used within VoiceCallProvider");
  return ctx;
}
