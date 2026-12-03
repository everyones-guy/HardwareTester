"""Deterministic fixture replies for local model evaluation."""

from .ai_model import compact_json, decode_response, estimate_tokens, request_body


def highlights(events):
    result = []
    for row in events:
        message = row["message"].lower()
        if row["level"] == "error":
            if "timeout" in message or "timed out" in message:
                reason = "A device request timed out. Check the response deadline and connection."
            elif (
                "outside expected" in message
                or "out of range" in message
                or "out-of-range" in message
            ):
                reason = "The reported reading is outside the plan's operating limits."
            elif "restor" in message:
                reason = "The restore step failed. Confirm the final device state in the run report."
            else:
                reason = "A bench error was recorded. Inspect the failed step and adjacent events."
        elif row["level"] == "success" and (
            "recovered" in message or "after retry" in message
        ):
            reason = "This event records a successful recovery after a failure."
        else:
            continue
        result.append({"event": row["event"], "reason": reason})
        if len(result) == 8:
            break
    return {"highlights": result}


def suggestions(context, options):
    if context["task"] == "setup":
        choices = {
            "connection": {
                "simulation": "Confirm a healthy simulator scenario before injecting faults.",
                "serial": "Verify the serial port and the baud rate expected by the device.",
                "mqtt": "Verify that the broker and topics match the device configuration.",
            }[context["adapter"]],
            "diagnostic": "Record the first response before running a plan.",
            "baseline": "Save a known-good baseline for comparing later runs.",
        }
    else:
        choices = {"baseline": "Check a healthy baseline before testing failures."}
        if context["adapter"] == "simulation" and context["runCounts"]["failed"]:
            choices["recovery"] = (
                "A simulated recovery case can exercise the recorded failure path."
            )
        choices["range"] = "Check both limits against the selected device profile."
    return {
        "suggestions": [
            {"id": key, "reason": reason}
            for key, reason in choices.items()
            if key in options
        ]
    }


def simulate_json(instructions, context, limit):
    if isinstance(context, list):
        reply = highlights(context)
        rows = reply["highlights"]
    elif "options" in context:
        reply = suggestions(context["context"], context["options"])
        rows = reply["suggestions"]
    else:
        reply = {"ok": True}
        rows = []

    output = compact_json(reply)
    while rows and estimate_tokens(output) > limit:
        rows.pop()
        output = compact_json(reply)
    body = request_body("hardwaretester-simulator", instructions, context, limit)
    envelope = {
        "choices": [{"message": {"content": output}}],
        "usage": {
            "prompt_tokens": sum(
                estimate_tokens(item["content"]) for item in body["messages"]
            ),
            "completion_tokens": estimate_tokens(output),
        },
    }
    return decode_response(compact_json(envelope).encode("utf-8"), "estimate")


EVALUATION_CASES = (
    (
        "timeout-recovery",
        "Timeout and recovery",
        [("success", "Ambient sensor recovered after retry.")]
        + [("error", "Ambient sensor timeout: no acknowledgement received.")] * 9
        + [("info", "Ambient sensor test started.")] * 3,
        (1, 2),
    ),
    (
        "telemetry-restore",
        "Invalid telemetry and restore failure",
        [("error", "Valve reading 150 is outside expected operating range.")] * 4
        + [("error", "Valve output restoration failed.")]
        + [("info", "Valve test started.")] * 2,
        (1, 5),
    ),
    (
        "healthy-baseline",
        "Healthy baseline",
        [("success", "Relay check passed."), ("info", "Relay test started.")],
        (),
    ),
)
