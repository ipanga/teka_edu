"""wav2vec2-family CTC phoneme recognition + CTC forced alignment (host venv: torch, transformers).

Model: imenba6/wavlm-large-fr-phoneme-recognition @dc60fc6 (MIT), loaded from the local models directory only
(local_files_only: no network at run time). Input 16 kHz mono float. One CTC frame = 20 ms.
recognise(): greedy CTC -> phones with start/end times and posterior confidence (confidence is reported, never used
as evidence of correctness). align(): torchaudio forced_align of the EXPECTED phones on the same emissions, used only
to localise words/pauses and to measure durations (owner §2 C), never to judge pronunciation.
"""
import os

import numpy as np

MODELS = os.environ.get("TEKA_QA_MODELS", "/Users/Apple/Documents/AppDev/Flutter/teka_audio_qa_models")
MODEL_DIR = os.path.join(MODELS, "wavlm-fr-phoneme")
MODEL_ID = "imenba6/wavlm-large-fr-phoneme-recognition@dc60fc6e146a5883d2884a5dca3330f1a7128abd"
FRAME_S = 0.02
BUCKET = 16000  # samples (1 s)
RECOGNISER_VERSION = MODEL_ID + "+norm-then-pad-1s"


class PhoneRecognizer:
    def __init__(self, device=None):
        import torch
        from transformers import AutoModelForCTC, Wav2Vec2Processor
        self.torch = torch
        self.device = device or ("mps" if torch.backends.mps.is_available() else "cpu")
        self.proc = Wav2Vec2Processor.from_pretrained(MODEL_DIR, local_files_only=True)
        self.model = AutoModelForCTC.from_pretrained(MODEL_DIR, local_files_only=True).to(self.device).eval()
        vocab = self.proc.tokenizer.get_vocab()
        self.id2tok = {i: t for t, i in vocab.items()}
        self.blank = self.proc.tokenizer.pad_token_id
        self.tok2id = vocab

    def emissions(self, wav16):
        """Normalise on the file itself, then zero-pad to a 1 s bucket (MPS compiles one graph per input shape;
        bucketing bounds that to ~30 graphs) and crop the emissions back to the file's own frame count."""
        torch = self.torch
        x = self.proc(wav16, sampling_rate=16000, return_tensors="pt").input_values
        n = x.shape[1]
        b = int(-(-n // BUCKET) * BUCKET)
        if b > n:
            x = torch.nn.functional.pad(x, (0, b - n))
        with torch.inference_mode():
            logits = self.model(x.to(self.device)).logits[0].float()
        keep = min(logits.shape[0], int(n / 320) + 1)
        return torch.log_softmax(logits[:keep], dim=-1).cpu()

    def recognise(self, lp):
        """Greedy CTC over log-probs -> [{phone, start, end, conf}]."""
        best = lp.argmax(-1).numpy()
        probs = lp.exp().numpy()
        out, prev = [], None
        for t, k in enumerate(best):
            if k != prev and k != self.blank:
                tok = self.id2tok.get(int(k), "?")
                if not tok.startswith("<") and not tok.startswith("["):
                    out.append({"phone": tok, "start": round(t * FRAME_S, 3), "end": round((t + 1) * FRAME_S, 3),
                                "conf": round(float(probs[t, k]), 3)})
            elif k == prev and k != self.blank and out:
                out[-1]["end"] = round((t + 1) * FRAME_S, 3)
            prev = k
        return out

    def align(self, lp, phones):
        """Forced alignment of the expected phone list -> [{phone, start, end}] (None if impossible)."""
        import torchaudio.functional as F
        torch = self.torch
        ids = [self.tok2id[p] for p in phones if p in self.tok2id]
        if not ids or len(ids) > lp.shape[0]:
            return None
        try:
            ali, scores = F.forced_align(lp.unsqueeze(0), torch.tensor([ids], dtype=torch.int32), blank=self.blank)
        except Exception:
            return None
        ali = ali[0].numpy()
        spans = F.merge_tokens(torch.tensor(ali), scores[0].exp(), blank=self.blank)  # default blank=0 is « a »
        known = [p for p in phones if p in self.tok2id]
        return [{"phone": known[n], "start": round(s.start * FRAME_S, 3), "end": round(s.end * FRAME_S, 3),
                 "score": round(float(s.score), 3)} for n, s in enumerate(spans)]


class Aligner:
    """CTC forced alignment from STORED emissions (vocab only, no model load): used at decision time, so a new
    expectation (lingref variants, rule change) never needs the neural model again."""

    def __init__(self):
        import json as _j
        import torch
        self.torch = torch
        self.tok2id = _j.load(open(os.path.join(MODEL_DIR, "vocab.json"), encoding="utf-8"))
        self.blank = self.tok2id.get("[PAD]", 0)

    align = PhoneRecognizer.align


def load_16k(path):
    """Decode any delivered format to 16 kHz mono float32 with ffmpeg (host)."""
    import subprocess
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le",
                          "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()
