import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "voice" / "python"))
from stt_worker import transcribe


def segment(**values):
    return SimpleNamespace(**dict(dict(text="yes", avg_logprob=-0.35, no_speech_prob=0.02,
                                       compression_ratio=1.2), **values))


class SpeechTest(unittest.TestCase):
    samples = np.sin(np.arange(16000)) * 0.05

    def test_no_inference_on_short_quiet_or_constant_input(self):
        model = Mock()
        for audio in [self.samples[:800], self.samples * 0.001, np.ones(16000), np.zeros(16000)]:
            self.assertEqual(transcribe(model, audio)["text"], "")
        model.transcribe.assert_not_called()

    def test_discard_whole_turn_on_uncertain_segment(self):
        model = Mock()
        for bad in [segment(avg_logprob=-1.2), segment(no_speech_prob=0.8),
                    segment(compression_ratio=3), segment(avg_logprob=float("nan"))]:
            model.transcribe.return_value = ([segment(), bad], None)
            self.assertEqual(transcribe(model, self.samples), {"text": "", "rejected": "uncertain"})

    def test_short_answer_survives_padding(self):
        model = Mock()
        model.transcribe.return_value = ([segment()], None)
        audio = np.pad(self.samples[:4000], (4000, 16000))
        self.assertEqual(transcribe(model, audio)["text"], "yes")
        self.assertFalse(model.transcribe.call_args.kwargs["condition_on_previous_text"])
        model.transcribe.return_value = ([], None)
        self.assertEqual(transcribe(model, self.samples)["rejected"], "silence")

    def test_marginal_date_does_not_relax_confirmation_threshold(self):
        model = Mock()
        for text, expected in [("Tomorrow.", "Tomorrow."), ("Yes.", "")]:
            model.transcribe.return_value = ([segment(text=text, avg_logprob=-0.90)], None)
            self.assertEqual(transcribe(model, self.samples)["text"], expected)


if __name__ == "__main__":
    unittest.main()
