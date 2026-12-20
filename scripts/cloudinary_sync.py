#!/usr/bin/env python3
"""Copy every photo the site uses from Wix into Cloudinary (one-time, safe to re-run).

Needs CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the environment (GitHub Actions secrets). Cloudinary fetches each original straight from Wix, so nothing
is downloaded here. Photos already in Cloudinary are left as they are.
"""
import hashlib, json, os, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import build  # noqa: E402

CLOUD = os.environ.get("CLOUDINARY_CLOUD") or build.CLOUDINARY_DEFAULT_CLOUD
KEY = os.environ["CLOUDINARY_API_KEY"].strip()
SECRET = os.environ["CLOUDINARY_API_SECRET"].strip()

build.CLOUDINARY_CLOUD = ""  # build with Wix URLs, just to collect the ids in use
build.main()
ids = sorted(build.USED_IMAGES)
print(f"{len(ids)} photos to copy into cloud '{CLOUD}', folder '{build.CLOUDINARY_FOLDER}'")

def source(i):
    """Wix copy capped at 2560 px on the long side: full-size originals can exceed Cloudinary's
    10 MB free-plan limit, and 2560 px is more than the site ever shows (max 1800)."""
    ext = i.rsplit(".", 1)[-1].lower()
    ext = "jpg" if ext in ("jpeg", "jpg", "avif", "webp") else ext
    return f"{build.WIX}{i}/v1/fit/w_2560,h_2560,q_90/photo.{ext}"

def upload(i):
    params = {"public_id": build.public_id(i), "overwrite": "false", "timestamp": str(int(time.time()))}
    to_sign = "&".join(f"{k}={params[k]}" for k in sorted(params)) + SECRET
    params.update(file=source(i), api_key=KEY, signature=hashlib.sha1(to_sign.encode()).hexdigest())
    req = urllib.request.Request(f"https://api.cloudinary.com/v1_1/{CLOUD}/image/upload",
                                 data=urllib.parse.urlencode(params).encode())
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)

def copy(i):
    msg = ""
    for attempt in range(3):
        try:
            res = upload(i)
            return i, None, f"{res.get('width')}x{res.get('height')}"
        except urllib.error.HTTPError as e:
            msg = f"HTTP {e.code}: " + e.read().decode(errors="replace")[:200]
            if e.code in (400, 401, 403):
                break  # retrying won't help
        except Exception as e:  # network hiccup or timeout
            msg = str(e)[:200]
        time.sleep(3 * (attempt + 1))
    return i, msg, None

with ThreadPoolExecutor(max_workers=8) as pool:
    results = list(pool.map(copy, ids))

failed = [(i, m) for i, m, _ in results if m]
for i, err, size in results:
    if not err:
        print(f"ok   {build.public_id(i)}  {size}")
for i, m in failed:
    print(f"FAIL {i}: {m}")
    print(f"::warning title=Not copied::{i}: {m}")  # shows on the run page and through the API

summary = f"Copied {len(ids) - len(failed)} of {len(ids)} photos to Cloudinary; {len(failed)} failed."
print(summary)
with open(os.environ.get("GITHUB_STEP_SUMMARY", os.devnull), "a") as f:
    f.write(summary + "\n\n" + "".join(f"- `{i}`: {m}\n" for i, m in failed))
if failed:
    print(f"::error title=Cloudinary copy::{summary} First error: {failed[0][1]}")
sys.exit(1 if failed else 0)
