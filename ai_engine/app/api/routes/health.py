from fastapi import APIRouter

from app.core.settings import settings

router = APIRouter()


@router.get("/health")
def health():
    return {"ok": True, "service": settings.app_name}

