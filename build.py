#!/usr/bin/env python3
"""Builds the static Madras Terrace site into ./public from ./content.
Same URLs as the old Wix site. Run: python3 build.py
"""
import html, os, re, shutil, datetime, json, urllib.parse

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("OUT_DIR") or os.path.join(ROOT, "public")
SITE = "https://www.madrasterrace.com"
YEAR = max(2027, datetime.date.today().year)  # footer; 2027 set a day early (Sudhee, 2026-12-31)
STAGING = os.environ.get("STAGING") == "1"  # noindex copy for review
WIX = "https://static.wixstatic.com/media/"
# Photos: copied once from Wix into Cloudinary (scripts/cloudinary_sync.py), then served from there.
CLOUDINARY_DEFAULT_CLOUD = "dwewpcupp"  # Madras Terrace's Cloudinary account (not secret)
# Set USE_CLOUDINARY = True once scripts/cloudinary_sync.py has copied the photos.
USE_CLOUDINARY = True
CLOUDINARY_CLOUD = os.environ.get("CLOUDINARY_CLOUD", CLOUDINARY_DEFAULT_CLOUD if USE_CLOUDINARY else "")
CLOUDINARY_FOLDER = "madrasterrace"
FAVICON_ID = "02ac2d_63983d7923554f189aa5b96f5a18b6a1~mv2.png"
USED_IMAGES = set()  # every Wix media id the site uses (read by the Cloudinary sync script)

# ------------------------------------------------------------------ helpers
def esc(s):
    return html.escape(s, quote=True)

def public_id(i):
    """Cloudinary public id for a Wix media id: folder + id without extension, ~ and . made safe."""
    return CLOUDINARY_FOLDER + "/" + re.sub(r"[^A-Za-z0-9_-]", "_", i.rsplit(".", 1)[0])

# Photos stored in static/img as <name>-<width>.jpg (not on Wix). Use them as "local:<name>".
LOCAL = {"green-architecture": (1536, 1024), "human-satisfaction": (1688, 932), "eco-friendly-house": (2448, 3264),
         "skylit-interior": (2000, 1360), "courtyard-house": (1088, 1300),
         "beams-and-swing": (1070, 1290), "ceiling-beams": (1050, 450)}  # courtyard-house, beams-and-swing, ceiling-beams: 480 and 800 only, so ask for w <= 800
LOCAL_WIDTHS = (480, 800, 1200)
LOCAL["brick-house"] = (1572, 816)
LOCAL_EXTRA = {"brick-house": (1570,)}  # extra sizes for photos shown across the full page

def local_widths(i):
    return LOCAL_WIDTHS + LOCAL_EXTRA.get(i[6:], ())

def img(i, w=900, square=False):
    """Photo URL at width w. i is a Wix media id (e.g. 02ac2d_xxx~mv2.jpg) or local:<name>."""
    if i.startswith("local:"):
        x = next((x for x in local_widths(i) if x >= w), local_widths(i)[-1])
        return f"/img/{i[6:]}-{x}.jpg"
    USED_IMAGES.add(i)
    if CLOUDINARY_CLOUD:
        crop = f"c_fill,w_{w},h_{w}" if square else f"c_limit,w_{w}"
        return f"https://res.cloudinary.com/{CLOUDINARY_CLOUD}/image/upload/f_auto,q_auto,{crop}/{public_id(i)}"
    if square:
        return f"{WIX}{i}/v1/fill/w_{w},h_{w}/favicon.png"
    ext = i.rsplit(".", 1)[-1].lower()
    return f"{WIX}{i}/v1/fit/w_{w},h_{w*2},q_85/photo.{ext}"

def dims(i):
    """Original pixel size when the Wix media id carries it (..._d_2569_1600_...), else None."""
    if i.startswith("local:"):
        return LOCAL[i[6:]]
    m = re.search(r"_d_(\d+)_(\d+)_", i)
    return (int(m.group(1)), int(m.group(2))) if m else None

def abs_url(u):
    return SITE + u if u.startswith("/") else u

def pic(i, w, alt="", sizes="100vw", lazy=True, cls=""):
    """<img> with a srcset so phones download a smaller copy from Wix, plus width/height
    (when known) so the page doesn't jump while photos load."""
    steps = sorted({x for x in (360, 540, 720, 960, 1200, 1600) if x < w} | {w})
    if i.startswith("local:"):
        top = next((x for x in local_widths(i) if x >= w), local_widths(i)[-1])
        steps = [x for x in local_widths(i) if x <= top]
    srcset = ", ".join(f"{img(i, x)} {x}w" for x in steps)
    wh = ""
    d = dims(i)
    if d:
        wh = f' width="{w}" height="{round(w * d[1] / d[0])}"'
    return (f'<img src="{img(i, w)}" srcset="{srcset}" sizes="{sizes}" alt="{esc(alt)}"{wh}'
            + (' loading="lazy" decoding="async"' if lazy else ' fetchpriority="high"')
            + (f' class="{cls}"' if cls else "") + ">")

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

def fmt_date(iso):
    d = datetime.date.fromisoformat(iso)
    return d.strftime("%b ") + str(d.day) + d.strftime(", %Y")

def inline(t):
    t = esc(t)
    t = t.replace("&lt;br&gt;", "<br>")
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)
    t = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', t)
    t = re.sub(r'(?<!["=>/])(https?://[^\s<)]+[^\s<).,;])', r'<a href="\1" rel="noopener">\1</a>', t)
    return t

def plain(t):
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", t)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)
    t = re.sub(r"[*_`]", "", t).replace("<br>", " ")
    return re.sub(r"\s+", " ", t).strip()

# ------------------------------------------------------------------ content
def parse_post(path):
    raw = open(path, encoding="utf-8").read()
    m = re.match(r"---\n(.*?)\n---\n(.*)", raw, re.S)
    meta = {}
    for line in m.group(1).splitlines():
        k, _, v = line.partition(":")
        meta[k.strip()] = v.strip()
    meta["slug"] = os.path.basename(path)[:-3]
    meta["tags"] = [x.strip() for x in meta.get("tags", "").split(",") if x.strip()]
    meta["cats"] = [x.strip() for x in meta.get("cats", "").split(",") if x.strip()]
    meta["body"] = m.group(2).strip("\n")
    return meta

def render_body(md):
    out, lines, i = [], md.split("\n"), 0
    para = []

    def flush():
        if para:
            out.append("<p>" + inline(" ".join(para) if False else "\n".join(para).replace("\n", "<br>") if False else " ".join(para)) + "</p>")
            para.clear()

    while i < len(lines):
        ln = lines[i]
        s = ln.strip()
        if not s:
            flush(); i += 1; continue
        if s.startswith("{{gallery}}"):
            flush(); items = []
            i += 1
            while not lines[i].strip().startswith("{{/gallery}}"):
                m = re.match(r"!\[(.*?)\]\((.+?)\)", lines[i].strip())
                if m: items.append((m.group(1), m.group(2)))
                i += 1
            out.append('<div class="gallery">' + "".join(
                f'<a href="{img(b,1600)}">{pic(b,640,a,"(max-width:760px) 100vw, 340px")}</a>' for a, b in items) + "</div>")
            i += 1; continue
        m = re.match(r"\{\{video:([\w-]+)\}\}", s)
        if m:
            flush()
            out.append(f'<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/{m.group(1)}" title="Video" loading="lazy" allowfullscreen></iframe></div>')
            i += 1; continue
        if s.startswith("<table"):
            flush(); blk = []
            while True:
                blk.append(lines[i]);
                if lines[i].strip().startswith("</table>"): break
                i += 1
            out.append('<div class="tablewrap">' + "\n".join(blk) + "</div>"); i += 1; continue
        m = re.match(r"!\[(.*?)\]\((.+?)\)$", s)
        if m:
            flush()
            cap = ""
            if i + 1 < len(lines) and re.match(r"^\*[^*].*\*$", lines[i + 1].strip()):
                cap = f"<figcaption>{inline(lines[i+1].strip().strip('*'))}</figcaption>"; i += 1
            out.append(f'<figure>{pic(m.group(2),1200,m.group(1),"(max-width:820px) 100vw, 780px")}{cap}</figure>')
            i += 1; continue
        if s.startswith("## "):
            flush(); out.append(f"<h2>{inline(s[3:])}</h2>"); i += 1; continue
        if re.match(r"^- ", s) or re.match(r"^\d+\. ", s):
            flush(); ordered = bool(re.match(r"^\d+\. ", s)); items = []
            while i < len(lines) and re.match(r"^(- |\d+\. )", lines[i].strip()):
                items.append(re.sub(r"^(- |\d+\. )", "", lines[i].strip())); i += 1
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>" + "".join(f"<li>{inline(x)}</li>" for x in items) + f"</{tag}>")
            continue
        if re.match(r"^\*[^*].*\*$", s) and not para:
            out.append(f'<p class="cap">{inline(s.strip("*"))}</p>'); i += 1; continue
        para.append(s); i += 1
    flush()
    return "\n".join(out)

MAPS = "https://maps.app.goo.gl/c93ZteQj8iqc13qB7"  # Madras Terrace's Google Maps / Business Profile listing
LOGO_ID = "02ac2d_e4994723fefe49bca1f4dc0e8ad94424~mv2_d_3153_1879_s_2.png"
def logo(w):
    """Original logo with the "Architectural Works" line trimmed off the bottom (Sudhee, 2026-12-20)."""
    u = img(LOGO_ID, w)
    return u.replace("/image/upload/", "/image/upload/c_crop,g_north,w_1.0,h_0.935/", 1)
