"""Local HTTP TTS sidecar for NovelVerse (127.0.0.1:8765 only, SEC-80)."""

from __future__ import annotations

import io
import json
import os
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import numpy as np

HOST = "127.0.0.1"
PORT = int(os.environ.get("TTS_SIDECAR_PORT", "8765"))
TARGET_SAMPLE_RATE = 24000
MAX_TEXT_CHARS = 500
VIENEU_MODE = os.environ.get("VIENEU_MODE", "v3turbo")
MODEL_VERSION = os.environ.get("VIENEU_MODEL_VERSION", f"vieneu-{VIENEU_MODE}-3.8.5")

_LOCK = threading.Lock()
_MODELS: dict[str, Any] = {}


def _cuda_available() -> bool:
    try:
        import torch  # type: ignore

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def _load_engine(mode: str) -> Any:
    if mode in _MODELS:
        return _MODELS[mode]
    with _LOCK:
        if mode in _MODELS:
            return _MODELS[mode]
        from vieneu import Vieneu  # type: ignore

        if mode == "gpu":
            if not _cuda_available():
                raise RuntimeError("CUDA is not available for gpu mode")
            if VIENEU_MODE == "standard":
                backbone = os.environ.get("VIENEU_GPU_REPO", "pnnbao-ump/VieNeu-TTS")
                engine = Vieneu(
                    mode="standard",
                    backbone_repo=backbone,
                    backbone_device="cuda",
                    codec_device="cuda",
                )
            else:
                engine = Vieneu(mode=VIENEU_MODE, device="cuda", backend="pytorch")
        elif mode == "cpu":
            if VIENEU_MODE == "standard":
                backbone = os.environ.get("VIENEU_CPU_REPO", "pnnbao-ump/VieNeu-TTS-0.5B-q4-gguf")
                engine = Vieneu(
                    mode="standard",
                    backbone_repo=backbone,
                    backbone_device="cpu",
                    codec_device="cpu",
                )
            else:
                engine = Vieneu(mode=VIENEU_MODE, device="cpu", backend="onnx")
        else:
            raise ValueError(f"Unsupported mode: {mode}")

        _MODELS[mode] = engine
        return engine


def _pcm_to_wav(samples: np.ndarray, src_sample_rate: int) -> bytes:
    arr = np.asarray(samples, dtype=np.float32).reshape(-1)
    if src_sample_rate != TARGET_SAMPLE_RATE and arr.size > 0:
        import soxr  # type: ignore

        arr = soxr.resample(arr, src_sample_rate, TARGET_SAMPLE_RATE)
    clipped = np.clip(arr, -1.0, 1.0)
    int16 = (clipped * 32767.0).astype(np.int16)

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(TARGET_SAMPLE_RATE)
        wf.writeframes(int16.tobytes())
    return buf.getvalue()


class SidecarHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A003
        return  # Do not log user text (DEPLOYMENT_PLAN §6)

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path != "/health":
            self._send_json(404, {"error": "not_found"})
            return
        cuda = _cuda_available()
        loaded = list(_MODELS.keys())
        available = loaded if loaded else (["gpu", "cpu"] if cuda else ["cpu"])
        self._send_json(
            200,
            {
                "ok": True,
                "cuda": cuda,
                "models": available,
                "modelVersion": MODEL_VERSION,
            },
        )

    def do_POST(self) -> None:
        if self.path != "/synthesize":
            self._send_json(404, {"error": "not_found"})
            return

        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 65536:
            self._send_json(400, {"error": "invalid_content_length"})
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "invalid_json"})
            return

        text = payload.get("text")
        raw_voice = payload.get("voiceId")
        voice_id = None if not isinstance(raw_voice, str) or raw_voice in ("", "default") else raw_voice
        mode = payload.get("mode", "gpu")

        if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
            self._send_json(400, {"error": "text must be 1..500 characters"})
            return
        if mode not in ("gpu", "cpu"):
            self._send_json(400, {"error": "mode must be gpu or cpu"})
            return

        try:
            engine = _load_engine(mode)
            with _LOCK:
                audio = engine.infer(text=text.strip(), voice=voice_id)
                src_sr = int(getattr(engine, "sample_rate", TARGET_SAMPLE_RATE))
            wav_bytes = _pcm_to_wav(audio, src_sr)
        except RuntimeError as exc:
            self._send_json(503, {"error": str(exc)})
            return
        except Exception as exc:
            self._send_json(503, {"error": f"synthesis_failed: {exc.__class__.__name__}"})
            return

        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(wav_bytes)))
        self.end_headers()
        self.wfile.write(wav_bytes)


def main() -> None:
    if _cuda_available():
        try:
            _load_engine("gpu")
        except Exception:
            pass
    server = ThreadingHTTPServer((HOST, PORT), SidecarHandler)
    print(f"VieNeu TTS sidecar listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
