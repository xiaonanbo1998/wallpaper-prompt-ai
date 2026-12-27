import time
from pathlib import Path

TTL_SECONDS_PER_DAY = 24 * 3600


def cleanup_uploads(directory: Path, ttl_days: int, max_bytes: int,
                    now: float | None = None) -> int:
    if not directory.exists():
        return 0
    now = now or time.time()
    files = sorted(directory.iterdir(), key=lambda p: p.stat().st_mtime)
    deleted = 0
    ttl = ttl_days * TTL_SECONDS_PER_DAY
    for f in list(files):
        if now - f.stat().st_mtime > ttl:
            f.unlink()
            files.remove(f)
            deleted += 1
    total = sum(f.stat().st_size for f in files)
    for f in list(files):  # mtime 升序 = 最旧优先
        if total < max_bytes:
            break
        total -= f.stat().st_size
        f.unlink()
        files.remove(f)
        deleted += 1
    return deleted