LOGO = logo(600)
BUSINESS = {
    "@context": "https://schema.org", "@type": "Architect", "@id": SITE + "/#business",
    "name": "Madras Terrace Architects", "alternateName": "Madras Terrace", "url": SITE,
    "logo": LOGO, "image": img("02ac2d_6da57e141fc74a30852973e3ce26c690~mv2_d_4961_3508_s_4_2.jpg", 1200),
    "description": "Eco-friendly architecture practice and renovation specialists in Chennai. Houses/homes and "
                   "commercial buildings that stay naturally cool and bright, reuse waste water, harvest rain water "
                   "and solar/wind; renovation of leaky roofs, wet walls and old houses.",
    "email": "info@MadrasTerrace.com", "telephone": "+91-72000-90909",
    "address": {"@type": "PostalAddress", "streetAddress": "#702, Anna Salai, Mount Casa Blanca",
                "addressLocality": "Chennai", "addressRegion": "Tamil Nadu", "postalCode": "600006", "addressCountry": "IN"},
    "areaServed": {"@type": "City", "name": "Chennai"},
    "hasMap": MAPS, "sameAs": [MAPS],
    "knowsAbout": ["Residential architecture", "Sustainable architecture", "Interior design", "Building renovation",
                   "Green building", "Water management", "Water-sensitive urban design", "Nature-based solutions"],
    "memberOf": {"@type": "Organization", "name": "Indian Green Building Council"},
    "employee": [
        {"@type": "Person", "name": "Archana Y", "jobTitle": "Architect"},
        {"@type": "Person", "name": "Shilesh H", "jobTitle": "Architect"},
        {"@type": "Person", "name": "Sudheendra NK", "jobTitle": "Business Leadership"},
    ],
}

POSTS = sorted((parse_post(os.path.join(ROOT, "content", "posts", f))
                for f in os.listdir(os.path.join(ROOT, "content", "posts")) if f.endswith(".md")),
               key=lambda p: p["date"], reverse=True)
CATS = [("Philosophy", "philosophy"), ("Architecture", "architecture"),
        ("Sustainability", "sustainability"), ("Renovation", "renovation")]

def first_image(p):
    m = re.search(r"!\[.*?\]\((.+?)\)", p["body"])
    return m.group(1) if m else None

def excerpt(p, n=170):
    for ln in p["body"].split("\n"):
        t = ln.strip()
        if t and not t.startswith(("![", "{{", "<", "- ", "## ", "*")) and not re.match(r"^\d+\. ", t):
            t = plain(t)
            return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "..."
    return ""

# ------------------------------------------------------------------ layout
NAV = [("Home", "/"), ("Our Story", "/our-story"), ("Philosophy", "/philosophy"), ("Explore", "/explore"),
       ("Offerings", "/offerings"), ("Internship", "/internship"), ("Contact Us", "/contact-us")]

# The Chat button on every page but the application forms (Sudhee, 2026-12-31): opens WhatsApp with the office number.
# On staging only, until Sudhee says it can go live: then drop the STAGING check in layout()
# The WhatsApp Chat button is switched off for now, on staging and live. To bring it back on staging, set this to True.
SHOW_CHAT = False
CHAT_URL = "https://wa.me/917200090909?text=" + urllib.parse.quote("Hello Madras Terrace, I found you on your website. ")
CHAT = f'''<a class="chat" href="{CHAT_URL}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5z"/><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M8.3 10.4h7.4M8.3 13.6h4.8"/></svg><b>Chat<span> on WhatsApp</span></b></a>'''

CSS_VER = None  # set in main(): changes whenever the CSS changes, so browsers fetch the new file

def layout(path, title, desc, body, og_image=None, extra_head="", active=None, wide=False, og_type="website", body_cls=""):
    url = SITE + (path if path != "/" else "")
    nav = "".join(
        f'<a href="{h}"{" aria-current=\"page\"" if (active or path) == h else ""}>{t}</a>' for t, h in NAV)
    robots_meta = '<meta name="robots" content="noindex,nofollow">' if STAGING else ""
    og = og_image or img("02ac2d_6da57e141fc74a30852973e3ce26c690~mv2_d_4961_3508_s_4_2.jpg", 1200)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{url}">
{robots_meta}
<meta property="og:site_name" content="Madras Terrace">
<meta property="og:type" content="{og_type}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{og}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="{img(FAVICON_ID, 32, square=True)}">
<link rel="icon" type="image/png" sizes="192x192" href="{img(FAVICON_ID, 192, square=True)}">
<link rel="apple-touch-icon" href="{img(FAVICON_ID, 180, square=True)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Michroma&text=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v={CSS_VER}">
<script>document.documentElement.className+=" js"</script>
<script src="/site.js?v={CSS_VER}" defer></script>
{extra_head}
</head>
<body id="top"{f' class="{body_cls}"' if body_cls else ""}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
<button class="menu-btn" type="button" aria-expanded="false" aria-controls="mainnav">Menu</button>
<nav id="mainnav" aria-label="Main">{nav}</nav>
<a class="brand" href="/">Madras Terrace <span>Architects</span></a>
</header>
<main id="main">
{body}
</main>
<footer>&copy; {YEAR} by Madras Terrace &middot; <a href="/privacy">Privacy</a></footer>
{CHAT if SHOW_CHAT and STAGING and path.strip("/") not in FORMS else ""}
<a class="totop" href="#top" aria-label="Back to top">&uarr;</a>
</body>
</html>
"""

def write(path, content):
    fp = os.path.join(OUT, path.strip("/"), "index.html") if not path.endswith(".html") else os.path.join(OUT, path.strip("/"))
    os.makedirs(os.path.dirname(fp), exist_ok=True)
    open(fp, "w", encoding="utf-8").write(content)

def gallery(ids, label, w=700, big=1800):
    n = len(ids)
    return '<div class="gallery">' + "".join(
        f'<a href="{img(i,big)}">{pic(i,w,f"{label}, photo {k} of {n}","(max-width:600px) 100vw, 340px")}</a>'
        for k, i in enumerate(ids, 1)) + "</div>"

# ------------------------------------------------------------------ pages
def page_home():
    prof = [
        ("Designing spaces that originate from the clients’ dreams and life styles",
         ["02ac2d_862772e533954ec9a4b68c62ac8330a6~mv2.jpg", "02ac2d_c37dca761bc1439bba34312a8aebc7fa~mv2.jpg"]),
        ("Technically simulate &amp; evaluate the design for its safety &amp; stability",
         ["02ac2d_84f3e8a98c38446e98d8a474ae93af6c~mv2.jpg", "02ac2d_df11707d729643c1b137323b457c3979~mv2.jpg"]),
        ("While scaling-up to Large Projects",
         ["02ac2d_59e9fc4cbe0e4db5ae307c403100a924~mv2.jpg", "02ac2d_d8bd36666bca4331a7da4294f9aa84aa~mv2.png"]),
        ("Ensure that the ideas are designed in response to site and its surroundings",
         ["02ac2d_50f19bbcf0f44eb2b80423c7f2b17eba~mv2_d_3264_2448_s_4_2.jpg", "02ac2d_d7a1bbf43d564bc5891e788c5fbb1a1f~mv2.jpg"]),
        ("Creation of comfortable living spaces with ample amount of lighting and ventilation",
         ["02ac2d_b8eaa96b65644ed0b7fe6882df925018~mv2.jpg", "02ac2d_4b8cf50943184dbc99e82c03e38d5fbe~mv2.jpg"]),
        ("Interiors that redefine aesthetics within the budget of the project",
         ["02ac2d_916f1f99db204679948553f9ae13e08c~mv2_d_1600_1200_s_2.jpg", "02ac2d_39f021f661214a898ba79ecdbaeff50a~mv2_d_1600_1200_s_2.jpg"]),
        ("Redesigning Urban fabric using Natural Resources to increase Sustainability",
         ["02ac2d_c89c5eb6f47f4e0ba2ce3ade10cc3dbf~mv2.jpg", "02ac2d_96e2b29b5f2c4f318c95983f695f1c81f000.jpg"]),
        ("Flair for Discovering the Art in the Architecture",
         ["02ac2d_37d903cd66124193b77dc5a5c299cc36~mv2.jpg", "02ac2d_51b2e636b9c14e3cb344256347bd70c3~mv2.jpeg"]),
        ("Renovation: Transforming the old into the new",
         ["02ac2d_b85fef6e00354ba48e8de9e018f261f4~mv2_d_2592_1936_s_2.jpg", "02ac2d_6ceaae827cc541fda598fa8b1ec03cac~mv2_d_1920_2560_s_2.jpg"]),
    ]
    prof_html = "".join(
        f'<section class="prof"><h2>{h}</h2><div class="pair">' +
        "".join(pic(i, 900, f"{plain(html.unescape(h))}, photo {k}", "(max-width:600px) 100vw, 500px") for k, i in enumerate(ids, 1)) + "</div></section>"
        for h, ids in prof)
    body = f"""
<section class="wrap hero">
<div class="hero-text">
<h1 class="tag"><strong>Eco-Friendly Architects</strong> and <strong>Renovation Specialists</strong></h1>
<div class="logos"><img src="{logo(500)}" alt="Madras Terrace logo" width="250" height="139"><img src="{img('02ac2d_daa9f757e017451d87a3efd6e98086c8~mv2.jpg',300)}" alt="IGBC Member" width="100"></div>
</div>
<figure class="hero-photo"><img src="/img/eco-friendly-house-800.jpg"
 srcset="/img/eco-friendly-house-480.jpg 480w, /img/eco-friendly-house-800.jpg 800w, /img/eco-friendly-house-1200.jpg 1200w"
 sizes="(max-width:760px) 100vw, 460px" width="800" height="1067" fetchpriority="high"
 alt="Eco-friendly house in Chennai designed by Madras Terrace around an existing mango tree, which grows up through the balcony and roof"></figure>
