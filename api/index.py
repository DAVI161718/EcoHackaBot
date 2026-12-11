"""Entrypoint serverless para Vercel Python (@vercel/python)."""
from __future__ import annotations

from pathlib import Path
import sys
from urllib.parse import parse_qsl, urlencode

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app, load_demo_dataset_if_needed  # noqa: E402


class VercelPathRewriteMiddleware:
    """Restaura la ruta original `/api/...` reescrita por Vercel hacia `/api/index.py`."""

    def __init__(self, asgi_app):
        self.app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http":
            raw_qs = scope.get("query_string", b"").decode("latin-1")
            if "__vercel_path=" in raw_qs:
                params = parse_qsl(raw_qs, keep_blank_values=True)
                restored_path = None
                remaining: list[tuple[str, str]] = []
                for key, value in params:
                    if key == "__vercel_path" and restored_path is None:
                        restored_path = value if value.startswith("/") else f"/{value}"
                    else:
                        remaining.append((key, value))
                if restored_path is not None:
                    scope = dict(scope)
                    scope["path"] = restored_path
                    scope["raw_path"] = restored_path.encode("utf-8")
                    scope["query_string"] = urlencode(remaining, doseq=True).encode("utf-8")
        await self.app(scope, receive, send)


if app.middleware_stack is None and not any(
    m.cls is VercelPathRewriteMiddleware for m in app.user_middleware
):
    app.add_middleware(VercelPathRewriteMiddleware)
load_demo_dataset_if_needed(force=False)
