"""契约 §18.1（Wave 10）：结构化诊断事件不读日志文件，且 UI 安全。

守住三件事：
1. `faultlog.emit()` 顺手记一份事件，但路径/异常类名/凭据都被洗掉；
2. 三个端点形状正确，导出是可下载 JSON；
3. 诊断副本坏了不许拖垮日志本身（`faultlog` 绝不向上抛）。
"""

from __future__ import annotations

import pytest

from app.services import diagnostics, faultlog


@pytest.fixture(autouse=True)
def _clean_events():
    diagnostics.clear()
    yield
    diagnostics.clear()


def test_日志消息被记成UI安全事件():
    faultlog.warn(
        "STT",
        r"Windows 路径 C:\Users\lcl13\app.db 下 TypeError: sk-ABCDEF123456 失败 /api/tts",
    )
    data = diagnostics.events()["items"]
    assert len(data) == 1
    event = data[0]
    assert event["id"].startswith("evt_")
    assert event["level"] == "WARNING"
    assert event["tag"] == "STT"
    text = event["message"]
    assert "C:\\" not in text
    assert "/api/" not in text
    assert "TypeError" not in text
    assert "sk-ABCDEF123456" not in text
    assert "[路径已省略]" in text
    assert "[异常类型已省略]" in text
    assert "[已脱敏]" in text


def test_summary按级别计数():
    faultlog.info("Startup", "引擎已就绪")
    faultlog.error("AI", "上游失败")
    data = diagnostics.summary()
    assert data["available"] is True
    assert data["count"] == 2
    assert data["by_level"] == {"INFO": 1, "ERROR": 1}
    assert data["oldest_at"] and data["newest_at"]


def test_events按级别与标签筛选并分页():
    for level in ("INFO", "WARNING", "ERROR"):
        faultlog.emit(level, "Job", "消息")
    faultlog.info("Startup", "别的标签")
    all_rows = diagnostics.events(limit=2)
    assert all_rows["total"] == 4
    assert len(all_rows["items"]) == 2
    assert all_rows["truncated"] is True
    warns = diagnostics.events(level="WARNING", tag="Job")
    assert warns["total"] == 1
    assert warns["items"][0]["level"] == "WARNING"
    assert diagnostics.events(level="DEBUG")["total"] == 0


def test_诊断坏了不影响日志落盘(tmp_path, monkeypatch):
    monkeypatch.setattr(diagnostics, "record", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    log_dir = tmp_path / "logs"
    monkeypatch.setattr(faultlog.settings, "LOG_DIR", str(log_dir))
    faultlog.info("Probe", "这条仍应落盘")
    assert (log_dir / "app.log").exists()
    assert "这条仍应落盘" in (log_dir / "app.log").read_text(encoding="utf-8")


def test_端点形状与导出(client):
    faultlog.warn("Health", "库读不出来：ValueError")
    s = client.get("/api/diagnostics/summary")
    assert s.status_code == 200
    assert s.json()["data"]["count"] >= 1

    r = client.get("/api/diagnostics/events", params={"level": "WARNING", "limit": 10})
    assert r.status_code == 200
    body = r.json()["data"]
    assert body["total"] >= 1
    assert all("ValueError" not in e["message"] for e in body["items"])

    bad = client.get("/api/diagnostics/events", params={"level": "NOPE"})
    assert bad.status_code == 400
    assert bad.json()["code"] == "validation_failed"

    exported = client.get("/api/diagnostics/export")
    assert exported.status_code == 200
    assert 'filename="ielts-diagnostics.json"' in exported.headers["content-disposition"]
    payload = exported.json()
    assert payload["format"] == "ielts-diagnostics"
    assert payload["version"] == 1
    assert all("ValueError" not in e["message"] for e in payload["events"])


def test_没有把日志文件读回前端的端点():
    from app.main import app

    paths = set(app.openapi()["paths"])
    assert [p for p in paths if "log" in p.lower()] == []
    assert "/api/diagnostics/events" in paths
