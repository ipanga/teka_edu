"""Phase 07-B: can Piper output be made byte-reproducible by seeding the ONNX random ops (in memory only)?"""
import json
import onnx
import onnxruntime
import numpy as np
from piper import PiperVoice, SynthesisConfig
from piper.config import PiperConfig

m = onnx.load("/siwis/voice.onnx")
rand = [n for n in m.graph.node if n.op_type.startswith("Random")]
info = {"randomOps": [(n.op_type, n.name, [a.name for a in n.attribute]) for n in rand]}
for i, n in enumerate(rand):
    for a in list(n.attribute):
        if a.name == "seed":
            n.attribute.remove(a)
    n.attribute.append(onnx.helper.make_attribute("seed", float(1000 + i)))
blob = m.SerializeToString()
cfg = PiperConfig.from_dict(json.load(open("/siwis/voice.onnx.json")))


def session():
    return PiperVoice(config=cfg, session=onnxruntime.InferenceSession(blob, providers=["CPUExecutionProvider"]))


v1 = session()
ids = v1.phonemes_to_ids(list("tˈuʃ la- tˈas."))
sc = SynthesisConfig(length_scale=1.2, noise_scale=0.4, noise_w_scale=0.28)
a = v1.phoneme_ids_to_audio(ids, sc)
b = v1.phoneme_ids_to_audio(ids, sc)
c = session().phoneme_ids_to_audio(ids, sc)
info["sameSessionSecondRunIdentical"] = bool(a.shape == b.shape and np.array_equal(a, b))
info["freshSessionFirstRunIdentical"] = bool(a.shape == c.shape and np.array_equal(a, c))
print(json.dumps(info, indent=1))
