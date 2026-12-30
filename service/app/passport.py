"""Passport photos are read on this computer (RapidOCR, see mrz_reader.py). Nothing is sent out and nothing is saved."""
from importlib.util import find_spec


class NotReady(Exception):
    pass


class BadImage(Exception):
    pass


class LocalPassportReader:
    @property
    def ready(self) -> bool:
        return find_spec("rapidocr_onnxruntime") is not None

    def process(self, data: bytes, filename: str) -> dict:
        if not self.ready:
            raise NotReady()
        from .mrz_reader import read_passport  # lazy: loads OpenCV
        try:
            return read_passport(data)
        except ValueError as e:
            raise BadImage() from e


passport = LocalPassportReader()
