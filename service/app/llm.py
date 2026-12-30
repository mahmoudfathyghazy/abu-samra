"""Chat client over the Hugging Face Inference API. Token only from env HF_TOKEN (never logged)."""
import json
import os
import re

from . import config

TIMEOUT_S = 40
_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_THINK_OPEN_RE = re.compile(r"<think>.*\Z", re.DOTALL | re.IGNORECASE)


class LLMError(Exception):
    """The model could not be reached or answered badly. The agent shows the Arabic 'not available' message."""


def strip_think(text: str | None) -> str:
    if not text:
        return ""
    text = _THINK_RE.sub("", text)
    text = _THINK_OPEN_RE.sub("", text)  # unclosed block (cut by max_tokens)
    return text.strip()


def _status(e: Exception) -> int | None:
    resp = getattr(e, "response", None)
    code = getattr(resp, "status_code", None)
    return code if isinstance(code, int) else None


def _retryable(e: Exception) -> bool:
    code = _status(e)
    if code is not None:
        return code >= 500
    return isinstance(e, (TimeoutError, ConnectionError)) or "timeout" in type(e).__name__.lower()


def _parse_args(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            v = json.loads(raw)
            return v if isinstance(v, dict) else {}
        except ValueError:
            return {}
    return {}


class LLM:
    def __init__(self):
        self.model = config.llm_model()
        self._token = os.environ.get("HF_TOKEN") or None
        self._client = None

    @property
    def ready(self) -> bool:
        return bool(self._token)

    def _get_client(self):
        if self._client is None:
            from huggingface_hub import InferenceClient  # lazy
            self._client = InferenceClient(model=self.model, token=self._token, timeout=TIMEOUT_S)
        return self._client

    def chat(self, messages: list[dict], tools: list[dict] | None = None, max_tokens: int = 800) -> dict:
        """Return {"content": str, "tool_calls": [{"id", "name", "args"}]}. Raises LLMError."""
        if not self.ready:
            raise LLMError("HF_TOKEN is not set")
        kwargs = {"messages": messages, "max_tokens": max_tokens, "temperature": 0.2}
        if tools:
            kwargs.update(tools=tools, tool_choice="auto")
        last = None
        for _ in range(2):  # one retry on 5xx / timeout
            try:
                out = self._get_client().chat_completion(**kwargs)
                break
            except Exception as e:  # noqa: BLE001
                last = e
                if not _retryable(e):
                    raise LLMError(f"LLM call failed ({type(e).__name__})") from None
        else:
            raise LLMError(f"LLM call failed ({type(last).__name__})") from None
        try:
            msg = out.choices[0].message
            calls = []
            for i, tc in enumerate(getattr(msg, "tool_calls", None) or []):
                fn = tc.function
                calls.append({"id": getattr(tc, "id", None) or f"call_{i}", "name": fn.name, "args": _parse_args(fn.arguments)})
            return {"content": strip_think(msg.content), "tool_calls": calls}
        except (AttributeError, IndexError, TypeError):
            raise LLMError("unexpected LLM response") from None


llm = LLM()
