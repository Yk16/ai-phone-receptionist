"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Clock3, Headphones, LoaderCircle, MessagesSquare, Mic, MicOff, Phone, Radio, RefreshCw, Send, Square, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { CallControls, CallDuration } from "@/components/voice/call-controls";
import { useVoiceCall } from "@/components/voice/voice-call-provider";

export default function ReceptionistPage() {
  const {
    mode, selectMode, phase, inCall, connected, busyStatus, messages, voiceStatus,
    connect, error, clearError, micMuted, blocked, resumeAudio, checking, statusFailed,
  } = useVoiceCall();
  const live = mode === "livekit";
  const offline = live && (voiceStatus?.livekit !== "ready" || voiceStatus.livekitAgent === "unavailable");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages]);

  const progress = phase === "connecting" || phase === "reconnecting";
  const status = inCall ? busyStatus : phase === "ended" ? "Call ended" : "Ready to start";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">AI Receptionist</h1>
          <p className="mt-1 text-sm text-slate-500">Make a browser call and follow the conversation in real time.</p>
        </div>
        <div role="group" aria-label="Call mode" className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          {(["livekit", "websocket"] as const).map(value => {
            const Icon = value === "livekit" ? Radio : MessagesSquare;
            return (
              <button key={value} type="button" disabled={inCall} aria-pressed={mode === value}
                onClick={() => selectMode(value)}
                className={cn("flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition",
                  mode === value ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 enabled:hover:text-slate-900 disabled:opacity-60")}>
                <Icon className="size-4" />{value === "livekit" ? "LiveKit" : "WebSocket"}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.52fr)]">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="items-center">
            <div className="flex items-center gap-2">
              <MessagesSquare className="size-4 text-indigo-600" />
              <CardTitle>{phase === "ended" ? "Last conversation" : "Live transcript"}</CardTitle>
            </div>
            <div className="flex items-center gap-1.5 text-slate-500"><Clock3 className="size-3.5" /><CallDuration /></div>
          </CardHeader>
          {error && <div role="alert" className="flex items-center justify-between gap-2 border-b border-rose-100 bg-rose-50 px-5 py-3 text-sm text-rose-800">
            {error}<button aria-label="Dismiss error" onClick={clearError}><X className="size-4" /></button>
          </div>}
          {blocked && inCall && <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-5 py-3 text-sm text-amber-900">
            Your browser paused call audio.
            <Button size="sm" onClick={resumeAudio}><Volume2 className="size-4" />Enable audio</Button>
          </div>}
          <div ref={list} role="log" aria-label="Live transcript" className="scrollbar-thin h-[clamp(245px,42dvh,460px)] space-y-4 overflow-y-auto bg-slate-50/60 px-4 py-5 sm:px-6">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <div className="mb-3 rounded-full bg-indigo-100/50 p-3 ring-8 ring-indigo-50">
                  <div className="grid size-14 place-content-center rounded-full bg-indigo-600 text-white shadow-md shadow-indigo-200">
                    {progress ? <LoaderCircle className="size-7 animate-spin" /> : <AudioLines className="size-7" />}
                  </div>
                </div>
                <h2 className="text-base font-semibold text-slate-900">{progress ? busyStatus : live ? "Hands-free conversation" : "Talk or type"}</h2>
                <p className="max-w-xs text-sm leading-relaxed text-slate-500">
                  {progress ? "Your transcript will appear here." : live ? "Start a call to turn on your microphone. Speak naturally and pause for a reply." : "Start a call to type a message, record a question, or turn on hands-free mode."}
                </p>
              </div>
            ) : messages.map((m, i) => m.role === "system" ? (
              <p key={i} className="text-center text-xs text-slate-500">{m.text}</p>
            ) : (
              <div key={i} className={cn("flex flex-col", m.role === "user" ? "items-end" : "items-start")}>
                <span className="mb-1 px-1 text-xs font-medium text-slate-500">{m.role === "user" ? "You" : "Receptionist"}</span>
                <div className={cn("max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere sm:max-w-[82%]",
                  m.role === "user" ? "rounded-tr-sm bg-indigo-600 text-white" : "rounded-tl-sm border border-slate-200 bg-white text-slate-800 shadow-sm")}>
                  {m.text}
                </div>
              </div>
            ))}
          </div>
          <CardContent className="space-y-4 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="status" className="flex items-center gap-2 text-sm font-medium text-slate-700">
                {progress ? <LoaderCircle className="size-4 animate-spin text-amber-600" />
                  : !inCall ? <span className="size-2 rounded-full bg-slate-300" />
                  : status === "Receptionist speaking" ? <AudioLines className="size-5 animate-pulse text-indigo-600" />
                  : micMuted ? <MicOff className="size-4 text-amber-600" />
                  : <span className="size-2 rounded-full bg-emerald-500 ring-4 ring-emerald-50" />}
                <span className="first-letter:uppercase">{offline && !inCall ? "LiveKit unavailable" : status}</span>
              </div>
              {inCall ? <CallControls /> :
                <Button onClick={connect} disabled={offline || (!voiceStatus && checking && !statusFailed)}>
                  <Phone className="size-4" />Start call
                </Button>}
            </div>
            {live && connected && <p className="flex items-center gap-2 text-xs text-slate-500">
              {micMuted ? <MicOff className="size-4" /> : <Mic className="size-4 text-emerald-600" />}
              {micMuted ? "Your microphone is muted. You can still hear the receptionist." : "Microphone on. Speak at any time to interrupt the receptionist."}
            </p>}
            {live && offline && !inCall && <p className="text-sm text-amber-800">Check Voice services or select WebSocket to continue.</p>}
            {!live && <WebSocketComposer />}
          </CardContent>
        </Card>
        <Services />
      </div>
    </div>
  );
}

