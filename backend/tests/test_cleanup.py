import os
import time

from app.services.cleanup import cleanup_uploads


def make_file(path, age_seconds, size=100):
    path.write_bytes(b"x" * size)
    old = time.time() - age_seconds
    os.utime(path, (old, old))


def test_ttl_cleanup(tmp_path):
    make_file(tmp_path / "old.webp", age_seconds=8 * 24 * 3600)
    make_file(tmp_path / "new.webp", age_seconds=3600)
    deleted = cleanup_uploads(tmp_path, ttl_days=7, max_bytes=3 * 1024**3)
    assert deleted == 1
    assert (tmp_path / "new.webp").exists()
    assert not (tmp_path / "old.webp").exists()


def test_size_cap_deletes_oldest(tmp_path):
    # 上限 300 字节，放 3 个各 100 字节、修改时间递增的文件
    for i, name in enumerate(["a.webp", "b.webp", "c.webp"]):
        make_file(tmp_path / name, age_seconds=(3 - i) * 1000)
    deleted = cleanup_uploads(tmp_path, ttl_days=7, max_bytes=300)
    assert deleted >= 1
    assert not (tmp_path / "a.webp").exists()  # 最旧的先删
