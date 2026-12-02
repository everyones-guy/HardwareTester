import io
import json
from urllib.error import HTTPError

import pytest
from Hardware_Tester_App import create_app, log_review

from test_auth import setup, user


@pytest.fixture
def app(tmp_path):
    app = create_app(
        "testing",
        {
            "LAB_DB_PATH": str(tmp_path / "ai.sqlite3"),
            "LAB_WORKER": False,
            "LAB_AUTH_ENABLED": True,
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
            submissions.append(json.loads(payload["messages"][-1]["content"]))
            highlights = [{"event": model_event["number"], "reason": "Timed out."}]
            return io.BytesIO(
                json.dumps(
                    {
                        "choices": [
                            {
                                "message": {
                                    "content": json.dumps({"highlights": highlights}),
                                }
                            }
                        ]
                    }
                ).encode()
            )

    monkeypatch.setattr(log_review, "build_opener", lambda *args: ModelEndpoint())
    assert viewer.get("/api/lab/ai/config").json == {"configured": True, "limit": 40}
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

    def model(endpoint, name, key, instructions, request):
        calls.append(request)
        return {
            "suggestions": [
                {"id": model_action["id"], "reason": "Start with a baseline."}
            ]
        }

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

    monkeypatch.setattr(log_review, "build_opener", lambda *args: ModelEndpoint())
    route = log_review.AI_CONNECTION_TEST
    assert (
        viewer.post(route, json={}, headers={"X-CSRF-Token": viewer_csrf}).status_code
        == 403
    )
    assert calls == []

    headers = {"X-CSRF-Token": csrf}
    response = operator.post(route, json={}, headers=headers)
    assert response.json == {"connected": True}
    assert calls == [{"task": "HardwareTester connection check"}]

    endpoint["reply"] = {"ok": 1}
    assert operator.post(route, json={}, headers=headers).status_code == 502

    endpoint["status"] = 401
    response = operator.post(route, json={}, headers=headers)
    assert response.status_code == 502
    assert response.json == {
        "error": "The model server rejected the configured API key."
    }
