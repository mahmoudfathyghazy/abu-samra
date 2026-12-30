"""Passport reader: the ICAO sample lines and the SPECIMEN photos in samples/ (all synthetic)."""
import os
import sys
from importlib.util import find_spec
from pathlib import Path

import pytest

os.environ["GHAZY_AI_KEY"] = "test-key"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
if find_spec("rapidocr_onnxruntime") is None:
    pytest.skip("the passport reader is not installed", allow_module_level=True)

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.mrz_reader import _is_mrz, parse_td3  # noqa: E402

SAMPLES = Path(__file__).resolve().parents[2] / "samples"
H = {"X-AI-Key": "test-key"}


def send(data, name="a.jpg"):
    return TestClient(app).post("/ai/passport", headers=H, files={"file": (name, data, "image/jpeg")})


def test_icao_sample_check_digits():
    p = parse_td3("P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<10")
    assert all(p["checks"].values())
    assert (p["passport_no"], p["surname"], p["given_names"]) == ("L898902C3", "ERIKSSON", "ANNA MARIA")


def test_two_long_lines_of_a_letter_are_not_a_passport():
    assert not _is_mrz("PAYMENTWILLBEMADEAFTERTHEROOMSARECONFIRMEDBYUS", "THEHOTELWILLSENDTHEINVOICETOTHEOFFICE12345678")


def test_good_sample():
    r = send((SAMPLES / "01_SPECIMEN_good.jpg").read_bytes()).json()
    assert r["is_passport"] and r["mrz_valid"] and r["specimen"]
    assert r["fields"]["passport_no"] == "SPC000001" and r["fields"]["surname"] == "ELSAYED"


def test_wrong_digit_and_letter():
    assert send((SAMPLES / "09_SPECIMEN_wrong_digit.jpg").read_bytes()).json()["mrz_valid"] is False
    assert send((SAMPLES / "10_not_a_passport_letter.jpg").read_bytes()).json()["is_passport"] is False


def test_broken_picture_415():
    r = send(b"\xff\xd8\xff\xe0" + b"0" * 16)
    assert r.status_code == 415 and r.json()["error"] == "unsupported_type"
