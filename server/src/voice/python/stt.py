import json
import sys

# Faster-Whisper local STT. Prints one JSON line: {"text": "...", "language": "..."}
# First run will download the model.

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "missing wav path"}))
        sys.exit(2)
    wav_path = sys.argv[1]

    try:
        from faster_whisper import WhisperModel
    except Exception as e:
        print(json.dumps({"error": f"faster-whisper not installed: {e}"}))
        sys.exit(3)

    # small.en is a good local default; change via WHISPER_MODEL env if needed.
    import os
    model_name = os.environ.get("WHISPER_MODEL", "small.en")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")

    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    segments, info = model.transcribe(wav_path, beam_size=1, vad_filter=True)
    text_parts = []
    for seg in segments:
        if seg.text:
            text_parts.append(seg.text.strip())
    text = " ".join(text_parts).strip()
    print(json.dumps({"text": text, "language": getattr(info, "language", None)}))

if __name__ == "__main__":
    main()
