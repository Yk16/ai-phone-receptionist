import argparse
import json
import os
import sys

# Persistent Kokoro TTS worker.
# Protocol (JSON lines over stdin/stdout):
#   -> {"text": "Hello", "out": "C:/.../out.wav"}
#   <- {"ok": true, "path": "C:/.../out.wav"}
#      or {"ok": false, "error": "..."}

def write_silence(path: str, sample_rate: int = 24000, ms: int = 100):
    import wave, struct
    n = int(sample_rate * (ms / 1000.0))
    with wave.open(path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack("<h", 0) * n)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", default=os.environ.get("KOKORO_VOICE", "af_heart"))
    parser.add_argument("--lang", default=os.environ.get("KOKORO_LANG", "a"))
    args = parser.parse_args()

    try:
        from kokoro import KPipeline
        import soundfile as sf
        import numpy as np
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": f"kokoro/soundfile not installed: {e}"}) + "\n")
        sys.stdout.flush()
        sys.exit(3)

    try:
        pipeline = KPipeline(lang_code=args.lang)
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": f"Failed to init Kokoro pipeline: {e}"}) + "\n")
        sys.stdout.flush()
        sys.exit(4)

    sys.stdout.write(json.dumps({"ok": True, "ready": True, "voice": args.voice, "lang": args.lang}) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        out = None
        try:
            req = json.loads(line)
            text = (req.get("text") or "").strip()
            out = req.get("out")
            if not out:
                raise ValueError("missing out")
            if not text:
                write_silence(out)
                sys.stdout.write(json.dumps({"ok": True, "path": out}) + "\n")
                sys.stdout.flush()
                continue

            audio_chunks = []
            sample_rate = 24000
            for _i, (_gs, _ps, audio) in enumerate(pipeline(text, voice=args.voice)):
                if audio is not None:
                    audio_chunks.append(audio)
            if not audio_chunks:
                raise RuntimeError("No audio generated")
            audio_all = np.concatenate(audio_chunks)
            sf.write(out, audio_all, sample_rate)
            sys.stdout.write(json.dumps({"ok": True, "path": out}) + "\n")
            sys.stdout.flush()
        except Exception as e:
            try:
                if out:
                    write_silence(out)
            except Exception:
                pass
            sys.stdout.write(json.dumps({"ok": False, "error": str(e)}) + "\n")
            sys.stdout.flush()

if __name__ == "__main__":
    main()
