"""Chat-completions responses and per-request token counts."""

import json
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from .lab import LabError

MIN_OUTPUT_TOKENS = 64
MAX_OUTPUT_TOKENS = 900
RESPONSE_LIMIT = 64 * 1024
MODEL_TIMEOUT = 20


class ModelError(LabError):
    def __init__(self, message, usage=None):
        super().__init__(message, 502)
        self.usage = usage


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def output_limit(value):
    try:
        return min(MAX_OUTPUT_TOKENS, max(MIN_OUTPUT_TOKENS, int(value)))
    except (TypeError, ValueError):
        return MAX_OUTPUT_TOKENS


def model_endpoint(base_url):
    try:
        parts = urlsplit(base_url)
        if (
            parts.scheme in ("http", "https")
            and parts.hostname
            and (parts.port is None or parts.port > 0)
            and not (parts.username or parts.password or parts.query or parts.fragment)
        ):
            return base_url.rstrip("/") + "/chat/completions"
    except ValueError:
        pass
    return None


def compact_json(value):
    return json.dumps(value, separators=(",", ":"))


def estimate_tokens(text):
    return (len(text.encode("utf-8")) + 3) // 4


def request_body(model, instructions, context, limit):
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": instructions},
            {"role": "user", "content": compact_json(context)},
        ],
        "response_format": {"type": "json_object"},
        "max_tokens": limit,
        "stream": False,
    }


def decode_response(content, source):
    usage = None
    try:
        if len(content) > RESPONSE_LIMIT:
            raise ValueError("Model response is too large")
        envelope = json.loads(content)
        if not isinstance(envelope, dict):
            raise ValueError("Missing completion envelope")
        report = envelope.get("usage")
        if isinstance(report, dict):
            prompt, completion = report.get("prompt_tokens"), report.get(
                "completion_tokens"
            )
            if (
                type(prompt) is int
                and type(completion) is int
                and min(prompt, completion) >= 0
            ):
                usage = {
                    "source": source,
                    "inputTokens": prompt,
                    "outputTokens": completion,
                }
        choice = envelope["choices"][0]
        if not isinstance(choice, dict):
            raise ValueError("Missing completion choice")
        if choice.get("finish_reason") == "length":
            raise ModelError("The model reached the output token limit.", usage)
        return json.loads(choice["message"]["content"]), usage
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise ModelError(
            "The model did not return a valid JSON response.", usage
        ) from exc


def model_json(endpoint, model, key, instructions, context, limit):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    request = Request(
        endpoint,
        data=compact_json(request_body(model, instructions, context, limit)).encode(
            "utf-8"
        ),
        headers=headers,
        method="POST",
    )
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(
            request, timeout=MODEL_TIMEOUT
        ) as response:
            content = response.read(RESPONSE_LIMIT + 1)
    except HTTPError as exc:
        failure = {
            401: "The model server rejected the configured API key.",
            403: "The configured model account does not have access.",
            404: "The model server could not find the endpoint or model. Check the base URL and model ID.",
            429: "The model server is rate-limiting requests.",
        }.get(exc.code, "The model server rejected the request.")
        raise ModelError(failure) from exc
    except (URLError, OSError, HTTPException) as exc:
        if isinstance(getattr(exc, "reason", exc), TimeoutError):
            raise ModelError("The model server timed out.") from exc
        raise ModelError(
            "Could not reach the configured model or complete the request."
        ) from exc
    return decode_response(content, "provider")
