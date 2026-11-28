# VieNeu-TTS Model Versions & Provenance (SEC-82)

- **Source:** Official PyPI package `vieneu` (`https://github.com/pnnbao97/VieNeu-TTS`)
- **Installed Python package:** `vieneu==3.8.5` (Python 3.11.15 `.venv` via `uv`)
- **System prerequisite:** `eSpeak-NG` (`1.52.0`)
- **Default engine mode (`v3turbo`):**
  - CPU: ONNX Runtime (`onnxruntime==1.32.0`, `pnnbao-ump/VieNeu-TTS-v3-Turbo/onnx_update`, 48 kHz resampled to 24 kHz mono WAV via `soxr`)
  - GPU: PyTorch CUDA (`pnnbao-ump/VieNeu-TTS-v3-Turbo/update`; installed `torch==2.6.0+cu118`, `torchaudio==2.6.0+cu118`, `transformers==4.52.4`, `safetensors==0.8.0` for NVIDIA driver 537.53)
- **Legacy `standard` mode (`VIENEU_MODE=standard`):**
  - GPU: `pnnbao-ump/VieNeu-TTS` (0.5B, Apache 2.0)
  - CPU GGUF: `pnnbao-ump/VieNeu-TTS-0.5B-q4-gguf`

## Local Verification Log (S2)

- **GPU (`NVIDIA GeForce RTX 4070 Laptop GPU`, CUDA 11.8 wheel on driver 537.53):** `bench-tts --mode gpu` -> `audioDurationSec: 3.888`, `elapsedSec: 5.54`, `realtimeFactor: 0.7`, `gpuTemp: 49C` (verified 2026-11-28).
- **CPU (`ONNX Runtime`):** `bench-tts --mode cpu` (warm cache) -> `audioDurationSec: 3.648`, `elapsedSec: 11.82`, `realtimeFactor: 0.31`, `gpuTemp: 49C` (verified 2026-11-28).
