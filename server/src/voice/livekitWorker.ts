import { fileURLToPath } from "node:url";
import { AutoSubscribe, cli, defineAgent, ServerOptions, VADEventType, type VAD } from "@livekit/agents";
import * as silero from "@livekit/agents-plugin-silero";
import {
  AudioSource, AudioStream, LocalAudioTrack, ParticipantKind, RoomEvent, TrackPublishOptions, TrackSource,
  type Track, type TrackPublication,
} from "@livekit/rtc-node";
import { env } from "../config/env.js";
import { disconnectDatabase } from "../config/database.js";
import { logger } from "../utils/logger.js";
import { liveKitRoomExists } from "../services/livekit.service.js";
import { agentName, parseDispatch, parsePhoneDispatch, sipAgentName } from "./livekitDispatch.js";
import { LiveKitPlayback } from "./livekitAudio.js";
import { openPhoneSession, openVoiceSession, type VoiceEvent, type VoiceSession } from "./voiceSession.js";
import { stopSpeechWorkers, warmSynthesis, warmTranscription } from "./voiceRuntime.js";

const maxTurnMs = 60_000;

export default defineAgent<{ vad: VAD }>({
  prewarm: async proc => {
    // Start loading the local models while the worker waits for its first job.
    // Concurrent requests share ensureStarted's single readiness promise.
    void warmSynthesis().catch(() => logger.warn("Kokoro warm-up failed"));
    void warmTranscription().catch(() => logger.warn("Whisper warm-up failed"));
    proc.userData.vad = await silero.VAD.load({
      sampleRate: 16000, forceCPU: true, activationThreshold: 0.6,
      minSpeechDuration: 160, minSilenceDuration: 650, prefixPaddingDuration: 320,
      maxBufferedSpeech: maxTurnMs + 1000,
    });
  },
  entry: async ctx => {
    const owner = parseDispatch(ctx.job.room?.name, ctx.job.metadata)
      ?? parsePhoneDispatch(ctx.job.room?.name, ctx.job.metadata);
    if (!owner) return ctx.shutdown("Invalid voice dispatch");
    let identity = "identity" in owner ? owner.identity : undefined;
    let phoneConnected = false;
    const room = ctx.room;
    let call: VoiceSession | undefined;
    let stopped = false;
    let input: { track: Track; stop: () => void } | undefined;
    const source = new AudioSource(24000, 1, 100);
    const playback = new LiveKitPlayback(source);
    const track = LocalAudioTrack.createAudioTrack("receptionist", source);
    const timeout = setTimeout(() => finish("Caller did not join"), identity ? 300_000 : 30_000);

    function finish(reason: string) {
      if (stopped) return;
      stopped = true;
      // A telephone cannot consume an "ended" data event. Close its private
      // room to hang up the SIP leg when the receptionist ends the call.
      if (phoneConnected) void ctx.deleteRoom().finally(() => ctx.shutdown(reason));
      else ctx.shutdown(reason);
    }

    let lastDelivery: Promise<void> | undefined;
    const send = (event: VoiceEvent) => {
      if (stopped || !("identity" in owner)) return;
      lastDelivery = room.localParticipant?.publishData(Buffer.from(JSON.stringify(event)), {
        reliable: true, topic: "receptionist", destination_identities: [owner.identity],
      }).catch(() => logger.warn("LiveKit event delivery failed"));
    };

    ctx.addShutdownCallback(async () => {
      stopped = true;
      clearTimeout(timeout);
      try {
        input?.stop();
        playback.clear();
      } finally {
        await call?.end("LiveKit call ended");
        stopSpeechWorkers();
        await Promise.allSettled([track.close(true), disconnectDatabase()]);
      }
    });

    function listen(publication: TrackPublication) {
      const mic = publication.track;
      if (!call || stopped || !mic || publication.muted || input?.track === mic ||
          publication.source !== TrackSource.SOURCE_MICROPHONE) return;
      input?.stop();
      const stream = ctx.proc.userData.vad.stream();
      const audio = new AudioStream(mic, 16000, 1);
      stream.updateInputStream(audio);
      const current = {
        track: mic,
        stop() {
          input = undefined;
          stream.detachInputStream();
          void audio.cancel().catch(() => undefined);
          stream.endInput();
        },
      };
      input = current;
      void (async () => {
        for await (const event of stream) {
          if (stopped || input !== current) break;
          if (event.type === VADEventType.START_OF_SPEECH) call?.interrupt();
          if (event.type !== VADEventType.END_OF_SPEECH) continue;
          if (event.speechDuration > maxTurnMs || !event.frames.length) {
            send({ type: "error", message: "Please repeat your request in a shorter sentence." });
            continue;
          }
          const pcm = Buffer.concat(event.frames.map(({ data }) =>
            Buffer.from(data.buffer, data.byteOffset, data.byteLength)));
          call?.audio(pcm);
        }
      })().catch(() => {
        if (input === current) finish("Microphone processing failed");
      });
    }

    // The SDK closes the job on room disconnect. If a room is deleted before
    // its caller arrives, waitForParticipant rejects as part of normal cleanup.
    room.once(RoomEvent.Disconnected, () => { stopped = true; });
    room.on(RoomEvent.ParticipantDisconnected, participant => {
      if (participant.identity !== identity) return;
      phoneConnected = false;
      finish("Caller disconnected");
    });
    room.on(RoomEvent.TrackSubscribed, (_, pub, participant) => {
      if (participant.identity === identity) listen(pub);
    });
    room.on(RoomEvent.TrackUnsubscribed, mic => {
      if (input?.track === mic) input.stop();
    });
    room.on(RoomEvent.TrackMuted, pub => {
      if (input && input.track === pub.track) input.stop();
    });
    room.on(RoomEvent.TrackUnmuted, (pub, participant) => {
      if (participant.identity === identity) listen(pub);
    });

    try {
      await ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY);
      const caller = await ctx.waitForParticipant(identity);
      if ("trunkId" in owner) {
        if (caller.kind !== ParticipantKind.SIP || caller.attributes["sip.trunkID"] !== owner.trunkId) {
          return finish("Unexpected SIP caller");
        }
        identity = caller.identity;
        phoneConnected = true;
      }
      clearTimeout(timeout);
      const local = room.localParticipant;
      if (!local || stopped) return finish("Room disconnected");
      await local.publishTrack(track, new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }));
      if (stopped) return;
      const output = {
        send,
        play: (wav: Buffer) => playback.play(wav),
        clear: () => playback.clear(),
        close: () => {
          if (lastDelivery) void lastDelivery.finally(() => finish("Conversation ended"));
          else finish("Conversation ended");
        },
      };
      call = "trunkId" in owner ? await openPhoneSession(owner, output) : await openVoiceSession(owner, output);
      if (stopped) return await call.end("Disconnected during startup");
      for (const publication of caller.trackPublications.values()) listen(publication);
    } catch (error) {
      if (stopped) return;
      // A room can also disappear before the initial connection completes.
      // Only treat it as a normal close if the room service confirms deletion.
      const exists = await liveKitRoomExists(owner.roomName).catch(() => undefined);
      if (exists === false) return finish("Room removed");
      logger.error({ reason: error instanceof Error ? error.name : "unknown" }, "Could not start LiveKit voice session");
      finish("Voice session failed");
    }
  },
});

