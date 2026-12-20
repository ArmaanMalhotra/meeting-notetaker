"""Thin wrapper around the Anthropic SDK for the prompt lab.

Credentials: `ant auth login` (browser sign-in), or set ANTHROPIC_API_KEY. Never hard-code keys.
"""
from __future__ import annotations

import sys

import anthropic

DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"


def stream_enhance(request: dict, *, model: str = DEFAULT_MODEL, effort: str = "medium",
                   fallback: bool = True, echo: bool = True, max_tokens: int = 64000):
    """Stream an Enhance request and return the final message.

    `fallback=True` turns on server-side refusal fallbacks (`fallbacks="default"`), so a
    safety-classifier decline is retried on a suitable model inside the same call.
    """
    client = anthropic.Anthropic()
    kwargs = dict(model=model, max_tokens=max_tokens, output_config={"effort": effort}, **request)
    if fallback and model != "claude-haiku-5-5":  # Haiku has no server-side fallback
        ctx = client.beta.messages.stream(betas=[FALLBACK_BETA], fallbacks="default", **kwargs)
    else:
        ctx = client.messages.stream(**kwargs)
    with ctx as stream:
        for text in stream.text_stream:
            if echo:
                sys.stdout.write(text)
                sys.stdout.flush()
        message = stream.get_final_message()
    if echo:
        sys.stdout.write("\n")
    check_stop(message)
    return message


def check_stop(message) -> None:
    if message.stop_reason == "refusal":
        details = getattr(message, "stop_details", None)
        cat = getattr(details, "category", None) if details else None
        raise RuntimeError(f"Claude declined this request (category: {cat}).")
    if message.stop_reason == "max_tokens":
        print("⚠️  Output hit max_tokens and may be cut off.", file=sys.stderr)


def usage_summary(message) -> dict:
    u = message.usage
    return {
        "model": message.model,
        "input_tokens": u.input_tokens,
        "cache_write_tokens": getattr(u, "cache_creation_input_tokens", 0) or 0,
        "cache_read_tokens": getattr(u, "cache_read_input_tokens", 0) or 0,
        "output_tokens": u.output_tokens,
    }
