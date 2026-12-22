"""Small helpers shared by the data scripts."""
import json
import math
import os
from datetime import datetime, timezone

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public", "data")


def clean(x, nd=4):
    """A rounded float, or None for anything that isn't a finite number."""
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return round(x, nd) if math.isfinite(x) else None


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def save(name, data):
    """Write public/data/<name> in one step, so a crash can't leave half a file."""
    os.makedirs(DATA_DIR, exist_ok=True)
    path = os.path.join(DATA_DIR, name)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"), allow_nan=False)
    os.replace(path + ".tmp", path)
    print(f"Saved {name} ({os.path.getsize(path) / 1024:.0f} KB)")
