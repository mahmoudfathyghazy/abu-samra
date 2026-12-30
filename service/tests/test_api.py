import os

os.environ["GHAZY_AI_KEY"] = "test-key"

from fastapi.testclient import TestClient  # noqa: E402

from app import agent as agent_module  # noqa: E402
from app.agent import NOT_WIRED_MESSAGE  # noqa: E402
from app.main import app  # noqa: E402

c = TestClient(app)
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 16
WAV = b"RIFF\x00\x00\x00\x00WAVEfmt "
H = {"X-AI-Key": "test-key", "X-User-Role": "Manager"}


def test_health():
    r = c.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.json()["voice"] is False


def test_missing_and_wrong_key():
    assert c.post("/ai/chat", json={"question": "hi"}).status_code == 401
    assert c.post("/ai/chat", json={"question": "hi"}, headers={"X-AI-Key": "bad"}).status_code == 401


def test_key_not_configured_refuses(monkeypatch):
    monkeypatch.delenv("GHAZY_AI_KEY")
    assert c.post("/ai/chat", json={"question": "hi"}, headers=H).status_code == 401


def test_too_long_question():
    r = c.post("/ai/chat", json={"question": "x" * 1001}, headers=H)
    assert r.status_code == 422 and r.json()["error"] == "invalid_request"


def test_chat_not_wired(monkeypatch):
    # a laptop with HF_TOKEN and the index wires the real agent: this test sets its own state
    monkeypatch.setattr(agent_module, "agent", agent_module.NotWiredAgent())
    r = c.post("/ai/chat", json={"question": "hi"}, headers=H)
    assert r.status_code == 200
    j = r.json()
    assert j["answer"] == NOT_WIRED_MESSAGE and j["confidence"] == "none"


def test_wrong_file_type():
    r = c.post("/ai/passport", headers=H, files={"file": ("a.txt", b"abc", "text/plain")})
    assert r.status_code == 415
    r = c.post("/ai/stt", headers=H, files={"file": ("a.png", b"abc", "image/png")})
    assert r.status_code == 415


def test_voice_not_ready_503():
    r = c.post("/ai/stt", headers=H, files={"file": ("a.wav", WAV, "audio/wav")})
    assert r.status_code == 503


def test_non_ascii_key_401():
    r = c.post("/ai/chat", json={"question": "hi"}, headers={"X-AI-Key": "مفتاح".encode("utf-8")})
    assert r.status_code == 401


def test_missing_key_file_route_no_body_401():
    assert c.post("/ai/passport").status_code == 401
    assert c.post("/ai/stt").status_code == 401


def test_content_length_over_limit_413():
    r = c.post("/ai/passport", headers={**H, "Content-Length": str(9 * 1024 * 1024)}, content=b"x")
    assert r.status_code == 413 and r.json()["error"] == "too_large"
    r = c.post("/ai/chat", headers={**H, "Content-Length": str(100 * 1024)}, content=b"x")
    assert r.status_code == 413


def test_empty_file_422():
    r = c.post("/ai/passport", headers=H, files={"file": ("a.jpg", b"", "image/jpeg")})
    assert r.status_code == 422 and r.json()["error"] == "empty_file"


def test_png_extension_with_jpeg_bytes_415():
    r = c.post("/ai/passport", headers=H, files={"file": ("a.png", JPEG, "image/png")})
    assert r.status_code == 415


def test_404_shape():
    r = c.get("/nope")
    assert r.status_code == 404 and set(r.json()) == {"error", "message"}


def test_no_content_length_not_411():
    def gen():
        yield b'{"question": "hi"}'
    r = c.post("/ai/chat", headers={**H, "Content-Type": "application/json"}, content=gen())
    assert r.status_code != 411
