import argparse
import json
import os
import sys

# Kokoro local TTS. Writes a WAV file and prints its path.
# First run will download model assets.

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--text", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--voice", default=os.environ.get("KOKORO_VOICE", "af_heart"))
    parser.add_argument("--lang", default=os.environ.get("KOKORO_LANG", "a"))
    args = parser.parse_args()

    try:
        from kokoro import KPipeline
        import soundfile as sf
    except Exception as e:
        print(json.dumps({"error": f"kokoro/soundfile not installed: {e}"}))
        sys.exit(3)

    text = args.text.strip()
    if not text:
        # write a tiny silent wav
        import wave, struct
        with wave.open(args.out, "w") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(24000)
            wf.writeframes(struct.pack('<h', 0) * 2400)
        print(args.out)
        return

    pipeline = KPipeline(lang_code=args.lang)
    audio_chunks = []
    sample_rate = 24000
    for _i, (_gs, _ps, audio) in enumerate(pipeline(text, voice=args.voice)):
        if audio is not None:
            audio_chunks.append(audio)

    if not audio_chunks:
        raise SystemExit("No audio generated")

    import numpy as np
    audio_all = np.concatenate(audio_chunks)
    sf.write(args.out, audio_all, sample_rate)
    print(args.out)

if __name__ == "__main__":
    main()