</section>
<section class="split">
<div class="green"><h2>Core Principles:<br>Green &amp; Sustainable<br>Good Design<br>Quality in Execution<br>Eco-Friendly Environment<br>Enjoyable Living Experience</h2></div>
<div class="blue">
<p><strong>Madras Terrace Architects is an Eco-Friendly Architecture practice in Chennai.</strong> We design houses/homes and commercial buildings that stay naturally cool and bright, reuse waste water, harvest rain water &amp; solar/wind and even give old materials a second life.</p>
<p>We are <strong>Renovation Specialists</strong>. Leaky roofs, wet walls, bathroom leaks or a tired old house: we find the cause, fix it and give the building a new life, often for far less than rebuilding.</p>
<p>We specialize in Architecture &amp; Design but also manage the project execution that ranges right from approval until handover &amp; beyond; therefore <strong>making sure that the design &amp; detailing get implemented well</strong>.</p>
<p>We simply <strong>Love Designing Houses</strong> because it brings out the best in our creativity, but we have used the same personal touch to design Commercial buildings, Schools &amp; Colleges, Art Exhibitions, or just Interiors for Apartments.</p>
<p>We are also deeply involved in <strong>Redesigning Water Management in Chennai</strong> through an initiative called Water as Leverage executed along with a consortium of experts called <a href="https://www.cityof1000tanks.org/">City of 1000 Tanks</a>.</p>
</div>
</section>
<section class="wrap">
<p class="lead">The principle behind our architecture is in the appropriateness of a design in relation to its context, its environment, the customer needs, and in the evolution of 3-dimensional planning. Our architecture, therefore, takes <strong>a holistic approach</strong> rather than one drafted on paper. This translates to a successful practice where our team is well-grounded in the fundamental knowledge of Architecture &amp; its Execution.</p>
<p class="lead">This is illustrated in our profile below:</p>
</section>
<div class="wrap">{prof_html}</div>
<section class="wrap team">
<h2>Madras Terrace is led by Architects</h2>
<p><strong>Archana Y</strong>, B.Arch., COA / IIA / DTCP / CMDA regd, Member of Indian Green Building Council,<br>Specializes in combining Creativity with Practical Implementation.<br>Brings in aesthetics (beauty) without compromising on functionality.</p>
<p><strong>Shilesh H</strong>, Masters in Architecture, TU Delft, The Netherlands, COA / IIA / DTCP / CMDA Regd<br>Assistant Professor at MEASI Academy of Architecture, with a strong foundation in Architecture.<br>He solves Complex Architectural Problems through Easy Implementable Solutions.</p>
<p class="with">With Business Leadership provided by</p>
<p><strong>Sudheendra NK</strong>, AMIE (Chartered Engineer), MBA - Strategy &amp; Finance,<br>Gold medallist from IIM-Bangalore, with 30+ years of experience and international exposure, successfully drives every Project from a Budgeting &amp; Execution point of view.</p>
<p><strong>G Sathya Keerthy</strong>, with 30+ years of Legal Expertise and Government Liaisoning<br>which is very much required for Building Approvals, Services Connections for Electricity, Water &amp; Sewage, Police Permissions, and Insurance.</p>
<p><a class="more" href="/our-story">Read our story</a></p>
<h3>Contact:</h3>
<p><a href="mailto:info@MadrasTerrace.com">info@MadrasTerrace.com</a><br><a href="tel:+917200090909">+91-72000-90909</a></p>
</section>"""
    ld = json.dumps([BUSINESS, {"@context": "https://schema.org", "@type": "WebSite", "name": "Madras Terrace Architects",
                                "url": SITE, "publisher": {"@id": SITE + "/#business"}}])
    write("/", layout("/", "Madras Terrace | Eco-Friendly Architects & Renovation Specialists, Chennai",
          "Eco-friendly architects and renovation specialists in Chennai: naturally cool, bright homes and buildings, water reuse, and new life for old houses.",
          body, extra_head=f'<script type="application/ld+json">{ld}</script>'))

def page_story():
    # Text is final copy: keep it word for word. About 70% text, 4 muted photos plus a small strip of ceiling beams at the top of our own projects.
    beams = "local:beams-and-swing"
    court = "local:courtyard-house"
    skylit = "local:skylit-interior"
    last = "local:brick-house"  # before: a27d24_23e794bdcf4b4193844dffc7985fb6e8~mv2.jpeg (Mandaveli house, object-position 50% 12%)
    body = f"""<article class="story">
