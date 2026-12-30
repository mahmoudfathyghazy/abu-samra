import hmac

from fastapi import Depends, FastAPI, File, Header, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel, Field

from . import agent as agent_mod
from . import config
from . import passport as passport_mod
from . import stt as stt_mod

app = FastAPI(title="Abu Samra AI service")
agent_mod.init_agent()

ROLES = {"Manager", "Reception", "Accounts"}
AUDIO_EXT = {".wav", ".mp3", ".m4a", ".ogg"}
IMAGE_EXT = {".jpg", ".jpeg", ".png"}
MAX_AUDIO = 10 * 1024 * 1024
MAX_IMAGE = 8 * 1024 * 1024
MAX_CHAT = 64 * 1024
MULTIPART_OVERHEAD = 64 * 1024
# route -> max Content-Length allowed (file routes include multipart overhead)
BODY_LIMITS = {
    "/ai/stt": MAX_AUDIO + MULTIPART_OVERHEAD,
    "/ai/passport": MAX_IMAGE + MULTIPART_OVERHEAD,
    "/ai/chat": MAX_CHAT,
}
AUDIO_TYPES = {
    "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a",
    "audio/ogg", "application/ogg",
}
IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png"}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def err(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": code, "message": message})


@app.exception_handler(ApiError)
async def _api_error(_: Request, e: ApiError):
    return err(e.status, e.code, e.message)


@app.exception_handler(RequestValidationError)
async def _validation(_: Request, e: RequestValidationError):
    return err(422, "invalid_request", "البيانات المبعوتة مش صحيحة.")


@app.exception_handler(StarletteHTTPException)
async def _http_exc(_: Request, e: StarletteHTTPException):
    return err(e.status_code, "http_error", "الطلب غير موجود أو غير مسموح." if e.status_code in (404, 405) else "تعذر تنفيذ الطلب.")


@app.exception_handler(Exception)
async def _unhandled(_: Request, e: Exception):
    return err(500, "internal", "حصل خطأ داخلي. حاول مرة تانية.")


def key_ok(given: str | None) -> bool:
    expected = config.ai_key()
    if not expected or not given:
        return False
    return hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


@app.middleware("http")
async def guard(request: Request, call_next):
    """Key first, then body size, all before the body is parsed."""
    path = request.url.path
    if path.startswith("/ai/"):
        if not key_ok(request.headers.get("x-ai-key")):
            return err(401, "unauthorized", "غير مصرح بالدخول.")
        limit = BODY_LIMITS.get(path)
        if limit is not None and request.method == "POST":
            cl = request.headers.get("content-length")
            if cl is not None:
                try:
                    size = int(cl)
                except ValueError:
                    return err(400, "invalid_request", "حجم الطلب غير صحيح.")
                if size > limit:
                    return err(413, "too_large", "الطلب أكبر من الحد المسموح.")
            # no Content-Length: read_file() stops at limit + 1 bytes
    return await call_next(request)


def get_role(x_user_role: str | None = Header(default=None)) -> str:
    return x_user_role if x_user_role in ROLES else "Reception"  # least-privileged default


class Msg(BaseModel):
    role: str
    content: str


class ChatIn(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    history: list[Msg] = []


def _magic_ok(ext: str, d: bytes) -> bool:
    if ext in (".jpg", ".jpeg"):
        return d[:3] == b"\xff\xd8\xff"
    if ext == ".png":
        return d[:4] == b"\x89PNG"
    if ext == ".wav":
        return d[:4] == b"RIFF" and d[8:12] == b"WAVE"
    if ext == ".ogg":
        return d[:4] == b"OggS"
    if ext == ".mp3":
        return d[:3] == b"ID3" or (len(d) > 1 and d[0] == 0xFF and d[1] & 0xE0 == 0xE0)
    if ext == ".m4a":
        return d[4:8] == b"ftyp"
    return False


async def read_file(f: UploadFile, exts: set[str], limit: int, type_msg: str, types: set[str]) -> tuple[bytes, str]:
    name = f.filename or ""
    ext = "." + name.rsplit(".", 1)[-1].lower() if "." in name else ""
    ctype = (f.content_type or "").split(";")[0].strip().lower()
    if ext not in exts or ctype not in types:
        raise ApiError(415, "unsupported_type", type_msg)
    data = await f.read(limit + 1)
    if len(data) > limit:
        raise ApiError(413, "too_large", f"الملف أكبر من {limit // (1024 * 1024)} ميجا.")
    if not data:
        raise ApiError(422, "empty_file", "الملف فاضي.")
    if not _magic_ok(ext, data):
        raise ApiError(415, "unsupported_type", type_msg)
    return data, name


@app.get("/health")
def health():
    """What works on this computer right now. No secrets, only true or false."""
    return {"status": "ok", "chat": bool(agent_mod.agent.ready), "passports": passport_mod.passport.ready, "voice": stt_mod.stt.ready}


@app.post("/ai/chat")
def chat(body: ChatIn, role: str = Depends(get_role)):
    return agent_mod.agent.answer(body.question, [m.model_dump() for m in body.history], role)


@app.post("/ai/stt")
async def stt_endpoint(file: UploadFile = File(...)):
    data, name = await read_file(file, AUDIO_EXT, MAX_AUDIO, "نوع الملف لازم يكون wav أو mp3 أو m4a أو ogg.", AUDIO_TYPES)
    try:
        return stt_mod.stt.transcribe(data, name)
    except stt_mod.NotReady:
        return err(503, "not_ready", "خدمة تحويل الصوت لنص لسه مش جاهزة.")


@app.post("/ai/passport")
async def passport_endpoint(file: UploadFile = File(...)):
    data, name = await read_file(file, IMAGE_EXT, MAX_IMAGE, "نوع الصورة لازم يكون jpg أو png.", IMAGE_TYPES)
    try:
        return await run_in_threadpool(passport_mod.passport.process, data, name)
    except passport_mod.BadImage:
        return err(415, "unsupported_type", "الملف ده مش صورة سليمة.")
    except passport_mod.NotReady:
        return err(503, "not_ready", "خدمة قراءة الباسبور لسه مش جاهزة.")
