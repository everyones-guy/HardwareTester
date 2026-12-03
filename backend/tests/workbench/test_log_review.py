import io
import json
from urllib.error import HTTPError

import pytest
from Hardware_Tester_App import ai_model, create_app, log_review

from test_auth import setup, user


@pytest.fixture
def app(tmp_path):
    app = create_app(
        "testing",
        {
            "LAB_DB_PATH": str(tmp_path / "ai.sqlite3"),
            "LAB_WORKER": False,
            "LAB_AUTH_ENABLED": True,
            "LAB_AI_MODE": "endpoint",
            "LAB_AI_MAX_OUTPUT_TOKENS": 320,
            "LAB_AI_BASE_URL": "http://127.0.0.1:11434/v1",
            "LAB_AI_MODEL": "test-model",
            "LAB_AI_API_KEY": "",
        },
    )
    yield app
    app.extensions["lab"].close()


def test_log_review_checks_role_limits_scope_and_validates_evidence(app, monkeypatch):
    admin = app.test_client()
    signed = setup(admin)
    viewer, viewer_csrf = user(app, admin, signed["csrf"], "viewer")
    operator, operator_csrf = user(app, admin, signed["csrf"], "operator")
    lab = app.extensions["lab"]
    for index in range(45):
        lab.log(f"Sample event {index}", "error", device_id="device-fixture")

    submissions = []
    model_event = {"number": 1}

    class ModelEndpoint:
        def open(self, request, timeout):
            assert request.full_url == "http://127.0.0.1:11434/v1/chat/completions"
            payload = json.loads(request.data)
            assert payload["max_tokens"] == 320
            submissions.append(json.loads(payload["messages"][-1]["content"]))
            highlights = [{"event": model_event["number"], "reason": "Timed out."}]
            return io.BytesIO(
                json.dumps(
                    {
                        "usage": {"prompt_tokens": 40, "completion_tokens": 10},
                        "choices": [
                            {
                                "message": {
                                    "content": json.dumps({"highlights": highlights}),
                                }
                            }
                        ],
                    }
                ).encode()
            )

    monkeypatch.setattr(ai_model, "build_opener", lambda *args: ModelEndpoint())
    assert viewer.get("/api/lab/ai/config").json == {
        "configured": True,
        "limit": 40,
        "mode": "endpoint",
        "outputLimit": 320,
    }
    assert (
        viewer.post(
            log_review.LOG_REVIEW,
            json={},
            headers={
                "X-CSRF-Token": viewer_csrf,
            },
        ).status_code
        == 403
    )
    assert submissions == []

    headers = {"X-CSRF-Token": operator_csrf}
    response = operator.post(log_review.LOG_REVIEW, json={}, headers=headers)
    assert response.status_code == 200
    assert response.json["reviewed"] == len(submissions[0]) == 40
    assert response.json["submitted"] == 40
    assert response.json["usage"] == {
        "source": "provider",
        "inputTokens": 40,
        "outputTokens": 10,
    }
    assert submissions[0][0] == {
        "event": 1,
        "level": "error",
        "message": "Sample event 44",
    }
    assert response.json["highlights"] == [
        {"entry": lab.state["logs"][0], "reason": "Timed out."}
    ]

    model_event["number"] = 41
    rejected = operator.post(log_review.LOG_REVIEW, json={}, headers=headers)
    assert rejected.status_code == 502
    assert "invalid log highlights" in rejected.json["error"]


def test_suggestions_limit_model_context_and_accept_only_known_actions(
    app, monkeypatch
):
    admin = app.test_client()
    signed = setup(admin)
    operator, csrf = user(app, admin, signed["csrf"], "operator")
    viewer, viewer_csrf = user(app, admin, signed["csrf"], "viewer")
    lab = app.extensions["lab"]
    device = lab.state["devices"][0]
    device.update(name="Local-only label", endpoint="sim://private-endpoint")
    model_action = {"id": "baseline"}
    calls = []

    def model(endpoint, name, key, instructions, request, limit):
        calls.append(request)
        return {
            "suggestions": [
                {"id": model_action["id"], "reason": "Start with a baseline."}
            ]
        }, None

    monkeypatch.setattr(log_review, "model_json", model)
    query = {"task": "tests", "deviceId": device["id"]}
    assert (
        viewer.post(
            log_review.AI_SUGGESTIONS, json=query, headers={"X-CSRF-Token": viewer_csrf}
        ).status_code
        == 403
    )
    assert calls == []
    headers = {"X-CSRF-Token": csrf}
    response = operator.post(log_review.AI_SUGGESTIONS, json=query, headers=headers)
    assert response.status_code == 200
    assert response.json["suggestions"][0]["id"] == "baseline"
    assert calls[-1]["context"] == {
        "task": "tests",
        "profile": device["kind"],
        "adapter": "simulation",
        "connected": device["connected"],
        "runCounts": {"passed": 0, "failed": 0, "cancelled": 0},
    }
    assert "recovery" in calls[-1]["options"]

    device["adapter"] = "mqtt"
    model_action["id"] = "recovery"
    assert (
        operator.post(
            log_review.AI_SUGGESTIONS, json=query, headers=headers
        ).status_code
        == 502
    )
    assert set(calls[-1]["options"]) == {"baseline", "range"}

    model_action["id"] = "diagnostic"
    setup_response = operator.post(
        log_review.AI_SUGGESTIONS,
        json={"task": "setup", "profile": "valve", "adapter": "mqtt"},
        headers=headers,
    )
    assert setup_response.status_code == 200
    assert setup_response.json["suggestions"][0]["id"] == "diagnostic"
    assert calls[-1]["context"] == {
        "task": "setup",
        "profile": "valve",
        "adapter": "mqtt",
    }


