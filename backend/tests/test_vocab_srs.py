"""契约 §19（Wave 10）：生词本间隔复习。

断言行为而不是实现：新词立即到期、四档推进方向、编辑备注不洗掉复习进度、
以及 API 的形状与错误码。所有写类断言都跑在临时库（CONSTITUTION §6）。
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.db import store


def _iso(days: int = 0) -> str:
    return store.utc_now_iso(datetime.now(timezone.utc) + timedelta(days=days))


def test_新词立即到期且带默认SRS字段(client):
    note = store.add_vocab("serendipity", context="a lucky find", source_module="reading")
    assert note["srs_stage"] == 0
    assert note["srs_due_at"] is None
    assert note["srs_reps"] == 0
    assert note["srs_lapses"] == 0
    assert note["srs_ease"] == 2.5

    due = store.list_due_vocab()
    assert any(row["word"] == "serendipity" for row in due)


def test_good推进阶段与到期日(client):
    store.add_vocab("meticulous")
    first = store.review_vocab("meticulous", "good")
    assert first["srs_stage"] == 1
    assert first["srs_reps"] == 1
    assert first["srs_due_at"] and first["srs_due_at"] > _iso(0)
    assert first["srs_last_review_at"] is not None

    second = store.review_vocab("meticulous", "good")
    assert second["srs_stage"] == 2
    assert second["srs_due_at"] > first["srs_due_at"]
    assert second["srs_reps"] == 2
    assert store.list_due_vocab() == []


def test_again回到当日并累计退步(client):
    store.add_vocab("ephemeral")
    store.review_vocab("ephemeral", "good")
    store.review_vocab("ephemeral", "good")
    row = store.review_vocab("ephemeral", "again")
    assert row["srs_stage"] == 0
    assert row["srs_lapses"] == 1
    assert row["srs_due_at"] <= _iso(0)
    assert any(item["word"] == "ephemeral" for item in store.list_due_vocab())


def test_hard与easy调整间隔和ease(client):
    store.add_vocab("resilient")
    hard = store.review_vocab("resilient", "hard")
    assert hard["srs_stage"] == 0
    assert hard["srs_ease"] < 2.5
    easy = store.review_vocab("resilient", "easy")
    assert easy["srs_stage"] == 2
    assert easy["srs_ease"] > hard["srs_ease"]


def test_编辑备注不洗掉复习进度(client):
    store.add_vocab("nuance")
    store.review_vocab("nuance", "good")
    before = store.get_vocab("nuance")
    updated = store.add_vocab("nuance", note_zh="细微差别", context="", tags=[])
    assert updated["note_zh"] == "细微差别"
    assert updated["srs_stage"] == before["srs_stage"]
    assert updated["srs_due_at"] == before["srs_due_at"]
    assert updated["srs_reps"] == before["srs_reps"]


def test_未知词评分返回None(client):
    assert store.review_vocab("not-in-book", "good") is None


def test_API到期队列与评分(client):
    store.add_vocab("candid")
    due = client.get("/api/vocab/due", params={"limit": 10})
    assert due.status_code == 200
    body = due.json()["data"]
    assert body["total"] >= 1
    assert any(row["word"] == "candid" for row in body["items"])

    reviewed = client.post("/api/vocab/candid/review", json={"grade": "good"})
    assert reviewed.status_code == 200
    assert reviewed.json()["data"]["srs_stage"] == 1
    assert all(row["word"] != "candid" for row in client.get("/api/vocab/due").json()["data"]["items"])

    bad = client.post("/api/vocab/candid/review", json={"grade": "nope"})
    assert bad.status_code == 400
    assert bad.json()["code"] == "validation_failed"
    missing = client.post("/api/vocab/ghost/review", json={"grade": "good"})
    assert missing.status_code == 404


def test_迁移链连续且顶到当前版本():
    from app.db import migrations

    steps = migrations.validate_chain(store.SCHEMA_VERSION)
    assert store.SCHEMA_VERSION == 6
    assert [s.version for s in steps] == [1, 2, 3, 4, 5, 6]