<div class="leaf leaf-top" aria-hidden="true"></div><div class="leaf leaf-side" aria-hidden="true"></div><div class="leaf leaf-right" aria-hidden="true"></div>
<div class="col">
<figure class="nod">{pic("local:ceiling-beams", 800, "Dark timber beams across a ceiling, by Madras Terrace", "300px", lazy=False)}</figure>
<h1>Our Story</h1>
<p class="intro">Madras Terrace Architects was born from a simple belief: architecture should do more than create buildings. It should create spaces that enrich lives, respect nature and stand the test of time.</p>
</div>
<div class="beside">
<div>
<p>Rooted in Chennai, a city with a rich architectural heritage and a distinctive tropical climate, we believe that good architecture begins with understanding its surroundings. The movement of the sun, the direction of the wind, the character of the land and the way people live are all integral to the way we design.</p>
<p>Our approach draws inspiration from traditional South Indian architecture, particularly the timeless wisdom of the Madras Terrace roof, courtyards, shaded verandahs and naturally ventilated spaces. We reinterpret these principles through contemporary design, creating architecture that is both relevant to modern living and deeply connected to its roots.</p>
</div>
<figure>{pic(beams, 800, "Home interior by Madras Terrace with dark ceiling beams, tall polished columns and a traditional swing on brass chains", "(max-width:760px) 70vw, 320px")}</figure>
</div>
<div class="col">
<p>At Madras Terrace Architects, we believe that sustainability is not an added feature of architecture. It is the foundation of good design. We strive to work with nature rather than against it, incorporating climate-responsive planning, natural materials, efficient use of resources and thoughtful landscape integration into our projects.</p>
<figure class="court">{pic(court, 800, "Courtyard House by Madras Terrace: a young tree growing in an open courtyard, with stone-clad walls and timber windows around it", "(max-width:760px) 100vw, 500px")}</figure>
<p>Every project begins with listening. Understanding the people, their aspirations, their lifestyle and their relationship with the space allows us to create designs that are meaningful and individual. Whether it is a home, a workplace or an institutional space, we approach each project with curiosity, creativity and attention to detail.</p>
<figure class="inside">{pic(skylit, 1200, "Home interior by Madras Terrace: daylight falling through a skylit opening, with dark timber beams, a traditional polished column and a glass railing", "(max-width:760px) 100vw, 680px")}</figure>
<p>We value simplicity over excess, functionality over ornamentation and timelessness over passing trends. Our aim is to create spaces that feel comfortable, breathe naturally and become more meaningful with time.</p>
<p>Architecture, for us, is a continuous exploration of the relationship between people, buildings and the environment. It is about bringing together traditional wisdom and contemporary thinking to create a built environment that is responsible, beautiful and enduring.</p>
</div>
<figure class="full">{pic(last, 1600, "Brick house by Madras Terrace with round openings and a tiled entrance roof, set among coconut palms", "100vw")}</figure>
<div class="close">
<p class="who">Madras Terrace Architects</p>
<p class="motto">Rooted in tradition. Designed for tomorrow.</p>
</div>
</article>"""
    write("/our-story", layout("/our-story", "Our Story | Madras Terrace Architects, Chennai",
          "The story of Madras Terrace Architects, Chennai: climate-responsive, sustainable design rooted in traditional South Indian architecture and made for modern living.",
          body, og_image=abs_url(img(last, 1200)), body_cls="storybook"))

def page_philosophy():
    items = [
        ("What is Eco-Friendly Architecture?", "Can we produce the Least Damage and be Net Positive in our Contribution?",
         "02ac2d_88ce70bde55a433994441602bed7358a~mv2_d_2569_1600_s_2.jpg", "what-is-eco-friendly-architecture"),
        ("Madras Terrace - Why this name?", "Why did we choose this name?",
         "02ac2d_9939bb0f7c884962a25c331b8b558c4f~mv2.jpg", "madras-terrace-why-this-name"),
        ("Green Architecture", "How can we take a responsive sustainable eco-friendly approach such that we contribute positively to our environment?",
         "local:green-architecture", "responsive-architecture"),
    ]
    cards = "".join(
        f'<article class="card"><a href="/post/{s}">{pic(i,700,t,"(max-width:640px) 100vw, 330px")}</a>'
        f'<h2><a href="/post/{s}">{esc(t)}</a></h2><p>{esc(d)}</p></article>' for t, d, i, s in items)
    write("/philosophy", layout("/philosophy", "Our Philosophy: Eco-Friendly Architecture | Madras Terrace",
          "Sustainable, eco-friendly, responsive architecture. Form follows function. Architecture is an investment. Quality is an integral part.",
          f'<section class="wrap"><h1 class="sr">Our philosophy</h1><div class="cards">{cards}</div></section>'))

def page_offerings():
    S = "(max-width:760px) 100vw, 500px"
    def row(title, href, photos, text, sub=""):
        # Phone order (Sudhee): title, photos, text, Read more. Desktop: photos on the right.
        ims = "".join(f'<a href="{href}">{pic(i, w, alt, S)}</a>' for i, w, alt in photos)
        h3 = f"<h3>{sub}</h3>" if sub else ""
        return (f'<div class="row"><div class="hd"><h2>{title}</h2>{h3}</div><div class="imgs">{ims}</div>'
                f'<div class="tx">{text}<p><a class="more" href="{href}">Read more</a></p></div></div>')
    body = '<section class="wrap offer">\n<h1 class="sr">Our offerings</h1>\n' + "\n".join([
        row("Eco-Friendly Architecture", "/architecture",
            [("02ac2d_88ce70bde55a433994441602bed7358a~mv2_d_2569_1600_s_2.jpg", 700, "Architecture project by Madras Terrace"),
             ("02ac2d_d7a1bbf43d564bc5891e788c5fbb1a1f~mv2.jpg", 600, "Architecture project by Madras Terrace")],
            "<p>We believe in the evolution of<br><strong>3-Dimensional Spatial planning</strong><br>through modelling that addresses the<br>Architecture as a holistic part of the design rather than<br>a one just drafted on paper (with 2 Dimensions)</p>\n"
            "<p>And we ensure that the Architecture &amp; Design gets translated into executing of the project on a turnkey basis, right from approval till handover; therefore not just producing good designs but also making sure that the design gets implemented well.</p>"),
        row("Renovation", "/renovation",
            [("02ac2d_991262c5ced8415aa1bf179ae6a8ce18~mv2_d_2362_2362_s_2.jpg", 700, "Renovation project by Madras Terrace")],
            "<p>It is good for the environment and good for the pocket too. A lot of environmental resources go into demolition and reconstruction. And good renovation is generally possible in 20-40% of the cost of construction.</p>\n"
            "<p>Whatever be the situation that some buildings encounter, it is possible to contribute to their correction as well as face-lift or for extending the life of the building.</p>\n"
            "<p>We have good expertise in it and have corrected many such issues - that has probably made us stronger in our Architecture &amp; Design as well, across multiple projects.</p>",
            "Renovation is actually Sustainability"),
        row("Interior Design", "/interiors",
            [(INT[0], 600, "Interior design by Madras Terrace"), (INT[1], 600, "Interior design by Madras Terrace")],
            "<p>Interior Design of a showroom, office or even a house is not just about a face-lift but handling the important services of electrical and plumbing and ensuring that the lighting, flooring and the carpentry gives appropriate context to the place</p>"),
        row("Water-Sensitive Urban Design", "/post/water-as-leverage",
            [("02ac2d_fce4033a3a2f4c5395dbf8b183c4a52a~mv2_d_1600_1200_s_2.jpg", 700, "Grey water treatment by Madras Terrace: from bathrooms through plants to wells")],
            "<p>Chennai swings between floods and droughts. Through City of 1000 Tanks and the Water as Leverage programme, we design <strong>blue-green infrastructure</strong> that uses tanks, wetlands and plants to collect, clean and recharge water, rather than draining it away.</p>\n"
            "<p>Our work ranges from house-level grey water systems to nature-based wastewater treatment in government schools and the eco-restoration of a water body.</p>"),
    ]) + "\n</section>"
    write("/offerings", layout("/offerings", "Eco-Friendly Architecture, Renovation & Interiors in Chennai | Madras Terrace",
          "Eco-friendly architecture, renovation, interior design and water-sensitive urban design by Madras Terrace Architects, Chennai, Tamil Nadu, South India.", body))

ARCH = ["02ac2d_87deb0ed6ca14a138e82f494c0bcdefa~mv2_d_2560_1920_s_2.jpg", "02ac2d_059d670f19f045c192444949c4d57f15~mv2.jpg",
        "02ac2d_48ddf4739f5444d68a681f13cb025040~mv2_d_4500_3500_s_4_2.jpg", "02ac2d_f122605cf1a64a30a3cede09b6818926~mv2_d_2226_2160_s_2.jpg",
        "02ac2d_d3049176445c4f5a98653a60ccd3a903~mv2_d_2569_1600_s_2.jpg", "02ac2d_50f19bbcf0f44eb2b80423c7f2b17eba~mv2_d_3264_2448_s_4_2.jpg",
        "02ac2d_88ce70bde55a433994441602bed7358a~mv2_d_2569_1600_s_2.jpg", "02ac2d_719463e761844ac39969f8696a2c162a~mv2.jpg",
        "02ac2d_d7a1bbf43d564bc5891e788c5fbb1a1f~mv2.jpg", "02ac2d_ebfa95a30fc94bc99f66da49f5efad24~mv2_d_2569_1600_s_2.jpg",
        "02ac2d_3f24c89f87914a2c8c68f35964fb41b7~mv2.jpg", "02ac2d_aab1989938d5463ab1b3de8dc98c03c2~mv2_d_2569_1600_s_2.jpg",
        "02ac2d_9ad8ea09e94041e981350b0dcb094ffa~mv2_d_1944_2592_s_2.jpg", "02ac2d_fe68c1cba5bd45938f1d7a056de60673~mv2_d_2569_1600_s_2.jpg"]

INT = """de8baaa55dd9499ab811124745bcf420~mv2.jpeg 45306493134545428e3bf315eb0115eb~mv2.jpeg b0872180e0734a8ca879e0a10187b684~mv2.jpeg
39f021f661214a898ba79ecdbaeff50a~mv2_d_1600_1200_s_2.jpg 87fda39be14e459fb2156fefbdca7501~mv2.jpg 6250094212154adeac3090c86e0c7705~mv2.jpeg
79bec2682c77455fae7bd4183675e450~mv2.jpg 53243e98fb304add80d56208d18dfb8d~mv2_d_1600_1200_s_2.jpg 8986a93cbc474488ae4caaae9917d18d~mv2_d_1600_1200_s_2.jpg
86b6106c18534c9fb3f7cc317c80c0ad~mv2_d_2048_1536_s_2.jpg c6aa3fab31e94d0d990601886cd13ccf~mv2.jpg 14627807637246fe8895b48e8c12e7f3~mv2.jpg
bf1d9bbb5a10452b8ca5dbb5840d1966~mv2_d_1600_1200_s_2.jpg b5d97b3fcf03404498ae1c4b375f4148~mv2_d_1600_1200_s_2.jpg 60c5d03b79724604bb7342a6649c09a7~mv2_d_2048_1536_s_2.jpg
5aa51ff037ff45ef83d3845b557f5017~mv2_d_2048_1536_s_2.jpg 873a6c69e49e43b587e3507693b5a4ea~mv2_d_1600_1200_s_2.jpg 30257bb318ad4222b4cd94fabb3a65b8~mv2_d_1600_1200_s_2.jpg
a36e62cdfa304644a4071ce5cffdff1a~mv2_d_2048_1536_s_2.jpg 65fd0daaa28d4619a3b08f5e6ec05163~mv2_d_4756_3363_s_4_2.jpg d3e9660eec604641bc36b78bcb88005c~mv2.jpg
570bd117082c4634a3ff6b4e24de880c~mv2.jpeg 86e8947c78db4607b6f65f9aa7168c6c~mv2.jpeg 12d4b432cb834f92a20cec78232d6c51~mv2.jpeg
31a7737a09bb4a5b97ef922ef27f6456~mv2.jpeg 7317a6330ca84bc88e7792699f289e9a~mv2_d_2048_1536_s_2.jpg 379447b3b6aa4c2a8ab18040fbe4c4dc~mv2.jpg
5182af659adc428ea39ca4a4dd457850~mv2.jpg b043cf7a63994fc49edd3db2b99abc75~mv2.jpg 7a83f48ad9594133bb724abd9bbb001e~mv2.jpeg
da413176fbb24f408f5f98754c3b48bd~mv2.jpeg 2d2f46df9b434b048bc78408f19f0331~mv2.jpeg da50993fa19f42acbd8d63cad2fe35e1~mv2.jpeg
5c04bb13acc54136b4208e3452684e8f~mv2.jpeg 688987dd8b314b7798c0b31a57671603~mv2.jpeg d8d874be9b224cacada1d985eb514f3e~mv2.jpeg
916f1f99db204679948553f9ae13e08c~mv2_d_1600_1200_s_2.jpg 9282037f6413480aaa7a4abffd026d0a~mv2.jpeg 4ac04ca9a76a4f289042cc2f91d489c5~mv2.jpeg
719463e761844ac39969f8696a2c162a~mv2.jpg b09c06266b164f3d9981680c5e79b93c~mv2.jpeg 05d4caccb84946d0bc61120f5a3934a3~mv2.jpg
c5689673e37a499a8154030121f0a553~mv2.jpg a544d010eb864a948f4a018d13027041~mv2.jpeg e59c434cf7c04dec92a2a87901f3bbeb~mv2.jpeg
de1cc0efe49c4b93b58c51adb63492f5~mv2.jpeg 09b1bbebd9ac4a19b3acfcae21fac53c~mv2.jpeg a5c63ff47637424bbb9cc68fb89988f1~mv2_d_1920_2560_s_2.jpg
dcab99aefb414afd9378df3016ff0db7~mv2_d_1920_2560_s_2.jpg 473b9600040b441cbcd7246bb852fc1d~mv2_d_2048_1536_s_2.jpg 92fec6a225ac438e824a660363806e18~mv2_d_1600_1200_s_2.jpg""".split()
INT = ["02ac2d_" + x for x in INT]

def page_gallery(path, title, desc, ids, heading, label):
    write(path, layout(path, title, desc, f'<section class="wrap"><h1 class="sr">{heading}</h1>{gallery(ids, label)}</section>', active="/offerings"))

def page_renovation():
    old = ["02ac2d_b85fef6e00354ba48e8de9e018f261f4~mv2_d_2592_1936_s_2.jpg", "02ac2d_2b15e2790ac04612b35ad0a80da7fae2~mv2_d_2592_1936_s_2.jpg"]
    new = ["02ac2d_6ceaae827cc541fda598fa8b1ec03cac~mv2_d_1920_2560_s_2.jpg", "02ac2d_8c15d9927c664abdaad6789ddd3c5e03~mv2_d_2560_1920_s_2.jpg"]
    body = f"""<section class="wrap reno">
