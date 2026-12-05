"""可移植 JSON 导出/导入（契约 §18.2，Wave 10）。"""

from __future__ import annotations

import json

from fastapi import APIRouter, Request
from fastapi.responses import Response

from app.api.common import ApiError, bad_request, ok
from app.services import portability

router = APIRouter(prefix="/data", tags=["data"])


@router.get("/export")
def export() -> Response:
    payload = portability.build_envelope()
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return Response(
        content=body,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="ielts-insight-portable-v1.json"'},
    )


@router.post("/import")
async def import_data(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise bad_request("请求体应为合法 JSON。") from None
    if not isinstance(body, dict) or "envelope" not in body:
        raise bad_request("请求体缺少要导入的备份内容。")
    try:
        tables = portability.validate_envelope(body["envelope"])
    except portability.ImportRejected as exc:
        raise ApiError(400, exc.detail, exc.code) from None

    if body.get("dry_run") is True:
        counts = {name: len(rows) for name, rows in tables.items()}
        return ok({"tables": counts, "total_rows": sum(counts.values()), "snapshot": None})

    try:
        report = portability.apply_import(tables)
    except Exception as exc:  # noqa: BLE001 - 对外只说中文，不漏异常类型与路径
        raise bad_request("导入没有完成，当前学习库已保持原样；请先备份再重试。") from exc
    return ok(report)
