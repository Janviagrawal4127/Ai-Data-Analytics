"""
Shared Groq LLM client helper with automatic model resolution and fallback.
Handles accounts where legacy model IDs (e.g. llama-3.3-70b-versatile or groq/compound)
are unavailable by probing client.models.list() and caching a working chat model.
"""

import os
import re
from typing import List, Dict, Optional

_CACHED_WORKING_MODEL: Optional[str] = None

_PREFERRED_MODELS = [
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
]

_EXCLUDED_SUBSTRINGS = ("whisper", "orpheus", "prompt-guard", "safeguard")


def get_groq_api_key() -> Optional[str]:
    key = os.getenv("Groq_API") or os.getenv("GROQ_API_KEY")
    if not key:
        return None
    return key.strip().strip('"').strip("'") or None


def _clean_response_text(text: Optional[str]) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
    return cleaned


def _candidate_models(client) -> List[str]:
    candidates: List[str] = []
    env_model = os.getenv("GROQ_MODEL")
    for m in [env_model, _CACHED_WORKING_MODEL, *_PREFERRED_MODELS]:
        if m and m not in candidates:
            candidates.append(m)

    try:
        listed = [m.id for m in client.models.list().data]
        for mid in listed:
            lower = mid.lower()
            if any(bad in lower for bad in _EXCLUDED_SUBSTRINGS):
                continue
            if mid not in candidates:
                candidates.append(mid)
    except Exception:
        pass
    return candidates


def create_groq_chat_completion(
    messages: List[Dict[str, str]],
    temperature: float = 0.7,
    max_tokens: int = 2048,
) -> Dict[str, str]:
    """
    Executes a Groq chat completion trying available models in priority order.
    Returns {"content": ..., "model": ...}.
    """
    global _CACHED_WORKING_MODEL

    api_key = get_groq_api_key()
    if not api_key:
        raise RuntimeError("Missing Groq API key (Groq_API or GROQ_API_KEY).")

    from groq import Groq

    client = Groq(api_key=api_key)
    candidates = _candidate_models(client)
    last_error: Optional[Exception] = None

    for model_id in candidates:
        try:
            resp = client.chat.completions.create(
                model=model_id,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
            )
            raw_content = resp.choices[0].message.content if resp.choices else ""
            content = _clean_response_text(raw_content)
            if content:
                _CACHED_WORKING_MODEL = model_id
                return {"content": content, "model": model_id}
        except Exception as exc:
            last_error = exc
            continue

    raise RuntimeError(str(last_error) if last_error else "No compatible Groq chat model returned a response.")
