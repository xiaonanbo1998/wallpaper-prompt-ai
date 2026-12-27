import uuid
from io import BytesIO

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

from app.config import get_settings
from app.services.cleanup import cleanup_uploads
from app.services.image_analysis import ImageAnalysis, analyze_image

router = APIRouter(prefix="/api")

MAX_UPLOAD = 10 * 1024 * 1024
ALLOWED = {"image/png", "image/jpeg", "image/webp"}
MAX_SIDE = 1568
_settings = None  # 测试可重置


def _cfg():
    global _settings
    if _settings is None:
        _settings = get_settings()
    return _settings


def _compress_to_webp(data: bytes, out_path):
    img = Image.open(BytesIO(data))
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    img.save(out_path, "WEBP", quality=85)


@router.post("/uploads")
async def upload_image(file: UploadFile = File(...), purpose: str = Form("analyze")):
    if file.content_type not in ALLOWED:
        raise HTTPException(422, f"仅支持 {sorted(ALLOWED)}，收到 {file.content_type}")
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(422, "文件超过 10MB 限制")
    cfg = _cfg()
    cfg.uploads_dir.mkdir(parents=True, exist_ok=True)
    image_id = uuid.uuid4().hex
    out_path = cfg.uploads_dir / f"{image_id}.webp"
    _compress_to_webp(data, out_path)

    if purpose == "analyze":
        from app.llm.registry import get_llm, pick_model
        llm = get_llm(pick_model(needs_vision=True))
        result = analyze_image(out_path, llm)
        analysis = result.model_dump()
    else:
        analysis = None

    # 上传成功后的 3GB 上限检查点
    cleanup_uploads(cfg.uploads_dir, cfg.uploads_ttl_days, cfg.uploads_max_bytes)

    return {"image_id": image_id, "url": f"/api/uploads/{image_id}", "analysis": analysis}


@router.get("/uploads/{image_id}")
def get_image(image_id: str):
    path = _cfg().uploads_dir / f"{image_id}.webp"
    if not path.exists():
        raise HTTPException(404, "图片不存在或已清理")
    return FileResponse(path, media_type="image/webp")
