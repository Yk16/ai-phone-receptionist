import json
import os
import sys

# Persistent Faster-Whisper STT worker.
# Protocol (JSON lines over stdin/stdout):
#   -> {"path": "C:/.../in.wav"}
#   <- {"ok": true, "text": "...", "language": "en"}
#      or {"ok": false, "error": "..."}

def main():
    try:
        from faster_whisper import WhisperModel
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
            segments, info = model.transcribe(wav_path, beam_size=1, vad_filter=True)
            text_parts = []
            for seg in segments:
                if seg.text:
                    text_parts.append(seg.text.strip())
            text = " ".join(text_parts).strip()
            sys.stdout.write(json.dumps({"ok": True, "text": text, "language": getattr(info, "language", None)}) + "\n")
            sys.stdout.flush()
        except Exception as e:
            sys.stdout.write(json.dumps({"ok": False, "error": str(e)}) + "\n")
            sys.stdout.flush()

if __name__ == "__main__":
    main()