export function runWorker(phone: boolean) {
  if (!env.livekitUrl) throw new Error("Configure LiveKit with npm run livekit:up first.");
  const options = new ServerOptions({
    agent: fileURLToPath(import.meta.url), agentName: phone ? sipAgentName : agentName,
    wsURL: env.livekitUrl, apiKey: env.livekitApiKey, apiSecret: env.livekitApiSecret,
    host: "127.0.0.1", port: phone ? 8082 : 8081, numIdleProcesses: 1, initializeProcessTimeout: 30_000,
    // Allow Docker Desktop time to resume after sleep. The SDK caps backoff at 10s.
    maxRetry: 60,
    requestFunc: async request => {
      const parse = phone ? parsePhoneDispatch : parseDispatch;
      if (!parse(request.room?.name, request.job.metadata)) return request.reject();
      await request.accept("Receptionist", "receptionist");
    },
  });
  if (["127.0.0.1", "localhost"].includes(new URL(env.livekitUrl).hostname)) {
    // Both local agents share the host. The other agent's speech synthesis
    // should not make this worker's idle slot unavailable for the first call.
    const cpuLoad = options.loadFunc;
    options.loadFunc = worker => worker.activeJobs.length ? cpuLoad(worker) : Promise.resolve(0);
  }
  cli.runApp(options);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) runWorker(false);
