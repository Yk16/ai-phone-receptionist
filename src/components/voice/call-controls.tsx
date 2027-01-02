"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Mic, MicOff, PhoneCall, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVoiceCall } from "./voice-call-provider";
import { formatDuration } from "./livekit-call";

export function CallDuration() {
  const { startedAt, endedAt } = useVoiceCall();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (startedAt === null || endedAt !== null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, endedAt]);
  const ms = startedAt === null ? 0 : Math.max(0, (endedAt ?? now) - startedAt);
  return <span role="timer" aria-label="Call duration" className="font-mono text-sm tabular-nums">{formatDuration(Math.floor(ms / 1000))}</span>;
}

export function CallControls({ compact = false }: { compact?: boolean }) {
  const { disconnect, toggleMic, micMuted, micPending, mode, phase } = useVoiceCall();
  const cancel = phase === "connecting";
  const muteLabel = micMuted ? "Unmute" : "Mute";
  const endLabel = cancel ? "Cancel" : "End call";
  return (
    <div className="flex shrink-0 gap-2">
      {mode === "livekit" && !cancel && (
        <Button aria-label={muteLabel} title={muteLabel} variant={micMuted ? "secondary" : "outline"}
          disabled={micPending} onClick={toggleMic} className={compact ? "size-9 p-0!" : "px-3"}>
          {micMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
          {!compact && muteLabel}
        </Button>
      )}
      <Button aria-label={endLabel} title={endLabel} variant="danger" onClick={disconnect} className={compact ? "size-9 p-0!" : "px-3"}>
        <PhoneOff className="size-4" />{!compact && endLabel}
      </Button>
    </div>
  );
}

export function DashboardCallBar() {
  const { inCall, busyStatus, micMuted, handsFree, mode, phase } = useVoiceCall();
  const path = usePathname();
  if (!inCall || path === "/receptionist") return null;
  return (
    <div className="sticky top-16 z-20 flex items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50 px-4 py-2 sm:px-8">
      <Link href="/receptionist" aria-label="Return to call" className="flex min-w-0 items-center gap-2 text-sm font-medium text-indigo-800">
        <PhoneCall className="size-4 shrink-0" />
        <span className="hidden sm:inline">Return to call</span>
        <CallDuration />
        <span className="truncate text-xs capitalize">
          {phase !== "connected" ? busyStatus : micMuted ? "Mic muted" : mode === "livekit" || handsFree ? "Mic on · " + busyStatus : busyStatus}
        </span>
      </Link>
      <CallControls compact />
    </div>
  );
}
