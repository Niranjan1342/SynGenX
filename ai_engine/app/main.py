import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.settings import settings

logger = logging.getLogger("syngenx.ai_engine")


def create_app() -> FastAPI:
    app = FastAPI(title=settings.app_name)
    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()] or ["http://localhost:5173"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_context_middleware(request: Request, call_next):
        req_id = request.headers.get("x-request-id") or uuid.uuid4().hex
        request.state.request_id = req_id
        started = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
        response.headers["x-request-id"] = req_id
        logger.info("%s %s -> %s (%.1fms) [req=%s]", request.method, request.url.path, response.status_code, elapsed_ms, req_id)
        return response

    app.include_router(api_router)
    return app


app = create_app()
