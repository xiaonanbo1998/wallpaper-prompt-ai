import io

from fastapi.testclient import TestClient
from PIL import Image

from app.main import app
from app.schemas.image_config import ImageConfig
from app.services.image_analysis import ImageAnalysis


def make_png(size=(100, 100)):
    buf = io.BytesIO()
    Image.new("RGB", size, "blue").save(buf, format="PNG")
    return buf.getvalue()


def test_upload_rejects_bad_type(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    from app.config import get_settings
    monkeypatch.setattr("app.api.uploads._settings", None)  # 强制重读
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.txt", b"notanimage", "text/plain")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 422


def test_upload_ok(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    # analyze_image 已被 mock，不会真正调用 LLM；此处仅为让 ChatOpenAI 可构造
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr("app.api.uploads._settings", None)
    monkeypatch.setattr("app.api.uploads.analyze_image",
                        lambda path, llm: ImageAnalysis(description="夜景",
                                                        suggested_config=ImageConfig()))
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", make_png(), "image/png")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["analysis"]["description"] == "夜景"
    assert (tmp_path / f"{body['image_id']}.webp").exists()
