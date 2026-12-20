#!/usr/bin/env python3
"""Copy every photo the site uses from Wix into Cloudinary (one-time, safe to re-run).

Needs CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the environment (GitHub Actions secrets). Cloudinary fetches each original straight from Wix, so nothing
is downloaded here. Photos already in Cloudinary are left as they are.
"""
import hashlib, json, os, sys, time, urllib.error, urllib.parse, urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import build  # noqa: E402

CLOUD = os.environ.get("CLOUDINARY_CLOUD") or build.CLOUDINARY_DEFAULT_CLOUD
KEY = os.environ["CLOUDINARY_API_KEY"].strip()
SECRET = os.environ["CLOUDINARY_API_SECRET"].strip()

build.CLOUDINARY_CLOUD = ""  # build with Wix URLs, just to collect the ids in use
build.main()
ids = sorted(build.USED_IMAGES)
print(f"{len(ids)} photos to copy into cloud '{CLOUD}', folder '{build.CLOUDINARY_FOLDER}'")

def upload(i):
    params = {"public_id": build.public_id(i), "overwrite": "false", "timestamp": str(int(time.time()))}
    to_sign = "&".join(f"{k}={params[k]}" for k in sorted(params)) + SECRET
    params.update(file=build.WIX + i, api_key=KEY, signature=hashlib.sha1(to_sign.encode()).hexdigest())
    req = urllib.request.Request(f"https://api.cloudinary.com/v1_1/{CLOUD}/image/upload",
                                 data=urllib.parse.urlencode(params).encode())
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)

failed = []
for n, i in enumerate(ids, 1):
    for attempt in range(3):
        try:
            res = upload(i)
            print(f"{n:3}/{len(ids)} ok   {res['public_id']}  {res.get('width')}x{res.get('height')}")
            break
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:200]
        except Exception as e:  # network hiccup
            msg = str(e)
        time.sleep(3 * (attempt + 1))
    else:
        print(f"{n:3}/{len(ids)} FAIL {i}: {msg}")
        failed.append(i)

print(f"done: {len(ids) - len(failed)} copied, {len(failed)} failed")
sys.exit(1 if failed else 0)
