import io
import json
from urllib.error import HTTPError, URLError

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
        "modelId": "test-model",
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
        fixture = client.post(
            log_review.AI_CASES,
            json={
                "caseId": "intermittent-sensor",
                "mode": "simulated",
                "profile": "compact",
                "outputLimit": 128,
            },
        ).json
        assert fixture["endpoint"] is None
        assert fixture["simulated"]["score"]["matched"] == 2
        assert fixture["simulated"]["usage"]["source"] == "estimate"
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


def test_case_evaluation_sends_one_synthetic_prompt_and_scores_evidence(
    app, monkeypatch
):
    admin = app.test_client()
    signed = setup(admin)
    viewer, viewer_csrf = user(app, admin, signed["csrf"], "viewer")
    operator, operator_csrf = user(app, admin, signed["csrf"], "operator")
    lab = app.extensions["lab"]
    lab.log("Private workspace log marker", "error")
    sent = []

    class Endpoint:
        def open(self, request, timeout):
            assert request.full_url == "http://127.0.0.1:11434/v1/chat/completions"
            assert b"Private workspace log marker" not in request.data
            payload = json.loads(request.data)
            assert payload["max_tokens"] == 128
            assert payload["model"] == "test-model"
            context = json.loads(payload["messages"][-1]["content"])
            sent.append(context)
            if isinstance(context, list):
                reply = {
                    "highlights": [
                        {"event": 1, "reason": "Check the reported reading."}
                    ]
                }
            else:
                assert context["context"]["adapter"] == "simulation"
                reply = {
                    "suggestions": [
                        {"id": "baseline", "reason": "No passing runs yet."},
                        {"id": "range", "reason": "Check the operating limits."},
                    ]
                }
            return io.BytesIO(
                json.dumps(
                    {
                        "choices": [{"message": {"content": json.dumps(reply)}}],
                        "usage": {"prompt_tokens": 77, "completion_tokens": 21},
                    }
                ).encode()
            )

    monkeypatch.setattr(ai_model, "build_opener", lambda *args: Endpoint())
    route = log_review.AI_CASES
    assert len(viewer.get(route).json["cases"]) == 6
    body = {
        "caseId": "telemetry-restore",
        "mode": "endpoint",
        "profile": "compact",
        "outputLimit": 128,
    }
    assert (
        viewer.post(route, json=body, headers={"X-CSRF-Token": viewer_csrf}).status_code
        == 403
    )
    headers = {"X-CSRF-Token": operator_csrf}
    assert (
        operator.post(
            route, json={**body, "mode": "simulated"}, headers=headers
        ).status_code
        == 409
    )
    for invalid in (
        {"outputLimit": 321},
        {"caseId": "user-content"},
        {"logs": ["private"]},
        {"outputLimit": True},
    ):
        assert (
            operator.post(route, json={**body, **invalid}, headers=headers).status_code
            == 400
        )
    assert not sent

    result = operator.post(route, json=body, headers=headers).json
    assert result["model"] == "test-model"
    assert result["simulated"]["score"]["matched"] == 2
    assert result["simulated"]["usage"]["source"] == "estimate"
    assert result["endpoint"]["usage"] == {
        "source": "provider",
        "inputTokens": 77,
        "outputTokens": 21,
    }
    assert result["endpoint"]["score"]["missed"] == ["Valve output restoration failed."]
    assert len(sent) == 1
    assert [row["event"] for row in sent[0]] == [1, 5, 6]

    advice = operator.post(
        route, json={**body, "caseId": "simulator-recovery"}, headers=headers
    ).json
    assert advice["profile"] is None
    assert advice["endpoint"]["score"]["missed"] == [
        log_review.TEST_OPTIONS["recovery"]
    ]
    assert advice["endpoint"]["score"]["extra"] == 1
    assert len(sent) == 2


def test_case_evaluation_keeps_safe_endpoint_failure_details(app, monkeypatch):
    client = app.test_client()
    signed = setup(client)
    failures = (
        (401, "The model server rejected the configured API key."),
        (
            404,
            "The model server could not find the endpoint or model. Check the base URL and model ID.",
        ),
        (429, "The model server is rate-limiting requests."),
        ("timeout", "The model server timed out."),
        ("length", "The model reached the output token limit."),
        (
            "bad-schema",
            "The model returned invalid log highlights. Try again or review errors by level.",
        ),
    )

    class Endpoint:
        def open(self, request, timeout):
            assert timeout == ai_model.MODEL_TIMEOUT
            if isinstance(failure, int):
                raise HTTPError(
                    request.full_url, failure, "Private response marker", {}, None
                )
            if failure == "timeout":
                raise URLError(TimeoutError("Private response marker"))
            choice = {
                "finish_reason": failure,
                "message": {"content": '{"highlights":[{"event":900,"reason":"bad"}]}'},
            }
            return io.BytesIO(
                json.dumps(
                    {
                        "choices": [choice],
                        "usage": {"prompt_tokens": 12, "completion_tokens": 7},
                    }
                ).encode()
            )

    monkeypatch.setattr(ai_model, "build_opener", lambda *args: Endpoint())
    for failure, message in failures:
        response = client.post(
            log_review.AI_CASES,
            json={
                "caseId": "healthy-baseline",
                "mode": "endpoint",
                "profile": "full",
                "outputLimit": 64,
            },
            headers={"X-CSRF-Token": signed["csrf"]},
        )
        assert response.status_code == 200
        assert response.json["simulated"]["status"] == "completed"
        result = response.json["endpoint"]
        assert result["status"] == "failed"
        assert result["error"] == message
        assert b"Private response marker" not in response.data
        assert result["usage"] == (
            {"source": "provider", "inputTokens": 12, "outputTokens": 7}
            if failure in ("length", "bad-schema")
            else None
        )
