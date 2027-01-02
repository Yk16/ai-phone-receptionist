import { z } from "zod";
import type { LocalAudioTrack, RemoteTrack } from "livekit-client";

export type RoomTicket = { url: string; token: string; roomName: string; identity: string };

const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), callSessionId: z.string(), sessionId: z.string(), businessName: z.string() }),
  z.object({ type: z.literal("assistant_text"), text: z.string() }),
  z.object({ type: z.literal("user_text"), text: z.string() }),
  z.object({ type: z.literal("interrupted") }),
  z.object({ type: z.literal("status"), status: z.string() }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("ended"), summary: z.string().nullish() }),
]);

export type VoiceEvent = z.infer<typeof eventSchema>;
export type LiveControls = { setMuted(muted: boolean): Promise<void>; resume(): Promise<void> };
type CallEvents = {
  event: (message: VoiceEvent) => void;
  status: (label: string) => void;
  controls: (controls: LiveControls) => void;
  reconnecting: (value: boolean, ready: boolean) => void;
  speaker: (who: "caller" | "agent" | null) => void;
  blocked: (value: boolean) => void;
  failed: (message: string) => void;
};

export function decodeAgentEvent(payload: Uint8Array, topic?: string, sender?: string) {
  if (topic !== "receptionist" || sender !== "receptionist" || payload.byteLength > 65536) return;
  try {
    return eventSchema.safeParse(JSON.parse(new TextDecoder().decode(payload))).data;
  } catch {
    return;
  }
}

export function formatDuration(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  return (hours ? pad(hours) + ":" : "") + pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
}

// Own resources for a single attempt, including a permission prompt that
// resolves after the user has already cancelled or left the dashboard.
export async function joinLiveKit(
  signal: AbortSignal, requestTicket: () => Promise<RoomTicket>, events: CallEvents,
) {
  const { Room, RoomEvent, Track, createLocalAudioTrack } = await import("livekit-client");
  if (signal.aborted) return;
  const room = new Room({ disconnectOnPageLeave: true });
  let mic: LocalAudioTrack | undefined;
  let remote: RemoteTrack | undefined;
  let ticket: RoomTicket | undefined;
  let ready = false;
  let reconnecting = false;
  let timer: number | undefined;
  const audio = document.createElement("audio");
  audio.autoplay = true;
  audio.hidden = true;
  document.body.appendChild(audio);

  function deadline(message: string, ms: number) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => events.failed(message), ms);
  }

  function detach() {
    remote?.detach(audio);
    remote = undefined;
    audio.pause();
    audio.srcObject = null;
  }

  signal.addEventListener("abort", () => {
    window.clearTimeout(timer);
    room.removeAllListeners();
    mic?.stop();
    detach();
    audio.remove();
    void room.dispose().catch(() => undefined);
  }, { once: true });

  function reconnect() {
    if (reconnecting) return;
    reconnecting = true;
    events.speaker(null);
    events.reconnecting(true, ready);
    deadline("Could not restore the call. Check your connection and start a new call.", 30_000);
  }

  function waitForAgent() {
    if (reconnecting) return;
    if (!room.remoteParticipants.has("receptionist")) {
      deadline("No receptionist joined. The agent may be busy. Retry or switch to WebSocket.", 15_000);
    } else if (!ready) {
      deadline("The receptionist did not start. Check the agent or use WebSocket.", 30_000);
    } else if (!remote) {
      deadline("Could not receive the receptionist’s audio. Please start a new call.", 15_000);
    } else {
      window.clearTimeout(timer);
    }
  }

  room.on(RoomEvent.Reconnecting, reconnect);
  room.on(RoomEvent.SignalReconnecting, reconnect);
  room.on(RoomEvent.Reconnected, () => {
    reconnecting = false;
    events.reconnecting(false, ready);
    waitForAgent();
  });
  room.on(RoomEvent.ParticipantConnected, participant => {
    if (participant.identity === "receptionist") waitForAgent();
  });
  room.on(RoomEvent.Disconnected, () => events.failed("LiveKit disconnected. Start a new call or switch to WebSocket."));
  room.on(RoomEvent.ParticipantDisconnected, participant => {
    if (!reconnecting && participant.identity === "receptionist") {
      events.failed("The receptionist left the room. Check the agent and start a new call.");
    }
  });
  room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
    if (participant.identity !== "receptionist" || track.kind !== Track.Kind.Audio) return;
    if (remote) detach();
    remote = track;
    track.attach(audio);
    if (ready && !reconnecting) window.clearTimeout(timer);
  });
  room.on(RoomEvent.TrackUnsubscribed, track => {
    if (track === remote) detach();
  });
  room.on(RoomEvent.AudioPlaybackStatusChanged, () => events.blocked(!room.canPlaybackAudio));
  room.on(RoomEvent.ActiveSpeakersChanged, speakers => {
    if (reconnecting) return;
    const caller = speakers.some(p => p.isLocal && !mic?.isMuted);
    const agent = speakers.some(p => p.identity === "receptionist");
    events.speaker(caller ? "caller" : agent ? "agent" : null);
  });
  room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
    const event = decodeAgentEvent(payload, topic, participant?.identity);
    if (!event) return;
    if (event.type === "ready") {
      if (ready || event.sessionId !== ticket?.roomName) return;
      ready = true;
      waitForAgent();
    }
    if (ready) events.event(event);
  });

  try {
    events.status("Allow microphone access");
    deadline("Microphone request timed out. Check browser permissions and try again.", 60_000);
    mic = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    if (signal.aborted) return mic.stop();
    events.status("Joining LiveKit");
    deadline("LiveKit did not connect. Check the server or use WebSocket.", 30_000);
    ticket = await requestTicket();
    if (signal.aborted) return;
    await room.connect(ticket.url, ticket.token);
    if (signal.aborted) return;
    if (room.name !== ticket.roomName || room.localParticipant.identity !== ticket.identity) {
      return events.failed("LiveKit returned a different room. Please start again.");
    }
    const localMic = mic;
    await room.localParticipant.publishTrack(localMic, { source: Track.Source.Microphone, stopMicTrackOnMute: true });
    if (signal.aborted) return;
    events.controls({
      async setMuted(muted) {
        try {
          if (muted) await localMic.mute();
          else await localMic.unmute();
        } finally {
          if (signal.aborted) localMic.stop();
        }
      },
      async resume() {
        await room.startAudio();
        await audio.play();
        if (!signal.aborted) events.blocked(false);
      },
    });
    if (!ready) events.status("Waiting for receptionist");
    waitForAgent();
  } catch (error) {
    if (signal.aborted) return;
    if (!mic) events.failed("Microphone unavailable. Allow microphone access or use WebSocket to type.");
    else if (!ticket && error instanceof Error) events.failed(error.message);
    else events.failed("Could not join LiveKit. Check the microphone and server, or try WebSocket.");
  }
}