def test_connection_probe_checks_access_and_reports_model_errors(app, monkeypatch):
    admin = app.test_client()
    signed = setup(admin)
    operator, csrf = user(app, admin, signed["csrf"], "operator")
    viewer, viewer_csrf = user(app, admin, signed["csrf"], "viewer")
    endpoint = {"status": 200, "reply": {"ok": True}}
    calls = []

    class ModelEndpoint:
        def open(self, request, timeout):
            body = json.loads(request.data)
            calls.append(json.loads(body["messages"][-1]["content"]))
            if endpoint["status"] != 200:
                raise HTTPError(
                    request.full_url, endpoint["status"], "private response", {}, None
                )
            return io.BytesIO(
                json.dumps(
                    {
                        "choices": [
                            {
                                "message": {
                                    "content": json.dumps(endpoint["reply"]),
                                }
                            }
                        ]
                    }
                ).encode()
            )

    monkeypatch.setattr(ai_model, "build_opener", lambda *args: ModelEndpoint())
    route = log_review.AI_CONNECTION_TEST
    assert (
        viewer.post(route, json={}, headers={"X-CSRF-Token": viewer_csrf}).status_code
        == 403
    )
    assert calls == []

    headers = {"X-CSRF-Token": csrf}
    response = operator.post(route, json={}, headers=headers)
    assert response.json == {"connected": True, "mode": "endpoint", "usage": None}
    assert calls == [{"task": "HardwareTester connection check"}]

    endpoint["reply"] = {"ok": 1}
    assert operator.post(route, json={}, headers=headers).status_code == 502

    endpoint["status"] = 401
    response = operator.post(route, json={}, headers=headers)
    assert response.status_code == 502
    assert response.json == {
        "error": "The model server rejected the configured API key."
    }


def unexpected_connection(*args):
    pytest.fail("The offline AI workflow tried to contact a model endpoint")


def test_simulated_mode_keeps_original_log_evidence_and_never_contacts_endpoint(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(ai_model, "build_opener", unexpected_connection)
    app = create_app(
        "testing",
        {
            "LAB_DB_PATH": str(tmp_path / "simulated.sqlite3"),
            "LAB_WORKER": False,
            "LAB_AUTH_ENABLED": False,
            "LAB_AI_MODE": "simulated",
            "LAB_AI_BASE_URL": "https://example.invalid/v1",
            "LAB_AI_MODEL": "unused-test-model",
            "LAB_AI_API_KEY": "unused-test-token",
            "LAB_AI_MAX_OUTPUT_TOKENS": 128,
        },
    )
    lab = app.extensions["lab"]
    try:
        lab.log(
            "Sensor timeout waiting for acknowledgement.", "error", "sensor", "run-1"
        )
        lab.log(
            "Sensor timeout waiting for acknowledgement.", "error", "sensor", "run-1"
        )
        lab.log(
            "Sensor timeout waiting for acknowledgement.", "error", "sensor", "run-2"
        )
        client = app.test_client()
        assert client.get("/api/lab/ai/config").json["mode"] == "simulated"
        review = client.post(log_review.LOG_REVIEW, json={}).json
        assert review["reviewed"] == len(lab.state["logs"])
        assert review["submitted"] == review["reviewed"] - 1
        assert [item["entry"] for item in review["highlights"]] == lab.state["logs"][:2]
        suggestions = client.post(
            log_review.AI_SUGGESTIONS,
            json={
                "task": "setup",
                "profile": "valve",
                "adapter": "mqtt",
            },
        ).json
        assert suggestions["suggestions"][0]["id"] == "connection"
        probe = client.post(log_review.AI_CONNECTION_TEST, json={}).json
        assert probe["connected"] is True
        for response in (review, suggestions, probe):
            assert response["mode"] == "simulated"
            assert response["usage"]["source"] == "estimate"
            assert response["usage"]["inputTokens"] > 0
            assert 0 < response["usage"]["outputTokens"] <= 128
    finally:
        lab.close()


def test_evaluation_compares_coverage_at_a_budget_without_provider_requests(
    app, monkeypatch
):
    monkeypatch.setattr(ai_model, "build_opener", unexpected_connection)
    admin = app.test_client()
    signed = setup(admin)
    viewer, _ = user(app, admin, signed["csrf"], "viewer")
    route = log_review.AI_EVALUATION

    report = viewer.get(f"{route}?outputLimit=256").json
    assert report == viewer.get(f"{route}?outputLimit=256").json
    assert report["mode"] == "simulated"
    assert report["outputLimit"] == 256
    full, compact = report["profiles"]
    assert (full["name"], compact["name"]) == ("Full", "Compact")
    for before, after in zip(full["cases"], compact["cases"], strict=True):
        assert before["title"] == after["title"]
        assert after["matched"] == after["expected"]
        assert not after["missed"]
        assert after["extra"] == 0
        assert after["usage"]["inputTokens"] <= before["usage"]["inputTokens"]
        assert after["usage"]["source"] == before["usage"]["source"] == "estimate"
    assert full["cases"][0]["extra"] > 0
    assert (
        full["cases"][0]["usage"]["inputTokens"]
        > compact["cases"][0]["usage"]["inputTokens"]
    )

    tight = viewer.get(f"{route}?outputLimit=64").json
    assert all(
        case["usage"]["outputTokens"] <= 64
        for profile in tight["profiles"]
        for case in profile["cases"]
    )
    assert any(
        case["missed"] for profile in tight["profiles"] for case in profile["cases"]
    )
    for invalid in ("0", "901", "bad", "1111"):
        assert viewer.get(f"{route}?outputLimit={invalid}").status_code == 400
