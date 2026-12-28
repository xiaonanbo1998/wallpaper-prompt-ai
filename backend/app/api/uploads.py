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
    try:
        _compress_to_webp(data, out_path)
    except Exception:  # noqa: BLE001 PIL 对损坏图片抛 UnidentifiedImageError/OSError
        raise HTTPException(422, "图片无法解析") from None

    if purpose == "reference":
        # 降级链用途：跳过分析直接返回 id，无 vision key 也可用
        try:
            return {"image_id": image_id, "url": f"/api/uploads/{image_id}", "analysis": None}
        finally:
            cleanup_uploads(cfg.uploads_dir, cfg.uploads_ttl_days, cfg.uploads_max_bytes)

    try:
        # spec：basis 也做视觉分析（返回 description 供参数参考），仅不下发 suggested_config
        from app.llm.registry import NoSuitableModel, get_llm, pick_vision_model
        try:
            llm = get_llm(pick_vision_model())
            result = analyze_image(out_path, llm)
            analysis = result.model_dump()
            if purpose != "analyze":
                analysis.pop("suggested_config", None)
        except NoSuitableModel as e:
            raise HTTPException(503, f"图片分析不可用：{e}") from None
        except Exception as e:  # noqa: BLE001 分析失败不应导致上传失败，但需提示
            raise HTTPException(503, f"图片分析不可用：{e}") from None

        return {"image_id": image_id, "url": f"/api/uploads/{image_id}", "analysis": analysis}
    finally:
        # 上传成功后的 3GB 上限检查点（分析失败也应触发清理）
        cleanup_uploads(cfg.uploads_dir, cfg.uploads_ttl_days, cfg.uploads_max_bytes)


@router.get("/uploads/{image_id}")
def get_image(image_id: str):
    path = _cfg().uploads_dir / f"{image_id}.webp"
    if not path.exists():
        raise HTTPException(404, "图片不存在或已清理")
    return FileResponse(path, media_type="image/webp")
