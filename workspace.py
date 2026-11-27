"""Durable workspace storage for this local installation."""
import json
import os
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

class Workspace:
    def __init__(self,path: Path):
        self.path=path
        self.lock=Lock()

    def _read(self) -> dict | None:
        return json.loads(self.path.read_text(encoding="utf-8")) if self.path.exists() else None

    def read(self) -> dict | None:
        with self.lock:
            return self._read()

    def save(self,draft: dict) -> dict:
        if draft.get("version")!=3 or not isinstance(draft.get("savedAt"),int):
            raise ValueError("Invalid workspace version or timestamp.")
        if not isinstance(draft.get("config"),dict) or not isinstance(draft.get("inputs"),dict) or not isinstance(draft.get("scenarios"),list):
            raise ValueError("Workspace needs model settings, observations and scenarios.")
        content=json.dumps(draft,ensure_ascii=False,separators=(",",":"),allow_nan=False)
        if len(content.encode("utf-8"))>12_000_000:
            raise ValueError("Workspace exceeds the 12 MB save limit.")
        with self.lock:
            current=self._read()
            if current and current["savedAt"]>draft["savedAt"]:
                return {"savedAt":current["savedAt"],"accepted":False}
            self.path.parent.mkdir(parents=True,exist_ok=True)
            with NamedTemporaryFile(mode="w",encoding="utf-8",dir=self.path.parent,delete=False) as f:
                pending=Path(f.name)
                try:
                    f.write(content)
                    f.flush()
                    os.fsync(f.fileno())
                except BaseException:
                    f.close()
                    pending.unlink(missing_ok=True)
                    raise
            try:
                pending.replace(self.path)
            finally:
                pending.unlink(missing_ok=True)
        return {"savedAt":draft["savedAt"],"accepted":True}

