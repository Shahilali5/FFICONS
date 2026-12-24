#!/usr/bin/env python3
"""Auto-sync ItemID2 data, ShahGCreator index, missing PNG icons, and repo manifests."""

from __future__ import annotations

import concurrent.futures
import gzip
import json
import os
import struct
import sys
import urllib.error
import urllib.request
from pathlib import Path
from io import BytesIO

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
ITEMID2_DIR = DATA_DIR / "itemid2"
PNG_DIR = ROOT / "PNG"
PROFILE_ICONS_DIR = ROOT / "profile" / "icons"
CHARS_DIR = ROOT / "chars"
PRIME_DIR = ROOT / "prime"
FONTS_DIR = ROOT / "fonts"

ITEMID2_BASE = "https://raw.githubusercontent.com/0xMe/ItemID2/main/assets/data"
SHAH_MSGPACK_URL = "https://ff-item.pages.dev/data.msgpack.gz"
SHAH_ICON_BASE = "https://cdn.jsdelivr.net/gh/ShahGCreator/icon@main/PNG"
FF_RES_BASE = "https://raw.githubusercontent.com/0xme/ff-resources/refs/heads/main/pngs/300x300"
FF_OBB_BASE = "https://raw.githubusercontent.com/0xMe/ff-obb-pngs/refs/heads/main/SPRITES"

RETRY_FILE = ROOT / ".github" / "icon-retries.json"
USER_AGENT = "FFICONS-AutoUpdater/1.0 (+https://github.com/Shahilali5/FFICONS)"
MAX_NEW_IMAGES = int(os.environ.get("MAX_NEW_IMAGES", "500"))
WORKERS = int(os.environ.get("DOWNLOAD_WORKERS", "16"))


def fetch_bytes(url: str, timeout: int = 25) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                return resp.read()
    except (urllib.error.URLError, TimeoutError, OSError):
        return None
    return None


def decode_msgpack(buf: bytes):
    """Minimal pure-Python MessagePack decoder for ShahGCreator data.msgpack.gz."""
    pos = 0
    n = len(buf)

    def read_bytes(k: int) -> bytes:
        nonlocal pos
        if pos + k > n:
            raise ValueError("Unexpected EOF in msgpack")
        out = buf[pos : pos + k]
        pos += k
        return out

    def read_one():
        nonlocal pos
        b = read_bytes(1)[0]
        if b <= 0x7F:
            return b
        if b >= 0xE0:
            return b - 256
        if 0xA0 <= b <= 0xBF:
            return read_bytes(b & 0x1F).decode("utf-8", "replace")
        if 0x90 <= b <= 0x9F:
            return [read_one() for _ in range(b & 0x0F)]
        if 0x80 <= b <= 0x8F:
            return {read_one(): read_one() for _ in range(b & 0x0F)}

        if b == 0xC0:
            return None
        if b == 0xC2:
            return False
        if b == 0xC3:
            return True
        if b in (0xC4, 0xC5, 0xC6):
            ln = int.from_bytes(read_bytes(1 << (b - 0xC4)), "big")
            return read_bytes(ln)
        if b == 0xCA:
            return struct.unpack(">f", read_bytes(4))[0]
        if b == 0xCB:
            return struct.unpack(">d", read_bytes(8))[0]
        if b in (0xCC, 0xCD, 0xCE, 0xCF):
            return int.from_bytes(read_bytes(1 << (b - 0xCC)), "big", signed=False)
        if b in (0xD0, 0xD1, 0xD2, 0xD3):
            return int.from_bytes(read_bytes(1 << (b - 0xD0)), "big", signed=True)
        if b in (0xD9, 0xDA, 0xDB):
            ln = int.from_bytes(read_bytes(1 << (b - 0xD9)), "big")
            return read_bytes(ln).decode("utf-8", "replace")
        if b in (0xDC, 0xDD):
            ln = int.from_bytes(read_bytes(2 if b == 0xDC else 4), "big")
            return [read_one() for _ in range(ln)]
        if b in (0xDE, 0xDF):
            ln = int.from_bytes(read_bytes(2 if b == 0xDE else 4), "big")
            return {read_one(): read_one() for _ in range(ln)}
        raise ValueError(f"Unsupported msgpack byte: 0x{b:02x}")

    return read_one()


def sync_itemid2_files() -> None:
    ITEMID2_DIR.mkdir(parents=True, exist_ok=True)
    for name in ("itemData.json", "cdn.json", "pngs.json"):
        data = fetch_bytes(f"{ITEMID2_BASE}/{name}", timeout=45)
        if data:
            # Validate JSON before overwriting
            json.loads(data.decode("utf-8"))
            (ITEMID2_DIR / name).write_bytes(data)
            print(f"[sync] Updated data/itemid2/{name} ({len(data):,} bytes)")
        else:
            print(f"[warn] Failed to fetch {name}", file=sys.stderr)


