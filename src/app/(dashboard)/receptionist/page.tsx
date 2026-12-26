"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Phone, PhoneOff, Send, Square, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { useVoiceCall } from "@/components/voice/voice-call-provider";

export default function ReceptionistPage() {
  const {
    connected, handsFree, toggleHandsFree, clearError,
    reviewEnabled, toggleReview, reviewClip,
    busyStatus,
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
  } = useVoiceCall();

  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const preview = useRef<HTMLAudioElement | null>(null);
  const canReview = connected && !handsFree && !isRecording && !!reviewClip;

  useEffect(() => {
    const audio = preview.current;
    if (!audio || !reviewClip || !canReview) return;
    const url = URL.createObjectURL(reviewClip);
    audio.src = url;
    return () => {
      audio.pause();
      URL.revokeObjectURL(url);
    };
  }, [reviewClip, canReview]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages]);

  const onSend = () => {
    const text = input.trim();
    if (!text) return;
    sendText(text);
    setInput("");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">AI Receptionist</h1>
        <p className="mt-1 text-sm text-slate-500">Talk to your receptionist in the browser. Calls, transcripts and actions are saved automatically.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card className="min-h-[560px]">
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle>Live conversation</CardTitle>
              <CardDescription>
                Status: <span className={cn("font-medium", connected ? "text-emerald-600" : "text-slate-500")}>{connected || busyStatus === "connecting" ? busyStatus : "disconnected"}</span>
                {callId ? <span className="ml-2 text-slate-400">Call: {callId.slice(0, 8)}</span> : null}
              </CardDescription>
            </div>
            <div className="flex gap-2">
              {!connected ? (
                <Button onClick={connect}><Phone className="mr-2 size-4" />Start call</Button>
              ) : (
                <Button variant="secondary" onClick={disconnect}><PhoneOff className="mr-2 size-4" />End call</Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {error ? <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error} <button onClick={clearError} className="underline">Dismiss</button></div> : null}

            <div ref={listRef} className="h-[360px] space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4">
              {messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Press “Start call” to begin.</div>
              ) : messages.map((m, i) => (
                <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}> 
                  <div className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                    m.role === "user" && "bg-indigo-600 text-white",
                    m.role === "assistant" && "bg-white border border-slate-200 text-slate-800",
                    m.role === "system" && "bg-amber-50 border border-amber-200 text-amber-800"
                  )}>
                    <div className="mb-1 text-[10px] uppercase tracking-wide opacity-70">{m.role}</div>
                    <div className="whitespace-pre-wrap">{m.text}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={connected ? "Type a message..." : "Start a call to chat"}
                disabled={!connected || isRecording || busyStatus === "recording"}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSend(); } }}
              />
              <Button onClick={onSend} disabled={!connected || !input.trim() || isRecording || busyStatus === "recording"}><Send className="size-4" /></Button>
              {handsFree ? null : !isRecording ? (
                <Button
                  variant="secondary"
                  onClick={() => void startRecording()}
                  disabled={!connected || busyStatus === "thinking" || busyStatus === "transcribing" || busyStatus === "processing"}
                  title="Record your question"
                >
                  <Mic className="mr-2 size-4" />Speak
                </Button>
              ) : (
                <>
                  <Button onClick={() => void stopRecordingAndSend()} title="Stop recording and send">
                    <Square className="mr-2 size-4" />Stop &amp; send ({recordSeconds}s)
                  </Button>
                  <Button variant="ghost" onClick={cancelRecording} title="Cancel recording">
                    <X className="size-4" />
                  </Button>
                </>
              )}
            </div>
            {connected && <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={isRecording} aria-pressed={handsFree} onClick={toggleHandsFree}>
                <Mic className="mr-2 size-4" />{handsFree ? "Stop hands-free" : "Enable hands-free"}
              </Button>
              <span className="text-xs text-slate-600" role="status">{busyStatus}</span>
            </div>}
            {connected && <div className="space-y-2 text-xs text-slate-600">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={reviewEnabled} disabled={busyStatus === "recording"}
                  onChange={event => toggleReview(event.target.checked)} />
                Keep the latest hands-free clip in this tab for review
              </label>
              {reviewEnabled && <p>Stop hands-free to listen. Uncheck or end the call to clear the clip.</p>}
              {canReview && <audio controls ref={preview} aria-label="Last hands-free microphone clip" />}
            </div>}
            <p className="text-xs text-slate-500">
              {handsFree ? "Your microphone stays active across dashboard pages. Pause to send, or speak to interrupt. Use headphones to reduce echo." : isRecording
                ? "Recording... click “Stop & send” when you finish speaking (auto-stops at 60s)."
                : "Voice uses your microphone, sends your recording for local STT (Faster-Whisper), replies via Ollama, and plays local TTS (Kokoro) when available."}
            </p>
            {connected ? <p className="text-xs text-emerald-700">Call stays active while you navigate to other dashboard pages. Return here to continue.</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Voice runtime status</CardTitle>
            <CardDescription>Local-first stack (no paid APIs).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <StatusRow label="Transport" value={voiceStatus?.mode ?? "browser-websocket"} ok />
            <StatusRow label="Ollama" value={voiceStatus?.ollama?.ok ? `Connected (${voiceStatus.ollama.model})` : (voiceStatus?.ollama?.error ?? "Checking...")} ok={Boolean(voiceStatus?.ollama?.ok)} />
            <StatusRow label="STT" value={voiceStatus?.stt?.provider ?? "faster-whisper-local"} ok />
            <StatusRow label="TTS" value={voiceStatus?.tts?.provider ?? "kokoro-local"} ok />
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-medium text-slate-700">Setup (one-time)</p>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                <li>Install Python deps: <code>pip install faster-whisper kokoro soundfile numpy</code></li>
                <li>Pull model: <code>ollama pull qwen3.5:2b</code></li>
                <li>Keep Ollama running on <code>127.0.0.1:11434</code>.</li>
              </ul>
            </div>
            <div className="rounded-lg bg-indigo-50 p-3 text-xs text-indigo-800">
              <div className="flex items-center gap-2 font-medium"><Volume2 className="size-4" />What gets saved</div>
              <p className="mt-1">Each browser call creates a Call Session with transcript messages. When the AI books/checks availability or creates a handoff, it uses your existing APIs and data.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StatusRow({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
      <span className="text-slate-500">{label}</span>
      <span className={cn("text-right font-medium", ok ? "text-emerald-700" : "text-amber-700")}>{value}</span>
    </div>
  );
}
