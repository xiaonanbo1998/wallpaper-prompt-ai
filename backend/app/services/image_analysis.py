import base64

from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel

from app.schemas.image_config import ImageConfig

ANALYSIS_SYSTEM = (
    "你是壁纸参数分析师。分析用户上传的图片，输出 description（60字以内的画面描述）"
    "与 suggested_config（推断的壁纸参数，无法推断的字段留空字符串）。"
)


class ImageAnalysis(BaseModel):
    description: str
    suggested_config: ImageConfig


def analyze_image(image_path, llm) -> ImageAnalysis:
    b64 = base64.b64encode(image_path.read_bytes()).decode()
    result = llm.with_structured_output(ImageAnalysis).invoke([
        SystemMessage(content=ANALYSIS_SYSTEM),
        HumanMessage(content=[{"type": "image_url", "image_url": {"url": f"data:image/webp;base64,{b64}"}}],
                     ),
    ])
    return result
