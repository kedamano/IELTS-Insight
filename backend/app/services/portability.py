"""可移植 JSON 导出/导入（契约 §18.2，Wave 10）。

与 SQLite 快照互补：快照是给「同一台机器、同一个引擎」用的；这份 JSON 是给人看的、
换机可迁移的。两条硬规矩：

- `settings.ai_key` 永远不导出（CONSTITUTION §3）——复用了 `store.PRIVATE_SETTING_KEYS`。
- 真导入前**必须**先留 `pre-restore` 快照，且失败回滚（契约 §14.1 的唯一不变式：
  绝不出现「副本没写成 + 原文件已消失」）。
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from typing import Any

from app import config
from app.db import backup, store

FORMAT = "ielts-insight-portable"
VERSION = 1

# 固定白名单：绝不 `SELECT * FROM sqlite_master` 后把内部表也导出去。
TABLES: tuple[str, ...] = (
    "sets",
    "sets_meta",
    "attempts",
    "attempt_items",
    "speaking_turns",
    "speaking_sessions",
    "jobs",
    "review_items",
    "vocab",
    "practice_minutes",
    "plan_tasks",
    "settings",
    "drafts",
    "sparring_sessions",
    "exam_sessions",
)


class ImportRejected(Exception):
    """校验失败：带机器码与中文 detail，路径由 API 层翻译。"""

    def __init__(self, detail: str, code: str = "validation_failed") -> None:
        super().__init__(detail)
        self.detail = detail
        self.code = code


def _canonical(tables: dict[str, list[dict[str, Any]]]) -> str:
    return json.dumps(tables, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def _checksum(tables: dict[str, list[dict[str, Any]]]) -> str:
    return hashlib.sha256(_canonical(tables).encode("utf-8")).hexdigest()


def _scrub_row(table: str, row: dict[str, Any]) -> dict[str, Any]:
    if table == "settings" and isinstance(row.get("json"), str):
        try:
            raw = json.loads(row["json"])
        except (ValueError, TypeError):
            return row
        if isinstance(raw, dict):
            clean = {k: v for k, v in raw.items() if k not in store.PRIVATE_SETTING_KEYS}
            return {**row, "json": json.dumps(clean, ensure_ascii=False)}
    return row


def build_envelope() -> dict[str, Any]:
    """从当前库导出可携带 JSON。用裸连接，避免快照途中触发迁移。"""
    conn = backup._open_current()
    try:
        present = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        tables: dict[str, list[dict[str, Any]]] = {}
        for table in TABLES:
            if table not in present:
                continue
            rows = conn.execute(f"SELECT * FROM {table}").fetchall()  # noqa: S608 - 固定白名单
            tables[table] = [_scrub_row(table, dict(row)) for row in rows]
    finally:
        conn.close()
    return {
        "format": FORMAT,
        "version": VERSION,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "app_version": config.settings.APP_VERSION,
        "schema_version": store.SCHEMA_VERSION,
        "tables": tables,
        "checksum": _checksum(tables),
    }


def validate_envelope(envelope: Any) -> dict[str, list[dict[str, Any]]]:
    if not isinstance(envelope, dict):
        raise ImportRejected("导入内容不是一份可识别的本机备份文件。")
    if envelope.get("format") != FORMAT or envelope.get("version") != VERSION:
        raise ImportRejected("这份文件不是本应用的可携带备份，或版本不认识。")
    tables = envelope.get("tables")
    if not isinstance(tables, dict):
        raise ImportRejected("备份文件缺少数据表内容。")
    for name, rows in tables.items():
        if name not in TABLES or not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
            raise ImportRejected("备份文件的数据表内容不合法。")
    if envelope.get("checksum") != _checksum(tables):
        raise ImportRejected("备份文件内容与校验值不一致，可能被改动过，已拒绝导入。", "checksum_mismatch")
    version = envelope.get("schema_version")
    if not isinstance(version, int) or version < 1:
        raise ImportRejected("备份文件缺少结构版本信息。")
    if version > store.SCHEMA_VERSION:
        raise ImportRejected(
            "这份备份来自更新版本的应用，本机暂时读不了；请先升级应用再导入。",
            "schema_version_too_new",
        )
    return tables


def _table_columns(conn: sqlite3.Connection, table: str) -> list[str]:
    return [r[1] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]  # noqa: S608


def apply_import(tables: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """真导入：先快照，再单事务覆盖；失败回滚，绝不留下半截库。"""
    conn = backup._open_current()
    safety: Any = None
    try:
        safety = backup.snapshot(conn, tag="pre-restore")
        conn.commit()  # PRAGMA foreign_keys 不能在事务里改
        conn.execute("PRAGMA foreign_keys=OFF")
        conn.execute("BEGIN IMMEDIATE")
        present = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        counts: dict[str, int] = {}
        for table, rows in tables.items():
            if table not in present:
                continue
            columns = _table_columns(conn, table)
            conn.execute(f"DELETE FROM {table}")  # noqa: S608 - 固定白名单
            for row in rows:
                keys = [k for k in row if k in columns]
                if not keys:
                    continue
                placeholders = ",".join("?" for _ in keys)
                conn.execute(
                    f"INSERT INTO {table} ({','.join(keys)}) VALUES ({placeholders})",  # noqa: S608
                    [row[k] for k in keys],
                )
            counts[table] = len(rows)
        conn.commit()
    except BaseException:
        try:
            conn.rollback()
        finally:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.close()
        raise
    else:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.close()
    store.reset_schema_state()
    return {
        "tables": counts,
        "total_rows": sum(counts.values()),
        "snapshot": safety.name if safety else None,
    }
