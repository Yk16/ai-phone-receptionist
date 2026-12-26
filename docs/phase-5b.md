# Phase 5B — Hands-free browser calls

Implemented on `phase-5-voice`. See the [README](../README.md) for setup.
The existing authenticated browser WebSocket supports typed, manual and
hands-free turns. LiveKit and telephony remain in Phase 6.

## How a turn works

1. [Hands-free capture](../src/components/voice/hands-free.ts) loads Silero v5
   and ONNX Runtime from locally generated assets. It retains up to 18 frames
   of recent sound and waits about 800 ms for a pause. Normal speech needs
   six strong 32 ms frames. Four loud, high-confidence frames can qualify
   a short reply such as “no”.
   A turn ends at 60 seconds. The mic then switches off until re-enabled.
2. [VoiceCallProvider](../src/components/voice/voice-call-provider.tsx) sends
   `audio_start`, `audio_chunk`, then `audio_end` or `audio_cancel`.
   Each event carries a positive increasing turn ID in `turn` and a zero-based
   `seq`. Each chunk carries 512 mono samples at 16 kHz as base64 little-endian
   signed PCM16. The end sequence equals the number of chunks.
3. [AudioTurns](../server/src/voice/turns.ts) accepts at most 1,875 frames
   in order. [The server](../server/src/voice/wsVoice.ts) serializes up to
   three outstanding requests per connection. Faster-Whisper receives one
   WAV after the turn ends. Partial speech never triggers a booking.
4. Kokoro produces ordered audio segments. Speaking during playback clears
   the browser queue. The server acknowledges `interrupt` and suppresses
   stale audio while allowing an in-flight appointment write to finish.
   Check the transcript if you interrupt a confirmation.
5. Browser status follows detection and playback. If voice fails, read
   the transcript or type. Reopening a call starts a new session. Inputs
   are never automatically replayed.

## Phase 5B.1 accuracy and timing

The browser checks speech probability and signal level before sending audio.
It resets Silero between utterances while the microphone stays open. This
helps preserve short replies after several longer turns.
During playback and for 120 ms afterward, interruption requires a stronger
signal. The [Whisper worker](../server/src/voice/python/stt_worker.py) checks
audio energy and segment confidence. An uncertain segment rejects the whole
turn, since dropping a word can reverse the meaning of a request.

The [speech filter](../server/src/voice/speechFilter.ts) checks for recent
assistant audio, rapid duplicates, repeated filler phrases and video sign-offs.
Rejected speech never enters the caller transcript, chat history or action
handlers. Typed input bypasses the speech filter. These checks can miss
background speakers and can reject legitimate speech. Repeat or type the
request if the app asks for clarification.

At call start, Whisper and Ollama begin loading while Kokoro prepares the
greeting. A simple request to book an appointment goes directly to the
date prompt. The follow-up date triggers a real availability lookup.

In the API terminal, look for **Voice timing** by call ID and turn.
`queue`, `whisper`, `ollama` and `kokoro` measure individual stages in ms.
`replyText` and `firstAudioSent` measure elapsed time from receipt of the
complete turn, excluding the browser pause, network delivery and playback.
The `reason` field explains a rejected turn without logging the audio or
transcript. Use the optional browser clip review described in the README
to compare the last submitted audio with the transcript.

## Phase 5B.2 availability follow-ups

The call tracks the active date and service. During a lookup the browser
shows **Checking availability**. Each day checked uses the appointment
service for the authenticated business. The server records the result in
the transcript and reports the elapsed time under `availability` in its logs.

- When the requested day is closed or full, the receptionist checks up to
  seven additional calendar days, stopping at the business booking limit.
  The first day with openings becomes the active date. No replacement
  appointment is booked automatically.
- “What about Monday?” changes the date. “Available or not?” checks again
  against current appointments. “Check another day” advances from the
  date just offered. A missing date prompts a question.
- A model lookup action or a recognized promise to check availability
  goes through the same lookup path. The server formats verified openings
  directly. If the lookup fails, the caller gets a retry or handoff option.

In a typed Chrome replay using a temporary business, requesting Sunday,
27 December 2026 returned Monday's slots in the same reply. Rechecking
Monday, asking about 11 am and requesting another day produced six total
lookup records across the call and no appointment writes.

In the hands-free replay, synthetic microphone input asked for tomorrow
on 26 December and then asked “Available or not?” The database recorded
three lookups (Sunday, Monday, Monday again) and no appointment writes.
Chrome received the first audio segment about 6.9 seconds and 4.3 seconds
after the respective input clips ended. These single-run measurements
include silence detection, transcription, lookup and speech synthesis.

## Appointment rules

- A service name selects an active service from the current business. A
  shared term such as “consultation” prompts for clarification when several
  services match. Check availability again before writing the chosen slot.
- A booking needs a name and phone. Dates use the business timezone, which
  defaults to Asia/Kolkata. A nearby time cannot replace the requested time.
- To cancel or move a booking, the authenticated call must have exactly one
  tracked active booking with a linked customer. The server checks the
  business, customer, appointment, future start, status and record version.
  A prior call or ambiguous booking requires staff verification via handoff.
- The caller must confirm the read-back. A declined change, stale appointment
  or unavailable replacement leaves the booking intact. A successful change
  is recorded as a system action in the transcript.

## Verification on Windows

Run with the [local setup](../README.md) complete and Docker Desktop running.

```powershell
Set-Location C:\project\ai-phone-receptionist
docker compose up -d
npm --prefix server run typecheck
npm --prefix server test
npm --prefix server run test:integration
npm run test:voice
python -B server/tests/test_stt.py
npx tsc --noEmit
npm run lint
npm run build
```

| Check | Observed result |
| --- | --- |
| Frontend and backend TypeScript, ESLint, production build | Passed |
| [Browser helper tests](../tests/voice.test.mjs) | 3 passed, covering PCM, buffering, cancellation and playback recovery |
| Backend unit suite including [audio framing](../server/tests/voice-turns.test.ts) | 29 passed, including availability follow-ups and audio validation |
| [Python worker tests](../server/tests/test_stt.py) | 4 passed, covering weak audio, segment rejection and short replies |
| PostgreSQL integration suite including [WebSocket booking](../server/tests/integration/voice.integration.test.ts) | 5 passed, with speech and Ollama mocked for repeatable failures |
| Headless Chrome with synthesized microphone input and real local speech workers | Two hands-free questions and a manual recording returned availability. Permission denial, playback interruption, navigation and mic release passed. |

In the Phase 5B.1 Chrome replay, only the initial booking request and the
replies “tomorrow”, “yes” and “no” entered the caller transcript. The quiet
sample, video sign-off and repeated filler fragments were excluded. For
the booking request, Chrome received text in 1.77 seconds and first audio
in 2.79 seconds after submitting the turn. This test used synthetic speech
and the local workers. It excludes the initial greeting and pause detection.

In the original Phase 5B Chrome run, the same availability question took 13.0 seconds from
end of speech to first playback on the first turn and 5.5 seconds on the
next. Playback paused 315 ms after the second question began. These are
single-run observations. No comparable pre-change timing was captured.

## Physical microphone checks

Synthetic input does not exercise room echo, hardware gain or real speaker
accents. With a physical mic, try a quiet first word, a short pause, background
noise, and interruption during a long reply. Compare headphones and speakers.
Check that each question appears once, that the assistant cannot trigger
itself, and that ending the call releases the browser microphone indicator.
