# Teka Edu V2 audio-prep toolbox (Phase 07-B). Free open-source tools only.
# Piper itself is NOT installed here: the pinned piper-tts 1.5.0 environment is mounted read-only at /py
# (evidence:v2-january-2027/audio-ws/py) so that every clip uses the exact engine of the lesson audio.
# Added here: espeak-ng CLI (reference phonemizer / formant voice for evaluation), ffmpeg (independent
# loudness cross-check), onnx (in-memory alignment output for Piper; measurement only).
FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
RUN apt-get update \
 && apt-get install -y --no-install-recommends espeak-ng ffmpeg \
 && rm -rf /var/lib/apt/lists/* \
 && dpkg-query -W -f='${Package} ${Version}\n' espeak-ng ffmpeg > /etc/teka-audio-prep-apt.txt
RUN pip install --no-cache-dir --target /opt/extra onnx==1.19.1 \
 && pip freeze --path /opt/extra > /etc/teka-audio-prep-pip.txt
ENV PYTHONDONTWRITEBYTECODE=1
