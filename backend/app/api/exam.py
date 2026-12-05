"""全科模考会话（契约 §20，Wave 10）。

四科照常用各自的 attempt 端点练习与落库；这里只做编排：记下选的 set、四科拿到的
attempt/band，最后按 0.5 夹紧算总分。不新增导航项，也不动四科判分路径。
"""

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Query, Request

from app.api.common import ApiError, bad_request, not_found, ok
from app.db import store

router = APIRouter(prefix="/exam", tags=["exam"])

MODULE_LABEL_ZH = {
    "listening": "听力",
    "reading": "阅读",
    "writing": "写作",
    "speaking": "口语",
}


@router.get("/sets")
def exam_sets() -> dict:
    return ok(
        {
            "listening": store.list_sets("listening", kind="mock_test"),
            "reading": store.list_sets("reading"),
            "writing": store.list_sets("writing"),
            "speaking": store.list_sets("speaking"),
        }
    )


@router.post("/sessions")
async def create_session(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise bad_request("请求体应为合法 JSON。") from None
    sets = body.get("sets") if isinstance(body, dict) else None
    if not isinstance(sets, dict):
        raise bad_request("请选择四科的套题后再开始模考。")
    missing = [m for m in store.EXAM_MODULES if not isinstance(sets.get(m), str) or not sets[m].strip()]
    if missing:
        raise bad_request("还缺这几科的套题：" + "、".join(MODULE_LABEL_ZH[m] for m in missing) + "。")
    return ok(store.create_exam_session({m: sets[m].strip() for m in store.EXAM_MODULES}))


@router.get("/sessions")
def list_sessions(limit: int = Query(20, ge=1, le=50)) -> dict:
    return ok({"items": store.list_exam_sessions(limit)})


@router.get("/sessions/{exam_id}")
def get_session(exam_id: str) -> dict:
    session = store.get_exam_session(exam_id)
    if session is None:
        raise not_found("找不到这场模考，可能已经不在本机学习库里。")
    return ok(session)


@router.post("/sessions/{exam_id}/result")
async def record_result(exam_id: str, request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise bad_request("请求体应为合法 JSON。") from None
    module = body.get("module") if isinstance(body, dict) else None
    if module not in store.EXAM_MODULES:
        raise bad_request("科目只支持听力、阅读、写作、口语。")
    attempt_id = body.get("attempt_id")
    band = body.get("band")
    if not isinstance(attempt_id, str) or not attempt_id.strip():
        raise bad_request("缺少这一科的练习记录编号。")
    try:
        band_value = float(band)
    except (TypeError, ValueError):
        raise bad_request("这一科的 band 不是有效数字。") from None
    if band_value < 0 or band_value > 9:
        raise bad_request("band 应在 0–9 之间。")
    duration = body.get("duration_sec") or 0
    try:
        duration_value = float(duration)
    except (TypeError, ValueError):
        raise bad_request("用时不是有效数字。") from None

    session = store.get_exam_session(exam_id)
    if session is None:
        raise not_found("找不到这场模考，可能已经不在本机学习库里。")
    if module in session["results"]:
        raise ApiError(409, f"{MODULE_LABEL_ZH[module]}的成绩已经记过了，请勿重复提交。", "conflict")
    updated = store.record_exam_result(
        exam_id,
        module,
        attempt_id.strip(),
        band_value,
        duration_value,
        bool(body.get("approximate")),
    )
    return ok(updated)


@router.post("/sessions/{exam_id}/finish")
def finish(exam_id: str) -> dict:
    result: Optional[dict[str, Any]] = store.finish_exam(exam_id)
    if result is None:
        raise not_found("找不到这场模考，可能已经不在本机学习库里。")
    if "missing" in result:
        names = "、".join(MODULE_LABEL_ZH[m] for m in result["missing"])
        raise ApiError(409, f"还差 {names} 没有完成，四科齐了才能算总分。", "conflict")
    return ok(result)