function Services() {
  const { voiceStatus: info, checking, statusFailed, refreshStatus, mode } = useVoiceCall();
  const live = mode === "livekit";
  const label = (value?: string) => statusFailed ? "Unknown" : !value ? "Checking" :
    value === "ready" ? "Ready" : value === "disabled" ? "Disabled" : value === "unknown" ? "Unknown" : "Offline";
  return <div className="space-y-5">
    <Card>
      <CardHeader className="items-center py-3">
        <CardTitle>Voice services</CardTitle>
        <button aria-label="Refresh services" title="Refresh services" disabled={checking} onClick={() => refreshStatus()}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100">
          <RefreshCw className={cn("size-4", checking && "animate-spin")} />
        </button>
      </CardHeader>
      <CardContent className="divide-y divide-slate-100 py-1">
        <Service label="LiveKit server" value={label(info?.livekit)} />
        <Service label="Browser agent" value={label(info?.livekitAgent)} />
        <Service label="Phone agent" value={label(info?.sipAgent)} />
        <Service label="Ollama" value={label(info?.ollama ? info.ollama.ok ? "ready" : "unavailable" : undefined)} />
        <Service label="Speech recognition" value="Faster-Whisper" />
        <Service label="Voice synthesis" value="Kokoro" />
      </CardContent>
      {statusFailed ? <p className="px-5 pb-4 text-xs text-amber-800">Could not check services. Check the API and refresh.</p> :
        (info?.livekit !== "ready" || info?.livekitAgent === "unavailable") && info && <p className="px-5 pb-4 text-xs text-amber-800">
          {info.livekit !== "ready" ? "Start LiveKit and refresh." : "Start the voice agent and refresh."}
          <code className="mt-2 block rounded-lg bg-amber-50 p-2 break-all">npm --prefix server run livekit:{info.livekit !== "ready" ? "up" : "agent"}</code>
        </p>}
    </Card>
    <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/70 p-5 text-sm leading-relaxed text-indigo-900">
      <h2 className="flex items-center gap-2 font-semibold"><Headphones className="size-4" />{live ? "Calling with LiveKit" : "Calling with WebSocket"}</h2>
      <p>{live ? "Use headphones to reduce echo. Switch to WebSocket before starting a call if you prefer to type." : "Use Speak for a single question or enable hands-free for continuous conversation."}</p>
      <p>Calls stay active across dashboard pages. Find saved transcripts under Calls.</p>
    </div>
  </div>;
}

function Service({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 py-3.5 text-sm">
      <span className="text-slate-600">{label}</span>
      <span className={cn("flex items-center gap-1.5 text-right text-xs font-medium",
        value === "Ready" ? "text-emerald-700" : ["Offline", "Disabled"].includes(value) ? "text-amber-700" : "text-slate-700")}>
        {["Ready", "Offline", "Disabled"].includes(value) && <span className="size-1.5 rounded-full bg-current" />}
        {value}
      </span>
    </div>
  );
}

function WebSocketComposer() {
  const {
    connected, handsFree, toggleHandsFree, reviewEnabled, toggleReview, reviewClip,
    busyStatus, isRecording, recordSeconds, sendText, startRecording, stopRecordingAndSend, cancelRecording,
  } = useVoiceCall();
  const [input, setInput] = useState("");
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

  const onSend = () => {
    const text = input.trim();
    if (!text) return;
    sendText(text);
    setInput("");
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Input aria-label="Message" className="min-w-32 flex-1"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={connected ? "Type a message..." : "Start a call to chat"}
          disabled={!connected || isRecording || busyStatus === "Recording"}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSend(); } }}
        />
        <Button aria-label="Send message" onClick={onSend} disabled={!connected || !input.trim() || isRecording || busyStatus === "Recording"}><Send className="size-4" /></Button>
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
      </div>}
      {connected && <div className="space-y-2 text-xs text-slate-600">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={reviewEnabled} disabled={busyStatus === "Recording"}
            onChange={event => toggleReview(event.target.checked)} />
          Keep the latest hands-free clip in this tab for review
        </label>
        {reviewEnabled && <p>Stop hands-free to listen. Uncheck or end the call to clear the clip.</p>}
        {canReview && <audio controls ref={preview} aria-label="Last hands-free microphone clip" />}
      </div>}
    </>
  );
}
