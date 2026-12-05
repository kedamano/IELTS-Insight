"""结构化诊断事件读接口（契约 §18.1，Wave 10）。

墙：这里**不读** `app.log`；只暴露 `services/diagnostics.py` 进程内那份额外记录的、
已经 UI 安全化的事件。路径名不含 `log`，所以 `test_faultlog.py` 里那道「无 log 端点」
的墙仍然成立。
"""

from __future__ import annotations

import json
from typing import Optional

from fastapi import APIRouter, Query
from fastapi.responses import Response

from app import config
from app.api.common import bad_request, ok
from app.services import diagnostics

router = APIRouter(prefix="/diagnostics", tags=["diagnostics"])

_LEVELS = {"INFO", "WARNING", "ERROR"}


@router.get("/summary")
def summary() -> dict:
    return ok(diagnostics.summary())


@router.get("/events")
def events(
    level: Optional[str] = Query(None),
    tag: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict:
    if level is not None and level not in _LEVELS:
        raise bad_request("级别只支持 INFO / WARNING / ERROR。")
    return ok(diagnostics.events(level=level, tag=tag, limit=limit, offset=offset))


@router.get("/export")
def export() -> Response:
    payload = diagnostics.export_payload(config.settings.APP_VERSION)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return Response(
        content=body,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="ielts-diagnostics.json"'},
    )