<h1>Renovation</h1>
<h3>Leaky Roofs, Wet Walls, Smelly Plumbing Lines, Patches under Bathrooms</h3>
<p>Whatever be the situation that some buildings encounter, we are here to contribute to their correction as well as face-lift or for extending the life of the building. We have good expertise in it and have corrected many such issues - that has probably made us stronger in our Architecture &amp; Design as well as improved our Construction &amp; Execution techniques.</p>
<p>Here is one good example of a building where we have transformed from the old to the new while retaining the structure.</p>
<h3>Old</h3>{gallery(old, "Building before renovation")}<h3>New</h3>{gallery(new, "Same building after renovation")}</section>"""
    write("/renovation", layout("/renovation", "Renovation Architects in Chennai: Repairs & Face-lifts | Madras Terrace",
          "Renovation architects in Chennai for leaky roofs, wet walls, smelly plumbing lines and patches under bathrooms: repair, face-lift and longer life for old buildings.", body, active="/offerings"))

def page_projects():
    write("/projects", layout("/projects", "Projects | Madras Terrace Architects, Chennai",
          "Projects by Madras Terrace Architects, Chennai.", '<section class="wrap"><h1 class="sr">Projects</h1></section>'))

FORMS = {
    "internship": ("Architecture Internship in Chennai | Madras Terrace", "Application for Internship at Madras Terrace Architects.", "1FAIpQLScJreWMVVbzecvnYw5dYJTdNdF_F6TSFg3aQsq5OLTBOBt5fA"),
    "junior-architect": ("Junior Architect Job in Chennai | Madras Terrace", "Application for Junior Architect at Madras Terrace Architects.", "1FAIpQLScS3E6yo1bzIdGEgrmx5o_1EzEGJw8B9Ctqf3bp8C175gTNeg"),
    "site-engineer": ("Site Engineer Job in Chennai | Madras Terrace", "Application for Site Engineer at Madras Terrace Architects.", "1FAIpQLSck7MGAt8iq85hZr4436h-DyvkJ8fr5J3JaQvYCriXj4MhUvw"),
}

def page_forms():
    for slug, (t, d, fid) in FORMS.items():
        body = (f'<section class="wrap"><h1 class="sr">{esc(t.split(" | ")[0])}</h1><iframe class="gform" title="{esc(t)}" '
                f'src="https://docs.google.com/forms/d/e/{fid}/viewform?embedded=true" loading="lazy">Loading…</iframe></section>')
        write("/" + slug, layout("/" + slug, t, d, body, active="/internship" if slug == "internship" else "/contact-us"))

# The page for customers, with the "call me" form that call/ takes. Reached from the button after an article, which shows
# only once the article has been read (see JS), so it is not in the menu or the sitemap.
# On staging only for now. To put it live, drop the STAGING checks in page_customer(), page_privacy() and page_posts()
CUSTOMER_PATH = "/your-project"
# Who makes the calls, for now. Described as on the Home page; change it here when someone else takes over
CALLER = "<strong>Sudheendra NK</strong>, a Chartered Engineer with 30+ years of experience, who drives every project of ours from a budgeting point of view."
CALL_ME = '''<div class="callme" id="callme">
<h2>Shall we call you?</h2>
<p>Leave your number, and we will call you the same day or the next day to discuss your project.</p>
<form id="callform" novalidate>
<label for="cm-name">Your name</label><input id="cm-name" name="name" type="text" autocomplete="name" maxlength="80" required>
<label for="cm-phone">Phone number</label><input id="cm-phone" name="phone" type="tel" autocomplete="tel" maxlength="30" required>
<label for="cm-note">About your project <span>(if you like)</span></label><textarea id="cm-note" name="note" rows="3" maxlength="500" aria-describedby="cm-eg"></textarea>
<small id="cm-eg">For example, a new house or a renovation, where it is, and a good time to call.</small>
<div class="cm-more" aria-hidden="true"><label for="cm-more">Leave this empty</label><input id="cm-more" name="more" type="text" tabindex="-1" autocomplete="off"></div>
<p class="cm-say" role="alert"></p>
<button class="btn" type="submit">Call me to discuss</button>
<small>We use these details only to call you about your project. <a href="/privacy">Privacy</a></small>
</form>
</div>'''

def page_customer():
    if not STAGING:
        return
    body = f"""<section class="wrap customer">
<div class="cu-text">
<h1>Planning to build or renovate?</h1>
<p class="cu-lead">A short conversation early on can save you time, money and worry later. Tell us what you have in mind, and we will help you see your way forward.</p>
<figure>{pic("local:courtyard-house", 800, "Courtyard House by Madras Terrace: a young tree growing in an open courtyard, with stone-clad walls and timber windows around it", "(max-width:760px) 100vw, 560px", lazy=False)}</figure>
<h2>What you get from the call</h2>
<p>Practical guidance for your own site or building, on questions such as:</p>
<ul>
<li>Should you <a href="/post/rebuild-or-renovate">rebuild or renovate</a>?</li>
<li>What could be behind a leaky roof, wet walls or bathroom leaks, and what should you check first?</li>
<li>How can your home stay naturally cool and bright?</li>
<li>What shapes the budget, and which approvals should you plan for?</li>
<li>What is a sensible next step?</li>
</ul>
<h2>Who will call you</h2>
<p>{CALLER} You will hear from us the same day or the next day.</p>
<h2>Good to keep handy</h2>
<p>None of this is a must. It only makes the guidance more useful.</p>
<ul>
<li>where the site or building is, and its rough size</li>
<li>for an old building, its age and any photos</li>
<li>when you would like to start</li>
<li>a rough budget, if you have one</li>
</ul>
</div>
<div class="cu-form">
{CALL_ME}
<p class="cu-else">Looking for an internship or a job? Please see our <a href="/contact-us">Contact page</a>.</p>
</div>
</section>"""
    write(CUSTOMER_PATH, layout(CUSTOMER_PATH, "Planning to Build or Renovate? | Madras Terrace Architects, Chennai",
          "For people planning a new building or a renovation in Chennai: leave your number and Madras Terrace Architects will call you to discuss your project.", body))

def page_contact():
    body = """<section class="wrap contact">
<h1 class="sr">Contact Madras Terrace Architects</h1>
<p><strong>Office:</strong><br>#702, Anna Salai<br>Mount Casa Blanca<br>Chennai 600 006</p>
<p><strong>Mobile:</strong> <a href="tel:+917200090909">+91-72000-90909</a></p>
<p>If you are seeking an Internship, please fill out <a href="/internship">this form</a>.</p>
<p>If you are looking for a Junior Architect opportunity, please fill out <a href="/junior-architect">this form</a>.</p>
<p>If you are looking for a Site Engineer opportunity, please fill out <a href="/site-engineer">this form</a>.</p>
<p>In case of any other queries, please write to <a href="mailto:info@MadrasTerrace.com">info@MadrasTerrace.com</a></p>
<iframe class="map" title="Map: Madras Terrace office, Mount Casa Blanca, Anna Salai, Chennai" loading="lazy"
 referrerpolicy="no-referrer-when-downgrade"
 src="https://www.google.com/maps?q=Mount+Casa+Blanca,+Anna+Salai,+Chennai+600006&amp;output=embed"></iframe>
<p><a href="https://maps.app.goo.gl/c93ZteQj8iqc13qB7" rel="noopener">See us on Google Maps</a> for directions and reviews.</p>
</section>"""
    write("/contact-us", layout("/contact-us", "Contact Madras Terrace Architects, Anna Salai, Chennai",
          "Madras Terrace Architects, #702 Anna Salai, Mount Casa Blanca, Chennai 600 006. +91-72000-90909. info@MadrasTerrace.com", body))

READ_PRIVACY = "When you read an article, your browser works out whether you have had time to read it, so that it can show a button at the end. This is not stored or sent to us. "
CALL_PRIVACY = '''<h2>When you ask us to call you</h2>
<p>If you ask for a call on our page for customers, we keep your name, phone number and note, and when you sent them. We use them only to call you about your project. They reach our office as a Google Chat message and are kept in a list on this website that only the directors can open.</p>
<p>To stop misuse, the website remembers for about an hour which internet connection a request came from. This is not kept with your request.</p>
<p>We delete requests from this website after 12 months. To have yours deleted earlier, from Google Chat too, write to us at the address below and mention the phone number you gave.</p>
'''

# Also linked from Google's sign-in screen. It must stay true to what apply/ and call/ do: change both together.
def page_privacy():
    mail = '<a href="mailto:info@madrasterrace.com">info@madrasterrace.com</a>'
    body = f"""<article class="wrap post">