def sync_shah_items() -> list[dict]:
    raw = fetch_bytes(SHAH_MSGPACK_URL, timeout=45)
    if not raw:
        print("[warn] Failed to fetch ShahGCreator msgpack", file=sys.stderr)
        existing = DATA_DIR / "shah_items.json"
        if existing.exists():
            return json.loads(existing.read_text("utf-8"))
        return []

    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    decoded = decode_msgpack(raw)
    if not isinstance(decoded, list):
        return []

    normalized = []
    for entry in decoded:
        if not isinstance(entry, dict) or entry.get("itemID") is None:
            continue
        item_type = str(entry.get("type") or "").strip().upper()
        normalized.append(
            {
                "icon": str(entry.get("icon") or ""),
                "itemID": str(entry["itemID"]),
                "description": str(entry.get("name") or ""),
                "description2": str(entry.get("description") or ""),
                "Rare": str(entry.get("Rare") or "NONE").upper(),
                "itemType": item_type if item_type else "NONE",
                "collectionType": "NONE",
                "tag": str(entry.get("tag") or ""),
            }
        )

    (DATA_DIR / "shah_items.json").write_text(
        json.dumps(normalized, separators=(",", ":"), ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"[sync] Updated data/shah_items.json ({len(normalized):,} items)")
    return normalized


def as_png(blob: bytes | None) -> bytes | None:
    """Some .png sources actually serve WebP or JPEG. Validate before publishing."""
    if not blob or len(blob) > 10_000_000:
        return None
    try:
        with Image.open(BytesIO(blob), formats=("PNG", "WEBP", "JPEG")) as image:
            if image.width * image.height > 4096 * 4096:
                return None
            image.load()
            if image.format == "PNG":
                return blob
            output = BytesIO()
            image.convert("RGBA").save(output, format="PNG")
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return None


def download_missing_pngs(shah_items: list[dict]) -> int:
    PNG_DIR.mkdir(parents=True, exist_ok=True)
    existing_ids = {p.stem for p in PNG_DIR.glob("*.png")}

    cdn_map: dict[str, str] = {}
    cdn_path = ITEMID2_DIR / "cdn.json"
    if cdn_path.exists():
        for obj in json.loads(cdn_path.read_text("utf-8")):
            if isinstance(obj, dict):
                cdn_map.update({str(k): str(v) for k, v in obj.items()})

    candidates: dict[str, str] = {}
    item_data_path = ITEMID2_DIR / "itemData.json"
    if item_data_path.exists():
        for item in json.loads(item_data_path.read_text("utf-8")):
            iid = str(item.get("itemID") or "").strip()
            if iid and iid not in existing_ids:
                candidates[iid] = str(item.get("icon") or "").strip()

    for item in shah_items:
        iid = str(item.get("itemID") or "").strip()
        if iid and iid not in existing_ids and not candidates.get(iid):
            candidates[iid] = str(item.get("icon") or "").strip()

    for iid in cdn_map:
        if iid not in existing_ids and iid not in candidates:
            candidates[iid] = ""

    # Prioritize new IDs. Put failed IDs behind untried ones so a bad batch
    # cannot permanently block the rest of the catalog.
    pending = {iid for iid in candidates if iid.isascii() and iid.isdigit()}
    previous = json.loads(RETRY_FILE.read_text()) if RETRY_FILE.exists() else []
    queue = sorted(pending.difference(previous), key=int, reverse=True)
    queue.extend(iid for iid in previous if iid in pending)
    batch = queue[:MAX_NEW_IMAGES] if MAX_NEW_IMAGES > 0 else queue
    missing = [(iid, candidates[iid]) for iid in batch]

    print(f"[icons] Existing: {len(existing_ids):,} | Queued this run: {len(missing):,}")
    if not missing:
        return 0

    def fetch_one(pair: tuple[str, str]) -> bool:
        iid, icon = pair
        urls = []
        if iid in cdn_map:
            urls.append(cdn_map[iid])
        urls.append(f"{SHAH_ICON_BASE}/{iid}.png")
        if icon:
            urls.append(f"{FF_RES_BASE}/{icon}.png")
            urls.append(f"{FF_OBB_BASE}/{icon}.png")

        for url in urls:
            blob = as_png(fetch_bytes(url, timeout=15))
            if blob:
                (PNG_DIR / f"{iid}.png").write_bytes(blob)
                return True
        return False

    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
        failed = [iid for iid, ok in zip(batch, pool.map(fetch_one, missing)) if not ok]
    saved = len(batch) - len(failed)
    remaining = queue[len(batch):] + failed
    RETRY_FILE.write_text(json.dumps(remaining, separators=(",", ":")) + "\n")
    print(f"[icons] Pending for future runs: {len(remaining):,}")
    print(f"[icons] Uploaded/saved {saved:,} new PNGs")
    return saved


def rebuild_manifests() -> None:
    png_ids = sorted(p.stem for p in PNG_DIR.glob("*.png")) if PNG_DIR.exists() else []
    profile_ids = (
        sorted(p.stem for p in PROFILE_ICONS_DIR.glob("*.png"))
        if PROFILE_ICONS_DIR.exists()
        else []
    )
    chars = sorted(p.stem for p in CHARS_DIR.glob("*.png")) if CHARS_DIR.exists() else []
    primes = sorted(p.name for p in PRIME_DIR.glob("*.png")) if PRIME_DIR.exists() else []
    fonts = sorted(p.name for p in FONTS_DIR.glob("*.ttf")) if FONTS_DIR.exists() else []

    (DATA_DIR / "png_ids.json").write_text(
        json.dumps(png_ids, separators=(",", ":")), encoding="utf-8"
    )
    (DATA_DIR / "profile_ids.json").write_text(
        json.dumps(profile_ids, separators=(",", ":")), encoding="utf-8"
    )
    manifest = {
        "counts": {
            "pngs": len(png_ids),
            "profiles": len(profile_ids),
            "chars": len(chars),
            "primes": len(primes),
            "fonts": len(fonts),
        },
        "chars": chars,
        "primes": primes,
        "fonts": fonts,
    }
    (DATA_DIR / "manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    print("[manifest] Rebuilt:", manifest["counts"])


def main() -> None:
    index = DATA_DIR / "png_ids.json"
    if index.exists() and not set(json.loads(index.read_text())).issubset(p.stem for p in PNG_DIR.glob("*.png")):
        raise RuntimeError("Run in a full checkout with PNG/ available to rebuild the manifest.")
    sync_itemid2_files()
    shah_items = sync_shah_items()
    download_missing_pngs(shah_items)
    rebuild_manifests()


if __name__ == "__main__":
    main()
