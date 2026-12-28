from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path

from backend.config import config


class VoiceService:
    def __init__(self) -> None:
        self._whisper_model = None

    def _get_whisper(self):
        if self._whisper_model is None:
            from faster_whisper import WhisperModel

            self._whisper_model = WhisperModel(
                config.whisper_model,
                device="cpu",
                compute_type="int8",
            )
        return self._whisper_model

    def transcribe_file(self, audio_path: Path) -> str:
        model = self._get_whisper()
        segments, _info = model.transcribe(str(audio_path), beam_size=5)
        return " ".join(segment.text.strip() for segment in segments).strip()

    async def synthesize_speech(self, text: str, voice: str | None = None) -> bytes:
        import edge_tts

        selected_voice = voice or config.tts_voice
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
            tmp_path = Path(tmp.name)

        try:
            communicate = edge_tts.Communicate(text=text, voice=selected_voice)
            await communicate.save(str(tmp_path))
            return tmp_path.read_bytes()
        finally:
            if tmp_path.exists():
                tmp_path.unlink()

    def synthesize_sync(self, text: str, voice: str | None = None) -> bytes:
        return asyncio.run(self.synthesize_speech(text, voice))
