#!/usr/bin/env python3
"""
Studio Asset Pipeline v4 — Content-Addressable SHA-256 Render Cache

Hashes pipeline code version, global config, faction spec, asset spec,
referenced material files, and optional custom `.glb` override so editing a
single asset or material only re-renders what actually changed.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any, Dict, Iterable, List

ROOT = Path(__file__).resolve().parents[1]
CACHE_DIR = ROOT / "art_cache" / "v4_renders"
MAT_DIR = ROOT / "art_src" / "materials"

CACHE_SCHEMA_VERSION = "v4.2.0"


def _hash_file(h: "hashlib._Hash", path: Path) -> None:
    if not path.exists():
        h.update(f"MISSING:{path.name}".encode("utf-8"))
        return
    h.update(str(path.name).encode("utf-8"))
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)


def compute_asset_hash(
    kind: str,
    cfg: Dict[str, Any],
    faction_spec: Dict[str, Any],
    asset_spec: Dict[str, Any],
    extra_files: Iterable[Path] = (),
) -> str:
    h = hashlib.sha256()
    h.update(CACHE_SCHEMA_VERSION.encode("utf-8"))
    h.update(kind.encode("utf-8"))
    h.update(json.dumps(cfg, sort_keys=True).encode("utf-8"))
    h.update(json.dumps(faction_spec, sort_keys=True).encode("utf-8"))
    h.update(json.dumps(asset_spec, sort_keys=True).encode("utf-8"))

    # Hash referenced material textures
    for mat_name in sorted(set(faction_spec.get("materials", {}).values())):
        mdir = MAT_DIR / mat_name
        for fn in ("albedo.png", "normal.png", "roughness.png"):
            _hash_file(h, mdir / fn)

    # Hash optional custom .glb override if present
    custom_rel = asset_spec.get("customMesh") or f"art_src/meshes/{asset_spec['faction']}/{asset_spec['id']}.glb"
    glb_path = ROOT / custom_rel
    if glb_path.exists():
        _hash_file(h, glb_path)

    for ef in extra_files:
        _hash_file(h, ef)

    return h.hexdigest()[:20]


def get_asset_cache_dir(kind: str, faction: str, asset_id: str) -> Path:
    return CACHE_DIR / kind / faction / asset_id


def is_cache_hit(cache_dir: Path, digest: str) -> bool:
    stamp = cache_dir / "cache_hash.txt"
    meta = cache_dir / "metadata.json"
    if not stamp.exists() or not meta.exists():
        return False
    return stamp.read_text(encoding="utf-8").strip() == digest


def write_cache_stamp(cache_dir: Path, digest: str) -> None:
    cache_dir.mkdir(parents=True, exist_ok=True)
    (cache_dir / "cache_hash.txt").write_text(digest, encoding="utf-8")


def list_cache_files(cache_dir: Path) -> List[Path]:
    return sorted(p for p in cache_dir.iterdir() if p.is_file())
