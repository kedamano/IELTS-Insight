"""API 聚合（契约 §6：`api_router = APIRouter(prefix="/api")`）。

四科模块（speaking/listening/reading/writing）已由 Wave 2 交付并在下方注册。
`api/content.py`（§1 行 40–41 `/content/generate`、`/content/jobs/{id}`）由 Wave 8 转正注册
（管线见 `services/content_gen.py` 与契约 §17）。
"""

from __future__ import annotations

from fastapi import APIRouter

from app.api import (
    attempts,
    backup,
    content,
    data,
    diagnostics,
    drafts,
    exam,
    health,
    jobs,
    listening,
    media,
    plan,
    progress,
    reading,
    review,
    settings,
    speaking,
    sparring,
    vocab,
    writing,
)

api_router = APIRouter(prefix="/api")

api_router.include_router(health.router)
api_router.include_router(settings.router)
api_router.include_router(attempts.router)
api_router.include_router(jobs.router)
api_router.include_router(progress.router)
api_router.include_router(plan.router)
api_router.include_router(review.router)
api_router.include_router(vocab.router)
api_router.include_router(backup.router)
api_router.include_router(drafts.router)
api_router.include_router(media.router)
api_router.include_router(speaking.router)
# 1 对 1 口语陪练（契约 §16）：与口语同屏，但话题、会话、评分各走各的路由前缀。
api_router.include_router(sparring.router)
api_router.include_router(listening.router)
api_router.include_router(reading.router)
api_router.include_router(writing.router)
# 题库生成（契约 §17）：产物落用户数据目录，装载在下次启动。
api_router.include_router(content.router)
# 结构化诊断事件（契约 §18.1）：不读日志文件，只读内存里那份额外记录的 UI 安全事件。
api_router.include_router(diagnostics.router)
# 可移植 JSON 导出/导入（契约 §18.2）：与 SQLite 快照互补，换机可迁移。
api_router.include_router(data.router)
# 全科模考（契约 §20）：编排四科 attempt，不新增导航项。
api_router.include_router(exam.router)

__all__ = ["api_router"]
