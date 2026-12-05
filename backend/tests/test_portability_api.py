"""契约 §18.2（Wave 10）：可移植 JSON 导出/导入。

重心不是「文件能下载」，而是三道安全门：密钥不导出、校验和/版本校验先于写库、
真导入前留 pre-restore 快照。写类断言一律跑在临时库（CONSTITUTION §6）。
"""

from __future__ import annotations

import hashlib
import json

from app.db import store


def _checksum(tables: dict) -> str:
    canonical = json.dumps(tables, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _seed_attempt(conn, attempt_id: str = "att_portability_01") -> None:
    conn.execute(
        "INSERT INTO attempts (id, module, task_ref, started_at, duration_sec, band_overall, "
        "band_sub_json, raw_json, ai_used, degraded_reason, approximate, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (attempt_id, "writing", "wr_t2_test", "2026-12-01T10:00:00Z", 1200, 6.5, "{}", "{}", 0, None, 1, "2026-12-01T10:20:00Z"),
    )
    conn.execute(
        "INSERT OR REPLACE INTO settings (id, json, updated_at) VALUES (1, ?, ?)",
        (json.dumps({"target_band": 7.0, "ai_key": "sk-SHOULD-NEVER-LEAVE", "nn": 1}, ensure_ascii=False), "2026-12-01T10:00:00Z"),
    )
    conn.commit()


def _count_attempts(conn) -> int:
    return conn.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]


def test_导出带校验和且密钥不落地(client, conn):
    _seed_attempt(conn)
    response = client.get("/api/data/export")
    assert response.status_code == 200
    assert 'filename="ielts-insight-portable-v1.json"' in response.headers["content-disposition"]
    envelope = response.json()
    assert envelope["format"] == "ielts-insight-portable"
    assert envelope["version"] == 1
    assert envelope["schema_version"] == store.SCHEMA_VERSION
    assert envelope["checksum"] == _checksum(envelope["tables"])

    settings_rows = envelope["tables"]["settings"]
    assert settings_rows
    assert "ai_key" not in json.loads(settings_rows[0]["json"])
    assert "sk-SHOULD-NEVER-LEAVE" not in response.text
    assert any(row["id"] == "att_portability_01" for row in envelope["tables"]["attempts"])


def test_dry_run只报数不写库(client, conn):
    _seed_attempt(conn)
    envelope = client.get("/api/data/export").json()
    conn.execute("DELETE FROM attempts")
    conn.commit()
    assert _count_attempts(conn) == 0

    result = client.post("/api/data/import", json={"envelope": envelope, "dry_run": True})
    assert result.status_code == 200
    report = result.json()["data"]
    assert report["snapshot"] is None
    assert report["tables"]["attempts"] == 1
    assert _count_attempts(conn) == 0


def test_真导入恢复记录并先留恢复前副本(client, conn):
    _seed_attempt(conn)
    envelope = client.get("/api/data/export").json()
    conn.execute("DELETE FROM attempts")
    conn.commit()

    result = client.post("/api/data/import", json={"envelope": envelope})
    assert result.status_code == 200
    report = result.json()["data"]
    assert report["total_rows"] >= 2
    assert report["snapshot"]
    assert _count_attempts(conn) == 1

    backups = client.get("/api/backup").json()["data"]["items"]
    assert any(row["tag"] == "pre-restore" for row in backups)


def test_校验和被改动时拒绝且库不变(client, conn):
    _seed_attempt(conn)
    envelope = client.get("/api/data/export").json()
    conn.execute("DELETE FROM attempts")
    conn.commit()
    envelope["tables"]["attempts"][0]["band_overall"] = 9.0

    result = client.post("/api/data/import", json={"envelope": envelope})
    assert result.status_code == 400
    assert result.json()["code"] == "checksum_mismatch"
    assert "校验" in result.json()["detail"]
    assert _count_attempts(conn) == 0


def test_更高结构版本被拒(client, conn):
    _seed_attempt(conn)
    envelope = client.get("/api/data/export").json()
    envelope["schema_version"] = 999
    envelope["checksum"] = _checksum(envelope["tables"])

    result = client.post("/api/data/import", json={"envelope": envelope})
    assert result.status_code == 400
    assert result.json()["code"] == "schema_version_too_new"
    assert _count_attempts(conn) == 1


def test_错误文案不含路径(client, conn):
    _seed_attempt(conn)
    envelope = client.get("/api/data/export").json()
    envelope["format"] = "something-else"
    result = client.post("/api/data/import", json={"envelope": envelope})
    detail = result.json()["detail"]
    assert result.status_code == 400
    assert "C:\\" not in detail and "/api/" not in detail
