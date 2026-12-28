import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.llm.registry import build_chat_model
from app.services.secrets import KNOWN_PROVIDERS, all_keys, delete_key, set_key

router = APIRouter(prefix="/api/settings")

VERIFY_MODEL = {"openai": "gpt-4o-mini", "deepseek": "deepseek-chat",
                "dashscope": "qwen-plus", "ark": "doubao-seed-2-1-turbo-260628",
                "ark_coding": "ark-code-latest"}
VERIFY_TIMEOUT = 10  # 秒，测试可覆盖


class KeyIn(BaseModel):
    provider: str
    key: str


def _friendly_error(e: Exception) -> str:
    text = str(e)
    status = getattr(e, "status_code", None)
    if status == 401 or "401" in text or "authentication" in text.lower():
        return "key 无效，请检查后重试"
    if "ModelNotOpen" in text or "not activated the model" in text:
        return "key 有效，但该模型未在火山方舟控制台开通，请开通后重试"
    if "UnsupportedModel" in text:
        return ("key 有效，但该模型不支持 Coding Plan，"
                "请在方舟控制台切换支持的模型或改用模型 ID")
    if isinstance(e, asyncio.TimeoutError):
        return "网络超时，请检查网络后重试"
    return f"验证失败：{text[:200]}"


@router.get("/keys")
def get_keys():
    keys = all_keys()
    return [{"provider": p, "configured": p in keys, "key": keys.get(p)}
            for p in KNOWN_PROVIDERS]


@router.post("/keys")
async def save_key(body: KeyIn):
    if body.provider not in KNOWN_PROVIDERS:
        raise HTTPException(404, f"未知 provider: {body.provider}")
    if not body.key.strip():
        raise HTTPException(400, "key 不能为空")
    try:
        # 构造也放进 try：provider/model 组合异常时同样返回友好 400
        model = build_chat_model(
            body.provider, body.key.strip(), VERIFY_MODEL[body.provider]
        )
        await asyncio.wait_for(model.bind(max_tokens=1).ainvoke("hi"),
                               timeout=VERIFY_TIMEOUT)
    except Exception as e:  # noqa: BLE001 统一友好错误
        raise HTTPException(400, _friendly_error(e))
    set_key(body.provider, body.key.strip())
    return {"ok": True}


@router.delete("/keys/{provider}")
def remove_key(provider: str):
    if provider not in KNOWN_PROVIDERS:
        raise HTTPException(404, f"未知 provider: {provider}")
    delete_key(provider)
    return {"ok": True}
