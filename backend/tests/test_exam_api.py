"""契约 §20（Wave 10）：全科模考会话编排。

重心：不碰四科判分、只聚合 attempt/band；重复记分 409、缺科不能算总分、
总分按 0.5 夹紧且近似分如实标注。
"""

from __future__ import annotations

from app.db import store


def _sets(client) -> dict[str, str]:
    data = client.get("/api/exam/sets").json()["data"]
    assert all(isinstance(data[m], list) and data[m] for m in store.EXAM_MODULES)
    assert all(set_["kind"] == "mock_test" for set_ in data["listening"])
    return {m: data[m][0]["id"] for m in store.EXAM_MODULES}


def _start(client, sets=None) -> str:
    sets = sets or _sets(client)
    response = client.post("/api/exam/sessions", json={"sets": sets})
    assert response.status_code == 200
    session = response.json()["data"]
    assert session["status"] == "in_progress"
    assert session["results"] == {}
    return session["id"]


def test_选题列表四科齐全且听力只给模拟卷(client):
    _sets(client)


def test_建会话缺科时拒绝(client):
    sets = _sets(client)
    partial = {m: sets[m] for m in store.EXAM_MODULES[:2]}
    response = client.post("/api/exam/sessions", json={"sets": partial})
    assert response.status_code == 400
    assert "写作" in response.json()["detail"] and "口语" in response.json()["detail"]


def test_重复记同一科给409(client):
    exam_id = _start(client)
    body = {"module": "listening", "attempt_id": "att_1", "band": 7.0, "duration_sec": 1800}
    assert client.post(f"/api/exam/sessions/{exam_id}/result", json=body).status_code == 200
    second = client.post(f"/api/exam/sessions/{exam_id}/result", json=body)
    assert second.status_code == 409
    assert second.json()["code"] == "conflict"


def test_缺科不能算总分且409列出缺哪几科(client):
    exam_id = _start(client)
    client.post(
        f"/api/exam/sessions/{exam_id}/result",
        json={"module": "listening", "attempt_id": "att_1", "band": 7.0, "duration_sec": 1800},
    )
    finish = client.post(f"/api/exam/sessions/{exam_id}/finish")
    assert finish.status_code == 409
    assert all(name in finish.json()["detail"] for name in ("阅读", "写作", "口语"))


def test_四科齐全后总分按0点5夹紧且近似分如实标注(client):
    exam_id = _start(client)
    bands = {"listening": 7.0, "reading": 6.5, "writing": 6.0, "speaking": 6.0}
    for index, (module, band) in enumerate(bands.items()):
        response = client.post(
            f"/api/exam/sessions/{exam_id}/result",
            json={
                "module": module,
                "attempt_id": f"att_{index}",
                "band": band,
                "duration_sec": 100 + index,
                "approximate": module == "writing",
            },
        )
        assert response.status_code == 200

    finished = client.post(f"/api/exam/sessions/{exam_id}/finish")
    assert finished.status_code == 200
    report = finished.json()["data"]
    assert report["status"] == "finished"
    assert report["overall_band"] == 6.5  # (7+6.5+6+6)/4 = 6.375 → 6.5
    assert report["total_duration_sec"] == 406
    assert report["approximate"] is True
    assert report["finished_at"]

    listed = client.get("/api/exam/sessions").json()["data"]["items"]
    assert any(row["id"] == exam_id for row in listed)
    assert client.get(f"/api/exam/sessions/{exam_id}").json()["data"]["overall_band"] == 6.5


def test_不存在的会话404(client):
    assert client.get("/api/exam/sessions/exam_ghost").status_code == 404
