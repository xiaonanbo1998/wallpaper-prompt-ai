from fastapi import APIRouter

from app.llm.registry import MODEL_REGISTRY, model_available

router = APIRouter(prefix="/api")


@router.get("/models")
def list_models():
    return [{"name": m.name, "provider": m.provider, "vision": m.vision,
             "available": model_available(m)} for m in MODEL_REGISTRY.values()]
