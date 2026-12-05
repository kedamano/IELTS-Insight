"""结构化诊断事件（契约 §18.1，Wave 10）。

非零和博弈：§15.3 第 5 条禁止把 `app.log` 读回前端——那里面有路径与异常类型名，
而用户可见文案不许有。本模块**不读日志文件**：`faultlog.emit()` 在落盘的同时，把同一条
已脱敏消息再喂给这里的进程内环形缓冲，UI 再洗一遍路径/异常类型名后展示。

两条硬规矩：
- 绝不影响写日志：所有入口都吞异常，诊断坏了不该让日志也没了。
- 只留本次运行：重启即清空，面板必须如实说明（不要假装是 7 天持久化）。
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Optional

MAX_EVENTS = 2000
MAX_BYTES = 2 * 1024 * 1024
MAX_AGE_DAYS = 7

_LOCK = threading.Lock()
_EVENTS: deque[dict] = deque(maxlen=MAX_EVENTS)
_BYTES = 0
_SEQ = 0

_WIN_PATH = re.compile(r"[A-Za-z]:\\\\?[^\s|]+")
_UNIX_PATH = re.compile(r"(?<![\w])/(?:[\w.\-]+/)+[\w.\-]+")
_EXC_NAME = re.compile(r"\b[A-Z][A-Za-z0-9_]{2,}(?:Error|Exception|Warning)\b")
_KEY_VALUE = re.compile(r"(?i)(api[_-]?(?:key|token)[\"'\s:=]+)\S+")
_KEY_TOKEN = re.compile(r"\b(?:sk|ak|pk|rk)[-_][A-Za-z0-9_\-]{6,}")
_BEARER = re.compile(r"(?i)\b(Bearer\s+)[A-Za-z0-9._~+/=\-]{6,}")


def scrub(text: str) -> str:
    """UI 安全化：凭据、绝对路径、异常类型名一律换成占位符。"""
    out = _KEY_VALUE.sub(lambda m: f"{m.group(1)}[已脱敏]", str(text or ""))
    out = _KEY_TOKEN.sub("[已脱敏]", out)
    out = _BEARER.sub(lambda m: f"{m.group(1)}[已脱敏]", out)
    out = _WIN_PATH.sub("[路径已省略]", out)
    out = _UNIX_PATH.sub("[路径已省略]", out)
    out = _EXC_NAME.sub("[异常类型已省略]", out)
    return out


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _event_id(at: str, tag: str, message: str, seq: int) -> str:
    digest = hashlib.sha1(f"{at}|{tag}|{message}|{seq}".encode("utf-8")).hexdigest()[:10]
    return f"evt_{digest}"


def _size(event: dict) -> int:
    return len(json.dumps(event, ensure_ascii=False).encode("utf-8"))


def _expire_locked() -> None:
    """淘汰超过 7 天或总量超 2 MiB 的最旧事件（调用方持锁）。"""
    global _BYTES
    cutoff = (datetime.now(timezone.utc) - timedelta(days=MAX_AGE_DAYS)).isoformat()
    while _EVENTS:
        oldest = _EVENTS[0]
        if oldest["at"] >= cutoff and _BYTES <= MAX_BYTES:
            break
        _BYTES -= _size(_EVENTS.popleft())


def record(level: str, tag: str, message: str) -> None:
    """从 faultlog.emit() 调用。绝不向上抛。"""
    global _BYTES, _SEQ
    try:
        at = _now()
        with _LOCK:
            _SEQ += 1
            event = {
                "id": _event_id(at, tag, message, _SEQ),
                "at": at,
                "level": str(level),
                "tag": str(tag),
                "message": scrub(message),
            }
            _EVENTS.append(event)
            _BYTES += _size(event)
            _expire_locked()
    except BaseException:  # noqa: BLE001 - 诊断只是副本，坏了不许拖垮日志
        pass


def summary() -> dict:
    with _LOCK:
        _expire_locked()
        by_level: dict[str, int] = {}
        for event in _EVENTS:
            by_level[event["level"]] = by_level.get(event["level"], 0) + 1
        return {
            "available": True,
            "count": len(_EVENTS),
            "bytes": _BYTES,
            "oldest_at": _EVENTS[0]["at"] if _EVENTS else None,
            "newest_at": _EVENTS[-1]["at"] if _EVENTS else None,
            "by_level": by_level,
        }


def events(
    level: Optional[str] = None,
    tag: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> dict:
    with _LOCK:
        _expire_locked()
        items = list(_EVENTS)
    if level:
        items = [e for e in items if e["level"] == level]
    if tag:
        items = [e for e in items if tag in e["tag"]]
    total = len(items)
    page = items[offset : offset + limit]
    return {
        "items": page,
        "total": total,
        "truncated": offset + limit < total,
    }


def export_payload(app_version: str) -> dict:
    with _LOCK:
        _expire_locked()
        items = [dict(e) for e in _EVENTS]
    return {
        "format": "ielts-diagnostics",
        "version": 1,
        "exported_at": _now(),
        "app_version": app_version,
        "events": items,
    }


def clear() -> None:
    """仅供测试与用户主动清空：重置本次运行的事件。"""
    global _BYTES, _SEQ
    with _LOCK:
        _EVENTS.clear()
        _BYTES = 0
        _SEQ = 0
