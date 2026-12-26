import json
import os
import sys
import math


def transcribe(model, samples):
    """Reject the entire turn on uncertain speech. A lost 'no' can change intent."""
    import numpy as np

    # 20 ms blocks allow short replies without averaging in trailing silence.
    n = len(samples) // 320
    if n < 7:
        return {"text": "", "rejected": "too_short"}
    frames = samples[:n * 320].reshape(n, 320)
    if np.count_nonzero(np.std(frames, axis=1) >= 0.003) < 5:
        return {"text": "", "rejected": "quiet"}

    segments, info = model.transcribe(
        samples, beam_size=1, temperature=0.0,
        condition_on_previous_text=False, vad_filter=True,
        vad_parameters={"threshold": 0.55, "min_speech_duration_ms": 120,
                        "min_silence_duration_ms": 400, "speech_pad_ms": 180},
    )
    parts = []
    for seg in segments:
        if not seg.text.strip():
            continue
        # Single-word date replies have few tokens. Allow slightly more
        # variation only for these when the no-speech probability is very low.
        day = seg.text.strip().lower().rstrip(".!?") in {"today", "tomorrow"}
        minimum = -0.95 if day and seg.no_speech_prob < 0.05 else -0.85
        if (not all(math.isfinite(x) for x in (seg.avg_logprob, seg.no_speech_prob, seg.compression_ratio))
                or seg.avg_logprob < minimum or seg.no_speech_prob > 0.6
                or seg.compression_ratio > 2.3):
            return {"text": "", "rejected": "uncertain"}
        parts.append(seg.text.strip())
    if not parts:
        return {"text": "", "rejected": "silence"}
    return {"text": " ".join(parts), "language": getattr(info, "language", None)}

# Persistent Faster-Whisper STT worker.
# Protocol (JSON lines over stdin/stdout):
#   -> {"path": "C:/.../in.wav"}
#   <- {"ok": true, "text": "...", "language": "en"}
#      or {"ok": false, "error": "..."}

def main():
    try:
        from faster_whisper import WhisperModel
        from faster_whisper.audio import decode_audio
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": f"faster-whisper not installed: {e}"}) + "\n")
        sys.stdout.flush()
        sys.exit(3)

    model_name = os.environ.get("WHISPER_MODEL", "small.en")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")

    try:
        model = WhisperModel(model_name, device=device, compute_type=compute_type)
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": f"Failed to load Whisper model '{model_name}': {e}"}) + "\n")
        sys.stdout.flush()
        sys.exit(4)

    # Signal ready
    sys.stdout.write(json.dumps({"ok": True, "ready": True, "model": model_name}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            wav_path = req.get("path")
            if not wav_path:
                raise ValueError("missing path")
            result = transcribe(model, decode_audio(wav_path, sampling_rate=16000))
            sys.stdout.write(json.dumps({"ok": True, **result}) + "\n")
            sys.stdout.flush()
        except Exception as e:
            sys.stdout.write(json.dumps({"ok": False, "error": str(e)}) + "\n")
            sys.stdout.flush()

if __name__ == "__main__":
    main()