<h1>Privacy</h1>
<p>This page says what information Madras Terrace collects through this website, why, and how to have it deleted.</p>
<h2>When you look around the website</h2>
<p>We do not use advertising or visitor tracking. Some fonts, photos and the map come from other companies, such as Google, so your browser contacts them to show the page. {READ_PRIVACY if STAGING else ""}Our hosting company may keep short technical records of visits.</p>
<h2>When you write to us or call us</h2>
<p>We use what you tell us to reply to you and to work on your project.</p>
{CALL_PRIVACY if STAGING else ""}<h2>When you apply for an internship or a job</h2>
<p>You sign in with Google on our application form. Google gives us your name, email address and a Google account number, so that we know who is applying. We do not see your password, and we do not get access to your Gmail, Drive, contacts or anything else in your Google account. We use these details only for your application.</p>
<p>We also keep:</p>
<ul>
<li>what you enter in the form, such as your mobile number, college, answers and sketch</li>
<li>your portfolio, if you upload it or give us a link</li>
<li>how each answer was entered: the time taken and how much was pasted</li>
<li>any suggested scores, and our decision</li>
</ul>
<p>Your answers save as you type, so we also hold applications that were started but not submitted. A cookie keeps you signed in for up to 7 days. It is not used for anything else.</p>
<h2>How we use AI</h2>
<p>When you submit, your answers may be checked by Claude, an AI service from Anthropic, for signs that AI wrote them. We may also ask it to suggest scores for your answers and sketch. We send it the questions, your answers, how they were entered and, for scoring, your sketch. We do not send it your name, contact details, college or portfolio, so please do not write them inside your answers. AI only suggests. The Principal Architect makes every decision.</p>
<h2>Who can see your application</h2>
<p>Only the directors of Madras Terrace. We do not sell your information. The companies that run the services we use, such as website hosting, Google and Anthropic, handle it for us so that the form can work.</p>
<h2>How long we keep it</h2>
<p>We delete applications from this website 12 months after they were started. If we shortlist you, we may keep yours for longer.</p>
<h2>To see, correct or delete your information</h2>
<p>Write to {mail} from the email address you applied with. Tell us if you also emailed us your portfolio, so that we can delete that too.</p>
<p>Madras Terrace, #702, Anna Salai, Mount Casa Blanca, Chennai 600 006.</p>
<p>Last updated: {"1 January 2027" if STAGING else "31 December 2026"}</p>
</article>"""
    write("/privacy", layout("/privacy", "Privacy | Madras Terrace Architects, Chennai",
          "What information Madras Terrace collects through this website and its application forms, why, and how to have it deleted.", body))

def card(p):
    im = first_image(p)
    # Title first, then byline, photo and excerpt; the title link covers the whole card so a tap anywhere opens it.
    thumb = f'<div class="th">{pic(im,600,"","(max-width:760px) 100vw, 240px")}</div>' if im else ""
    return (f'<article class="post-card{"" if im else " no-th"}"><h2><a href="/post/{p["slug"]}">{esc(p["title"])}</a></h2>'
            f'<p class="meta">{esc(p["author"])} · {fmt_date(p["date"])} · {esc(p["read"])}</p>{thumb}'
            f'<p class="ex">{esc(excerpt(p))}</p><span class="more" aria-hidden="true">Read more &rarr;</span></article>')

def feed_page(path, title, desc, posts, heading=None, active_cat=None):
    cats = '<a href="/explore"%s>All</a>' % (' aria-current="true"' if active_cat is None and path == "/explore" else "") + "".join(
        f'<a href="/explore/categories/{s}"{" aria-current=\"true\"" if active_cat == s else ""}>{n}</a>' for n, s in CATS)
    h = f"<h1>{esc(heading)}</h1>" if heading else '<h1 class="sr">Explore</h1><p class="sub">Interesting Practical Experiences from our own Architecture Projects</p>'
    body = f'<section class="wrap feed">{h}<nav class="cats" aria-label="Categories">{cats}</nav>' + "".join(card(p) for p in posts) + "</section>"
    write(path, layout(path, title, desc, body, active="/explore"))

def page_explore():
    feed_page("/explore", "Explore: Lessons from Our Architecture Projects | Madras Terrace",
              "Interesting Practical Experiences from our own Architecture Projects in construction, interiors and renovation across Chennai, Tamil Nadu, South India.", POSTS)
    for n, s in CATS:
        feed_page(f"/explore/categories/{s}", f"{n} | Madras Terrace", f"{n} articles from Madras Terrace Architects, Chennai: practical lessons from real building projects.",
                  [p for p in POSTS if n in p["cats"]], heading=n, active_cat=s)
    tags = {}
    for p in POSTS:
        for t in p["tags"]:
            tags.setdefault(t, []).append(p)
    for t, ps in tags.items():
        feed_page(f"/explore/tags/{slugify(t)}", f"{t} | Madras Terrace", f"Posts tagged {t} on Madras Terrace Architects.", ps, heading=t)
    return tags

# After every article, hidden until the JS below finds that it has been read. Staging only, like the page it opens.
CALL_LINK = f'<aside class="readon" id="readon" hidden><p>Planning to build or renovate?</p><a class="btn" href="{CUSTOMER_PATH}">Talk to us about your project</a></aside>'

def page_posts():
    for p in POSTS:
        im = first_image(p)
        meta = f'{esc(p["author"])}<br>{fmt_date(p["date"])} · {esc(p["read"])}'
        upd = f'<br>Updated: {fmt_date(p["updated"])}' if p.get("updated") else ""
        chips = "".join(f'<a href="/explore/categories/{s}">{n}</a>' for n, s in CATS if n in p["cats"]) + \
                "".join(f'<a href="/explore/tags/{slugify(t)}">{esc(t)}</a>' for t in p["tags"])
        related = [q for q in POSTS if q["slug"] != p["slug"] and set(q["cats"]) & set(p["cats"])][:3] or \
                  [q for q in POSTS if q["slug"] != p["slug"]][:3]
        rel = "".join(f'<li><a href="/post/{q["slug"]}">{esc(q["title"])}</a></li>' for q in related)
        body = (f'<article class="wrap post"><h1>{esc(p["title"])}</h1><p class="byline">{meta}{upd}</p>'
                f'{render_body(p["body"])}{CALL_LINK if STAGING else ""}<div class="chips">{chips}</div>'
                f'<aside class="related"><h3>Recent posts</h3><ul>{rel}</ul></aside></article>')
        d = excerpt(p, 155)
        ld = json.dumps({"@context": "https://schema.org", "@type": "BlogPosting", "headline": p["title"],
                         "author": {"@type": "Person", "name": p["author"]}, "datePublished": p["date"],
                         **({"dateModified": p["updated"]} if p.get("updated") else {}),
                         "description": d, **({"image": abs_url(img(im, 1200))} if im else {}),
                         "mainEntityOfPage": f"{SITE}/post/{p['slug']}",
                         "publisher": {"@type": "Organization", "@id": SITE + "/#business", "name": "Madras Terrace Architects",
                                       "logo": {"@type": "ImageObject", "url": LOGO}}})
        write(f"/post/{p['slug']}", layout(f"/post/{p['slug']}", p.get("seo", p["title"]) + " | Madras Terrace", d, body,
              og_image=abs_url(img(im, 1200)) if im else None, active="/explore", og_type="article",
              extra_head=f'<script type="application/ld+json">{ld}</script>'))

def page_404():
    fp = os.path.join(OUT, "404.html")
    open(fp, "w", encoding="utf-8").write(layout("/404", "Page not found | Madras Terrace", "Page not found.",
        '<section class="wrap"><h1>Page not found</h1><p>Try the <a href="/">home page</a> or <a href="/explore">Explore</a>.</p></section>'))

def sitemap(tags):
    urls = ["/", "/our-story", "/philosophy", "/explore", "/offerings", "/architecture", "/interiors", "/renovation",
            "/internship", "/junior-architect", "/site-engineer", "/contact-us", "/privacy"]
    urls += [f"/explore/categories/{s}" for _, s in CATS] + [f"/explore/tags/{slugify(t)}" for t in tags]
    today = datetime.date.today().isoformat()
    xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u in urls:
        xml.append(f"<url><loc>{SITE}{u if u != '/' else ''}</loc><lastmod>{today}</lastmod></url>")
    for p in POSTS:
        xml.append(f"<url><loc>{SITE}/post/{p['slug']}</loc><lastmod>{p.get('updated') or p['date']}</lastmod></url>")
    xml.append("</urlset>")
    if STAGING:
        open(os.path.join(OUT, "robots.txt"), "w").write("User-agent: *\nDisallow: /\n")
        return
    open(os.path.join(OUT, "sitemap.xml"), "w").write("\n".join(xml))
    open(os.path.join(OUT, "robots.txt"), "w").write(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n")

JS = r"""
// The button after an article shows once the article has been read: its end has been on the screen, and enough time has
// gone by for its length (two fifths of a normal reading time, 15 to 90 seconds). Only time with the page in view and in
// use counts. Worked out here only: nothing is stored or sent, and the privacy page says so.
document.addEventListener('DOMContentLoaded', function () {
  var box = document.getElementById('readon');
  if (!box) return;
  var words = box.parentNode.textContent.trim().split(/\s+/).length, need = Math.min(90, Math.max(15, words / 10));
  var spent = 0, moved = Date.now(), last = box.previousElementSibling, timer;
  ['scroll', 'pointermove', 'touchstart', 'keydown'].forEach(function (n) { addEventListener(n, function () { moved = Date.now(); }, { passive: true }); });
  var ended = false;
  timer = setInterval(function () {
    if (document.hidden) return;
    if (Date.now() - moved < 45000) spent++;
    if (last.getBoundingClientRect().bottom < innerHeight) ended = true;
    if (ended && spent >= need) { box.hidden = false; clearInterval(timer); }
  }, 1000);
});
// The page for customers: "Call me to discuss"
document.addEventListener('DOMContentLoaded', function () {
  var form = document.getElementById('callform');
  if (!form) return;
  var say = form.querySelector('.cm-say'), send = form.querySelector('[type=submit]'), since = Date.now();
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = form.elements, empty = !f.name.value.trim() ? f.name : !f.phone.value.trim() ? f.phone : null;
    say.textContent = '';
    if (empty) { say.textContent = empty === f.name ? 'Please write your name.' : 'Please write your phone number.'; empty.focus(); return; }
    send.disabled = true; send.textContent = 'Sending\u2026';
    fetch('/call/request', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: f.name.value, phone: f.phone.value, note: f.note.value, more: f.more.value, took: Date.now() - since }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw { say: j.error }; return j; }); })
      .then(function (j) {
        var p = document.createElement('p'), b = document.createElement('strong');
        p.className = 'cm-done'; p.tabIndex = -1; b.textContent = 'Thank you. We have your request.';
        p.append(b, document.createElement('br'), 'We will call you on ' + j.phone + ', today or tomorrow.');
        form.replaceWith(p); p.focus();
      })
      .catch(function (x) {
        say.textContent = x.say || 'That did not go through. Please check your internet connection and try again, or call us on +91-72000-90909.';
        send.disabled = false; send.textContent = 'Call me to discuss';
      });
  });
});
document.addEventListener('DOMContentLoaded', function () {
  // Phone menu
  var top = document.querySelector('.top'), btn = document.querySelector('.menu-btn');
  if (btn) btn.addEventListener('click', function () {
    var open = top.classList.toggle('open');
    btn.setAttribute('aria-expanded', open);
    btn.textContent = open ? 'Close' : 'Menu';
  });
  // Phones: header slides away while scrolling down and comes back on any scroll up.
  // Back-to-top button appears once the page has been scrolled a screen or so.
  var toTop = document.querySelector('.totop'), lastY = window.scrollY, ticking = false;
  function onScroll() {
    var y = window.scrollY;
    if (top) {
      var hide = y > lastY && y > 120 && !top.classList.contains('open');
      top.classList.toggle('hide', hide);
      top.classList.toggle('scrolled', y > 10);
    }
    if (toTop) toTop.classList.toggle('show', y > 700);
    lastY = y; ticking = false;
  }
  window.addEventListener('scroll', function () {
    if (!ticking) { ticking = true; requestAnimationFrame(onScroll); }
  }, { passive: true });
  if (toTop) toTop.addEventListener('click', function (e) {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    var first = document.querySelector('.brand'); if (first) first.focus({ preventScroll: true });
  });
  // Photo viewer for galleries: tap a photo, then swipe, use arrows, or press Esc
  var links = [].slice.call(document.querySelectorAll('.gallery a'));
  if (!links.length || !window.HTMLDialogElement) return;
  var d = document.createElement('dialog');
  d.className = 'lb';
  d.setAttribute('aria-label', 'Photo viewer');
  d.innerHTML = '<img alt=""><button class="pv" aria-label="Previous photo">&#8249;</button>' +
    '<button class="nx" aria-label="Next photo">&#8250;</button><button class="x" aria-label="Close">&times;</button><p class="ct"></p>';
  document.body.appendChild(d);
  var im = d.querySelector('img'), ct = d.querySelector('.ct'), i = 0;
  function show(n) {
    i = (n + links.length) % links.length;
    var a = links[i], t = a.querySelector('img');
    im.src = a.href; im.alt = t ? t.alt : '';
    ct.textContent = (i + 1) + ' / ' + links.length;
    var nx = new Image(); nx.src = links[(i + 1) % links.length].href;
  }
  links.forEach(function (a, n) {
    a.addEventListener('click', function (e) { e.preventDefault(); show(n); d.showModal(); });
  });
  d.querySelector('.pv').onclick = function () { show(i - 1); };
  d.querySelector('.nx').onclick = function () { show(i + 1); };
  d.querySelector('.x').onclick = function () { d.close(); };
  d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
  d.addEventListener('close', function () { im.removeAttribute('src'); links[i].focus(); });
  d.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft') show(i - 1);
    if (e.key === 'ArrowRight') show(i + 1);
  });
  var x0 = null;
  d.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  d.addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 40) show(i + (dx < 0 ? 1 : -1));
  });
});
"""

CSS = """
:root{--red:#9b1c1c;--accent:ACCENT;--accent-dark:DARK;--menu:MENU;--green:#d5e6a0;--blue:#87ceeb;--ink:#000;--mute:#555;--line:#e2dccf;--paper:#f9f5ec url(/img/paper-light.webp) 0 0/500px}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--paper);color:var(--ink);font:300 18px/1.55 "Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%}
img{max-width:100%;height:auto;display:block}
a{color:inherit}
strong,h1,h2,h3{font-weight:700}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}
.top{max-width:1040px;margin:0 auto;padding:14px 20px 0}
.top nav{display:flex;flex-wrap:wrap;gap:4px 28px}
.top nav a{color:var(--menu);text-decoration:none;text-transform:uppercase;font-size:15px;padding:12px 0 8px;border-top:3px solid transparent}
.top nav a:hover{border-top-color:var(--menu)}
.top nav a[aria-current]{color:#666;border-top-color:#777}
.brand{display:inline-block;margin:22px 0 10px;font:400 clamp(15px,3.4vw,21px)/1 Michroma,Verdana,sans-serif;letter-spacing:.06em;text-transform:uppercase;text-decoration:none}
.brand span{font-variant:small-caps;text-transform:none;font-size:1.05em}
.hero{display:grid;grid-template-columns:1fr 460px;gap:40px;align-items:center;padding-top:30px;padding-bottom:34px}
.hero-text{display:flex;flex-direction:column;gap:30px}
.hero-photo{margin:0}
.hero-photo img{width:100%;height:auto}
.tag{margin:0;font-size:clamp(24px,3.6vw,34px);line-height:1.25;font-weight:300;max-width:16em}
.logos{display:flex;gap:26px;align-items:center}
.logos img{min-width:0;mix-blend-mode:multiply}
main a{overflow-wrap:anywhere}
.post table{display:block;overflow-x:auto}
.split{display:grid;grid-template-columns:1fr 1.15fr}
.split .green{background:var(--green);display:flex;align-items:center;padding:34px 7vw 34px max(20px,calc((100vw - 1040px)/2 + 20px))}
.split .green h2{font-size:clamp(22px,2.6vw,30px);line-height:1.2;color:#666;margin:0}
.split .blue{background:var(--blue);padding:34px max(20px,calc((100vw - 1040px)/2 + 20px)) 14px 34px}
.split .blue p{margin:0 0 22px}
.lead{margin:36px 0 0}
.prof{margin-top:54px}
.prof h2{font-size:clamp(20px,2.4vw,25px);margin:0 0 14px}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;align-items:start}
.pair img{width:100%;height:auto;aspect-ratio:4/3;object-fit:cover}
.team{margin-top:64px;padding-bottom:30px}
.team h2{font-size:25px}
.team .with{margin-top:26px;font-weight:700}
.foot-img{margin-top:34px}
.cards,.feed{display:grid;gap:34px}
.cards{grid-template-columns:repeat(auto-fit,minmax(280px,1fr));padding:30px 0}
.card h2{font-size:22px;margin:12px 0 6px}
.card img{width:100%;aspect-ratio:4/3;object-fit:cover}
.offer .row{display:grid;grid-template-columns:1fr 1fr;grid-template-areas:"hd imgs" "tx imgs";grid-template-rows:auto 1fr;column-gap:34px;padding:34px 0;border-bottom:1px solid var(--line)}
.offer .hd{grid-area:hd}.offer .imgs{grid-area:imgs}.offer .tx{grid-area:tx}
.offer .row>*,.hero>*{min-width:0}
.offer .hd h3{margin:0 0 12px}
.offer h2{font-size:28px;margin:0 0 12px}
.offer h3{margin:18px 0 8px}
.offer .imgs{display:grid;grid-template-columns:minmax(0,1fr);gap:14px}
.more{font-weight:700;color:var(--accent)}
.offer .links{padding-left:20px;margin:0 0 10px}
.offer .links li{margin:0 0 6px}
.gallery{columns:3 260px;column-gap:14px;padding:24px 0}
.gallery a{display:block;break-inside:avoid;margin:0 0 14px}
.reno h1{font-size:34px;margin:30px 0 6px}
.contact{padding-top:30px;padding-bottom:50px}
.contact p{margin:0 0 20px}
.gform{width:100%;height:1500px;border:0}
.feed{padding-top:24px;padding-bottom:50px}
.feed .sub{margin:0;color:var(--mute)}
.feed h1{margin:10px 0 0;font-size:32px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-9999px;top:0;background:#fff;padding:10px 14px;z-index:10}
.skip:focus{left:10px}
a:focus-visible,iframe:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.cats{display:flex;flex-wrap:wrap;gap:8px 22px}
.cats a{text-decoration:none;color:var(--mute);padding:4px 0;border-bottom:2px solid transparent}
.cats a[aria-current]{color:var(--ink);border-bottom-color:var(--accent)}
.post-card{position:relative;display:grid;grid-template-columns:240px 1fr;grid-template-areas:"th title" "th meta" "th ex" "th more" "th .";
 grid-template-rows:auto auto auto auto 1fr;column-gap:22px;padding-bottom:30px;border-bottom:1px solid var(--line)}
.post-card.no-th{grid-template-columns:1fr;grid-template-areas:"title" "meta" "ex" "more"}
.post-card h2{grid-area:title;font-size:24px;margin:2px 0 6px;line-height:1.2}
.post-card h2 a{text-decoration:none}
.post-card h2 a::after{content:"";position:absolute;inset:0}
.post-card:hover h2 a{text-decoration:underline}
.post-card .meta{grid-area:meta;margin:0 0 10px}
.post-card .th{grid-area:th}
.post-card .ex{grid-area:ex;margin:0 0 8px}
.post-card .more{grid-area:more;font-weight:700;color:var(--accent)}
.post-card:has(a:focus-visible){outline:3px solid var(--accent);outline-offset:4px}
.post-card h2 a:focus-visible{outline:none}
.th img{width:100%;aspect-ratio:4/3;object-fit:cover}
.meta{font-size:14px;color:var(--mute)}
.post{max-width:780px;padding-top:30px;padding-bottom:50px}
.post h1{font-size:clamp(26px,4vw,38px);line-height:1.15;margin:0 0 12px}
.byline{color:var(--mute);font-size:15px;margin:0 0 26px}
.post h2{font-size:24px;margin:34px 0 10px}
.post p{margin:0 0 18px}
.post ul,.post ol{margin:0 0 22px;padding-left:26px}
.post li{margin:0 0 8px}
.post figure{margin:26px 0}
.post figcaption,.cap{font-size:15px;color:var(--mute);margin-top:6px}
.video{position:relative;aspect-ratio:16/9;margin:26px 0}
.video iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.tablewrap{overflow-x:auto;margin:0 0 24px}
table{border-collapse:collapse;width:100%;font-size:16px}
th,td{border:1px solid #ccc;padding:8px 10px;text-align:left;vertical-align:top}
th{background:#efe8d9}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:34px}
.chips a{border:1px solid #bbb;padding:5px 12px;text-decoration:none;font-size:14px;border-radius:2px}
.readon{margin:38px 0 0;padding:22px 24px 24px;border:1px solid #c5d592;border-left:4px solid var(--accent);background:#f5f8e6;animation:readon .6s}
.readon[hidden]{display:none}.readon p{margin:0 0 14px;font-size:20px;font-weight:700}
.readon .btn{display:inline-block;font-weight:700;font-size:17px;line-height:1.2;background:var(--accent);color:#fff;border:1px solid var(--accent);border-radius:3px;padding:14px 24px;text-decoration:none}.readon .btn:hover{background:var(--accent-dark)}
@keyframes readon{from{opacity:0}}
.customer{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:20px 54px;padding-top:30px;padding-bottom:50px;align-items:start}
.customer h1{font-size:clamp(28px,4vw,38px);line-height:1.15;margin:0 0 14px}
.customer .cu-text h2{font-size:23px;margin:30px 0 8px}.customer p{margin:0 0 14px}
.customer figure{margin:24px 0 0}.customer figure img{width:100%;aspect-ratio:16/10;object-fit:cover}
.customer ul{margin:0;padding-left:22px}.customer li{margin:0 0 7px}
.cu-form{position:sticky;top:20px}.cu-else{font-size:16px;color:var(--mute)}
@media (max-width:760px){.customer{grid-template-columns:minmax(0,1fr)}.cu-form{position:static}}
@media (prefers-reduced-motion:reduce){.readon{animation:none}}
.related{margin-top:40px;border-top:1px solid var(--line);padding-top:16px}
.related h3{font-size:18px;margin:0 0 8px}
.related ul{padding-left:20px}
/* Our Story: recycled paper, leaves at the edges, water along the bottom */
.storybook{background:#f4eddf url(/img/story-paper.webp) 0 0/500px;position:relative;isolation:isolate;overflow-x:clip}
.storybook::after{content:"";position:absolute;z-index:-1;left:0;right:0;bottom:0;height:400px;background:url(/img/story-water.webp) 50% 100%/max(100%,1440px) 400px no-repeat}
.storybook footer{margin-top:0;border-top:0;color:#14262f;padding-top:60px}
.leaf{position:absolute;z-index:-1;pointer-events:none;background-size:contain;background-repeat:no-repeat}
.leaf-top{top:0;right:0;width:min(31vw,470px);aspect-ratio:900/760;background-image:url(/img/story-leaves-top.webp)}
.leaf-side{top:820px;left:0;width:min(19vw,330px);aspect-ratio:620/900;background-image:url(/img/story-leaves-side.webp)}
.leaf-right{top:1560px;right:0;width:min(19vw,330px);aspect-ratio:620/900;background-image:url(/img/story-leaves-side.webp);transform:scaleX(-1)}
.story{padding-top:64px;font-size:19px;line-height:1.75}
.story .col{max-width:720px;margin:0 auto;padding:0 20px}
.story h1{margin:0 0 40px;font-size:clamp(28px,4vw,38px);line-height:1.2;letter-spacing:.08em;text-transform:uppercase}
.story p{margin:0 0 30px}
.story .intro{font-size:clamp(21px,2.4vw,25px);line-height:1.55;margin-bottom:56px}
.story figure{margin:0}
.story img{width:100%;height:auto;object-fit:cover;filter:saturate(.68) sepia(.12);mix-blend-mode:multiply}
.story .nod{width:250px;margin:0 0 28px}
.story .nod img{filter:saturate(.55) sepia(.12) opacity(.82)}
.story .beside{max-width:1040px;margin:0 auto 34px;padding:0 20px 0 clamp(20px,calc(50% - 340px),180px);display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:44px;align-items:center}
.story .court{margin:56px 0;max-width:500px}
.story .inside{margin:56px 0}
.story .full{margin-top:80px}
.story .full img{aspect-ratio:1572/816}
.story .close{text-align:center;padding:64px 20px 56px}
.story .who{margin:0 0 12px;color:#333}
.storybook .top nav a[aria-current]{color:#5f5f5f}
.story .motto{margin:0;font-size:clamp(23px,3vw,32px);line-height:1.4;text-wrap:balance}
.menu-btn{display:none}
.chat{position:fixed;right:16px;bottom:18px;z-index:31;display:flex;align-items:center;gap:8px;height:46px;padding:0 18px 0 14px;border-radius:23px;background:var(--accent);color:#fff;text-decoration:none;font-size:16px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.chat:hover,.chat:focus-visible{background:var(--accent-dark);color:#fff}
.chat b{font-weight:400}
.chat~.totop{bottom:76px}
@media (max-width:700px){.chat span{display:none}}
.callme{max-width:560px;margin:0 0 20px;padding:24px 24px 26px;border:1px solid #c5d592;border-left:4px solid var(--accent);background:#f5f8e6}
.callme p{margin:0 0 14px}
.callme h2{font-size:23px;line-height:1.3;margin:0 0 8px}
.callme .btn{display:block;font:700 17px/1.2 "Helvetica Neue",Helvetica,Arial,sans-serif;background:var(--accent);color:#fff;border:1px solid var(--accent);border-radius:3px;padding:14px 24px;cursor:pointer}
.callme .btn:hover{background:var(--accent-dark)}.callme .btn[disabled]{opacity:.5;cursor:default}
html:not(.js) .callme{display:none}
.callme label{display:block;font-weight:700;margin:16px 0 5px}.callme label span{font-weight:300}
.callme input,.callme textarea{display:block;width:100%;font:inherit;font-size:17px;color:var(--ink);background:#fff;border:1px solid #8d867a;border-radius:3px;padding:11px 12px;min-height:46px;resize:vertical}
.callme :is(input,textarea),.callme .cm-done{scroll-margin-top:110px}
.callme small{display:block;font-size:15px;line-height:1.45;color:var(--mute);margin:7px 0 0}
.callme :is(input,textarea,button):focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.callme .cm-more{position:absolute;left:-9999px}
.callme .cm-say{color:var(--red);font-weight:700;margin:16px 0}
.callme .cm-done{margin:0;outline:none}
@media print{.chat,.totop{display:none}}
.totop{position:fixed;right:16px;bottom:18px;z-index:30;width:46px;height:46px;border-radius:50%;background:var(--accent);color:#fff;
 display:flex;align-items:center;justify-content:center;font-size:22px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.25);
 opacity:0;visibility:hidden;transform:translateY(10px);transition:opacity .2s,transform .2s,visibility .2s}
.totop.show{opacity:1;visibility:visible;transform:none}
.map{width:100%;height:360px;border:0;margin:6px 0 8px}
.lb{border:0;padding:0;margin:0;width:100vw;height:100vh;max-width:none;max-height:none;background:rgba(0,0,0,.92);color:#fff}
.lb::backdrop{background:rgba(0,0,0,.92)}
.lb img{position:absolute;inset:0;margin:auto;max-width:94vw;max-height:84vh;width:auto;height:auto;object-fit:contain;touch-action:pan-y}
.lb button{position:absolute;background:none;border:0;color:#fff;font:300 44px/1 sans-serif;padding:14px 18px;cursor:pointer}
.lb .x{top:4px;right:6px;font-size:40px}
.lb .pv{left:0;top:50%;transform:translateY(-50%)}
.lb .nx{right:0;top:50%;transform:translateY(-50%)}
.lb .ct{position:absolute;bottom:14px;left:0;right:0;text-align:center;font-size:15px;color:#ccc}
footer{margin-top:30px;padding:26px 20px;text-align:center;font-size:14px;color:var(--mute);border-top:1px solid var(--line)}
footer a{color:inherit}
@media (max-width:760px){.split{grid-template-columns:1fr}.split .green,.split .blue{padding:28px 20px}.offer .row{grid-template-columns:minmax(0,1fr);grid-template-areas:"hd" "imgs" "tx";grid-template-rows:none}.offer .imgs{margin-bottom:18px}.post-card{grid-template-columns:1fr;grid-template-areas:"title" "meta" "th" "ex" "more";grid-template-rows:none}
 .post-card .th{margin:0 0 12px}
 .top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;padding-top:6px;
  position:sticky;top:0;z-index:20;background:var(--paper);transition:transform .25s,box-shadow .25s}
 .top.scrolled{box-shadow:0 1px 6px rgba(0,0,0,.12)}
 .top.hide{transform:translateY(-100%)}
 .top.open{max-height:100vh;overflow-y:auto}
 .brand{order:1;margin:14px 12px 14px 0;flex:1 1 0;min-width:0}
 .menu-btn{order:2;display:block;flex:none;background:none;border:1px solid var(--menu);color:var(--menu);font-family:inherit;font-size:14px;line-height:1;text-transform:uppercase;letter-spacing:.05em;padding:10px 14px;border-radius:2px}
 .top nav{order:3;width:100%;flex-direction:column;gap:0;padding-bottom:8px}
 .js .top nav{display:none}
 .js .top.open nav{display:flex}
 .top nav a{border-top:0;border-bottom:1px solid var(--line);padding:13px 0}
 .storybook .top{background:#f4eddf url(/img/story-paper.webp) 0 0/500px}
 .storybook::after{height:330px;background-position:-70px 100%;background-size:1200px 330px}
 .leaf-top{top:62px;width:150px}
 .leaf-side,.leaf-right{display:none}
 .story .beside figure{position:relative}
 .story .beside figure::after{content:"";position:absolute;left:calc(100% + 10px);bottom:0;width:calc((100vw - 40px)*.3 + 10px);aspect-ratio:620/900;background:url(/img/story-leaves-side.webp) 0 0/contain no-repeat;transform:scaleX(-1)}
 .story{padding-top:34px;font-size:18px;line-height:1.7}
 .story .nod{width:200px;margin-bottom:18px}
 .story h1{margin-bottom:28px}.story .intro{margin-bottom:36px}
 .story .beside{display:block;padding:0 20px;margin-bottom:0}
 .story .beside figure{width:70%;margin:10px 0 40px}
 .story .court,.story .inside{margin:40px 0}.story .full{margin-top:50px}
 .story .full img{aspect-ratio:8/5;object-position:32% 50%}
 .hero{grid-template-columns:1fr;gap:24px;padding-top:14px}
 .hero-photo{margin:0 -20px}
 .hero-photo img{aspect-ratio:4/5;object-fit:cover;object-position:50% 45%}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.top,.totop{transition:none}}
"""
# Menu, links and buttons: green instead of red, asked for on 1 Jan 2027. Red (--red) stays for errors and warnings.
# On staging only until it may go live: then use the green for both.
ACCENT = ("#4f6420", "#3d4e18", "#1f7d1f") if STAGING else ("#9b1c1c", "#7d1515", "#9b1c1c")  # links and buttons, pressed, menu
CSS = CSS.replace("ACCENT", ACCENT[0]).replace("DARK", ACCENT[1]).replace("MENU", ACCENT[2])

def main():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    open(os.path.join(OUT, "style.css"), "w").write(CSS.strip() + "\n")
    open(os.path.join(OUT, "site.js"), "w").write(JS.strip() + "\n")
    shutil.copytree(os.path.join(ROOT, "static"), OUT, dirs_exist_ok=True)  # self-hosted files (photos not on Wix)
    global CSS_VER
    import hashlib
    CSS_VER = hashlib.sha1((CSS + JS).encode()).hexdigest()[:8]
    page_home(); page_story(); page_philosophy(); page_offerings()
    page_gallery("/architecture", "Architecture Projects in Chennai | Madras Terrace",
                 "Houses, commercial buildings and institutions designed by Madras Terrace Architects, Chennai.", ARCH,
                 "Architecture projects", "Architecture project by Madras Terrace")
    page_gallery("/interiors", "Interior Design Projects in Chennai | Madras Terrace",
                 "Interior design for homes, offices and showrooms by Madras Terrace Architects, Chennai.", INT,
                 "Interior design projects", "Interior design by Madras Terrace")
    # /projects is hidden for now: server.js redirects it to /offerings
    page_renovation(); page_forms(); page_contact(); page_customer(); page_privacy()
    tags = page_explore(); page_posts(); page_404(); sitemap(tags)
    # every menu link must have a page
    missing = [h for _, h in NAV if not os.path.exists(os.path.join(OUT, h.strip("/"), "index.html"))]
    if missing:
        raise SystemExit(f"menu links without a page: {missing}")
    n = sum(len(f) for _, _, f in os.walk(OUT))
    print(f"built {n} files, {len(POSTS)} posts")

if __name__ == "__main__":
    main()
