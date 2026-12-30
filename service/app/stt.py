"""Voice to text. Not built in this local service yet: it answers 503 not_ready. The notebook has it (Whisper, needs a GPU)."""


class NotReady(Exception):
    pass


class NotReadySTT:
    ready = False

    def transcribe(self, data: bytes, filename: str) -> dict:
        """Return {"text", "language", "seconds"}."""
        raise NotReady()


stt = NotReadySTT()
