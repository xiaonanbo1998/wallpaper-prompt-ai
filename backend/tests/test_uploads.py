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


def test_upload_reference_skips_analysis(tmp_path, monkeypatch):
    """purpose=reference 跳过分析：无 vision key 也能降级重传成功。"""
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    monkeypatch.setattr("app.api.uploads._settings", None)
    called = {"n": 0}

    def boom(path, llm):
        called["n"] += 1
        raise RuntimeError("should not be called")

    monkeypatch.setattr("app.api.uploads.analyze_image", boom)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", make_png(), "image/png")},
                       data={"purpose": "reference"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["analysis"] is None
    assert called["n"] == 0
    assert (tmp_path / f"{body['image_id']}.webp").exists()


def test_upload_basis_also_analyzed(tmp_path, monkeypatch):
    """spec：basis 也跑视觉分析，返回 description 但不下发 suggested_config。"""
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr("app.api.uploads._settings", None)
    monkeypatch.setattr("app.api.uploads.analyze_image",
                        lambda path, llm: ImageAnalysis(description="人物立绘",
                                                        suggested_config=ImageConfig()))
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", make_png(), "image/png")},
                       data={"purpose": "basis"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["analysis"]["description"] == "人物立绘"
    assert "suggested_config" not in body["analysis"]


def test_upload_corrupt_body_returns_422(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    monkeypatch.setattr("app.api.uploads._settings", None)
    client = TestClient(app)
    # 允许的 content_type，但内容是损坏数据 → PIL 解析失败
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", b"this is not a png", "image/png")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 422
    assert "图片无法解析" in resp.json()["detail"]


def test_upload_analyze_failure_returns_503_but_cleans_up(tmp_path, monkeypatch):
    monkeypatch.setenv("UPLOADS_DIR", str(tmp_path))
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr("app.api.uploads._settings", None)

    def boom(path, llm):
        raise RuntimeError("vision api down")

    monkeypatch.setattr("app.api.uploads.analyze_image", boom)
    client = TestClient(app)
    resp = client.post("/api/uploads",
                       files={"file": ("x.png", make_png(), "image/png")},
                       data={"purpose": "analyze"})
    assert resp.status_code == 503
    assert "图片分析不可用" in resp.json()["detail"]
    # 文件已落盘，且清理检查点在 finally 中跑过而未报错
    leftovers = list(tmp_path.glob("*.webp"))
    assert len(leftovers) == 1
