"""Settings from environment variables only. No defaults for secrets."""
import os


def ai_key() -> str | None:
    """Shared secret the caller sends in X-AI-Key. None when not set."""
    return os.environ.get("GHAZY_AI_KEY") or None


def llm_model() -> str:
    return os.environ.get("GHAZY_LLM_MODEL") or "Qwen/Qwen3-32B"

