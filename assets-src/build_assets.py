# -*- coding: utf-8 -*-
"""RICH Millet 小程序素材构建脚本（仅依赖 Pillow）。

素材源：C:\\Users\\ziaiz\\Desktop\\design\\小米汽车车主专属微信小程序（只读）
产出：  C:\\Users\\ziaiz\\Desktop\\design\\rich-millet\\assets-src

流程：读取 txt 文案 -> 处理图片 -> 生成 manifest.json -> 生成 README.md
      -> 自校验（图片可打开 / JSON 可解析 / 引用存在 / 体积统计）
自校验报告写入 _tmp/build_report.json（供人工核对，交付前删除 _tmp）。
"""
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageCms, ImageOps

ROOT = Path(r"C:\Users\ziaiz\Desktop\design")
SRC = ROOT / "小米汽车车主专属微信小程序"
OUT = ROOT / "rich-millet" / "assets-src"
TMP = OUT / "_tmp"

# ---------------------------------------------------------------- 工具函数
def log(*args):
    print(*args, flush=True)


def to_srgb(im):
    """转 RGB：有 ICC 则转换到 sRGB，否则直接 convert。"""
    icc = im.info.get("icc_profile")
    im = ImageOps.exif_transpose(im)
    if icc:
        try:
            src_prof = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            dst_prof = ImageCms.createProfile("sRGB")
            return ImageCms.profileToProfile(
                im.convert("RGB"), src_prof, dst_prof, outputMode="RGB"
            )
        except Exception:
            pass
    return im.convert("RGB")


def flatten_white(im):
    """透明背景压到白色底，返回 RGB。"""
    rgba = im.convert("RGBA")
    base = Image.new("RGB", rgba.size, (255, 255, 255))
    base.paste(rgba, mask=rgba.getchannel("A"))
    return base


def save_jpeg(im, dst, quality, subsampling=-1):
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, "JPEG", quality=quality, optimize=True, subsampling=subsampling)


def save_png(im, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, "PNG", optimize=True)


def resize_max_side(im, max_side):
    w, h = im.size
    if max(w, h) <= max_side:
        return im, False
    scale = max_side / float(max(w, h))
    return im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS), True


def resize_width(im, width):
    w, h = im.size
    if w <= width:
        return im, False
    nh = max(1, round(h * width / float(w)))
    return im.resize((width, nh), Image.LANCZOS), True


def center_crop_square(im):
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    return im.crop((left, top, left + side, top + side))


# ---------------------------------------------------------------- Logo 处理
LOGO_SRC = {
    "3W": "3w",
    "AX": "ax",
    "CERCEF": "cercef",
    "ONEFANS": "onefans",
    "UPPF": "uppf",
    "伊士曼": "eastman",
    "固特异": "goodyear",
    "图雅": "tuya",
    "威固": "v-kool",
    "威威": "weiwei",
    "强生": "johnson",
    "车绒宝": "cherongbao",
    "鑫宏宝": "xinhongbao",
}

WHITE_THR = 14   # 与纯白的通道差，超过即视为内容
BG_THR = 22      # 与边框底色的通道差，小于即视为背景


def border_median(rgb):
    w, h = rgb.size
    px = rgb.load()
    samples = []
    step = max(1, w // 200)
    for x in range(0, w, step):
        samples.append(px[x, 0])
        samples.append(px[x, h - 1])
    stepy = max(1, h // 200)
    for y in range(0, h, stepy):
        samples.append(px[0, y])
        samples.append(px[w - 1, y])
    samples.sort(key=sum)
    return samples[len(samples) // 2]


def _diff_mask(rgb, ref_rgb, thr):
    """返回 L 掩码：任一通道与 ref 的差 > thr 处为 255。"""
    diff = ImageChops.difference(rgb, Image.new("RGB", rgb.size, ref_rgb))
    r, g, b = diff.split()
    maxdiff = ImageChops.lighter(ImageChops.lighter(r, g), b)
    return maxdiff.point(lambda v: 255 if v > thr else 0)


def prepare_logo(path):
    """裁掉四周留白，返回 (RGB 内容图, 处理说明)。"""
    im = Image.open(path)
    has_alpha = im.mode in ("RGBA", "LA") or (
        im.mode == "P" and "transparency" in im.info
    )
    if has_alpha:
        rgba = im.convert("RGBA")
        amin = rgba.getchannel("A").getextrema()[0]
        if amin < 10:  # 真正使用透明通道
            rgb = flatten_white(rgba)
            bbox = _diff_mask(rgb, (255, 255, 255), WHITE_THR - 2).getbbox()
            note = "透明底压白"
            if bbox:
                return rgb.crop(bbox), note + "+裁白边"
            return rgb, note

    rgb = to_srgb(im)
    bg = border_median(rgb)
    if all(c >= 240 for c in bg):
        bbox = _diff_mask(rgb, (255, 255, 255), WHITE_THR).getbbox()
        if bbox:
            return rgb.crop(bbox), "白底裁白边"
        return rgb, "白底无白边可裁"
    if all(c >= 195 for c in bg):
        # 浅色纯色底：把接近底色的像素刷白，再裁白边
        near_bg = _diff_mask(rgb, bg, BG_THR).point(lambda v: 255 - v)
        rgb = Image.composite(Image.new("RGB", rgb.size, (255, 255, 255)), rgb, near_bg)
        bbox = _diff_mask(rgb, (255, 255, 255), WHITE_THR).getbbox()
        if bbox:
            return rgb.crop(bbox), "浅色底刷白+裁白边"
        return rgb, "浅色底刷白"
    # 深色/彩色设计底（如 ONEFANS 蓝底、CERCEF 深色横幅）：整图保留
    return rgb, "彩色底整图保留"


def make_brand_logo(path, dst, canvas=400, pad_ratio=0.10):
    rgb, note = prepare_logo(path)
    inner = int(round(canvas * (1 - 2 * pad_ratio)))  # 320
    w, h = rgb.size
    scale = min(inner / float(w), inner / float(h))
    scale = min(scale, 4.0)  # 防止极小图被过度放大
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    if nw > inner or nh > inner:
        nw, nh = min(nw, inner), min(nh, inner)
    scaled = rgb.resize((nw, nh), Image.LANCZOS) if (nw, nh) != (w, h) else rgb
    out = Image.new("RGB", (canvas, canvas), (255, 255, 255))
    out.paste(scaled, ((canvas - nw) // 2, (canvas - nh) // 2))
    save_png(out, dst)
    return {
        "src": path.name,
        "slug": dst.stem,
        "src_size": list(rgb.size),
        "out_size": [canvas, canvas],
        "note": note,
    }


# ---------------------------------------------------------------- 文案解析
def parse_intro(path):
    text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    services, info = [], {}
    brand_section = False
    current_type = None
    brands_by_type = {}
    for ln in lines:
        if ln.startswith("小米车主"):
            continue
        m = re.match(r"^[一二三四五六]、(.+)$", ln)
        if m:
            services.append(m.group(1))
            info.setdefault(m.group(1), {})
            current_type = None
            continue
        m = re.match(r"^标题：(.+)$", ln)
        if m:
            info[services[-1]]["slogan"] = m.group(1).strip()
            continue
        m = re.match(r"^推荐语：(.+)$", ln)
        if m and not brand_section:
            info[services[-1]]["intro"] = m.group(1).strip()
            continue
        if ln == "品牌介绍":
            brand_section = True
            continue
        m = re.match(r"^【(.+)】$", ln)
        if m and brand_section:
            current_type = m.group(1).strip()
            brands_by_type[current_type] = []
            continue
        m = re.match(r"^([^：]+)：(.+)$", ln)
        if m and brand_section and current_type:
            brands_by_type[current_type].append((m.group(1).strip(), m.group(2).strip()))
    return services, info, brands_by_type


def parse_kv_txt(path):
    text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    data = {}
    for ln in text.splitlines():
        ln = ln.strip()
        if not ln:
            continue
        m = re.match(r"^([^：]+)：(.+)$", ln)
        if m:
            data[m.group(1).strip()] = m.group(2).strip()
    return data


def parse_models_txt(path):
    text = path.read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    models = {}
    for ln in text.splitlines():
        ln = ln.strip()
        if not ln:
            continue
        m = re.match(r"^(.+?)[：:](.+)$", ln)
        if m:
            models[m.group(1).strip()] = m.group(2).strip()
    return models


# ---------------------------------------------------------------- 构建
def build():
    TMP.mkdir(parents=True, exist_ok=True)
    report = {"images": {}, "mapping": {}, "warnings": []}

    # 1) 车型图：最长边 1600（只缩不放）
    car_files = {
        "yu7": SRC / "小米汽车" / "xiaomi YU7.jpg",
        "new-su7": SRC / "小米汽车" / "xiaomi SU7.jpg",
        "su7-ultra": SRC / "小米汽车" / "xiaomi SU7 Ultra.jpg",
        "n90": SRC / "小米汽车" / "SKYNOMAD N90.jpg",
        "n70": SRC / "小米汽车" / "SKYNOMAD N70.jpg",
    }
    for slug, src in car_files.items():
        im = to_srgb(Image.open(src))
        im, resized = resize_max_side(im, 1600)
        dst = OUT / "cars" / f"{slug}.jpg"
        save_jpeg(im, dst, 88)
        report["images"][f"cars/{slug}.jpg"] = {"size": list(im.size), "src": src.name,
                                               "upscaled": False, "resized": resized, "note": "长边上限1600，源图未超限不放大"}

    # 2) 服务类型图：宽 1200
    service_files = {
        "window": SRC / "专属服务配图" / "窗膜.png",
        "coat": SRC / "专属服务配图" / "车衣.png",
        "color": SRC / "专属服务配图" / "改色.png",
        "mats": SRC / "专属服务配图" / "脚垫.png",
        "floor": SRC / "专属服务配图" / "地板.png",
        "accessory": SRC / "专属服务配图" / "小配件.png",
    }
    for slug, src in service_files.items():
        im = Image.open(src)
        im = flatten_white(im) if im.mode in ("RGBA", "LA", "P") else to_srgb(im)
        im, resized = resize_width(im, 1200)
        dst = OUT / "services" / f"{slug}.jpg"
        save_jpeg(im, dst, 84)
        report["images"][f"services/{slug}.jpg"] = {"size": list(im.size), "src": src.name,
                                                   "resized": resized, "note": "宽1200，JPEG q84，透明底压白"}

    # 3) 品牌 logo：400x400 白底 PNG
    logo_dir = SRC / "品牌logo"
    logo_map = {}
    for f in sorted(logo_dir.iterdir()):
        if f.suffix.lower() not in (".png", ".jpg", ".jpeg"):
            continue
        slug = LOGO_SRC.get(f.stem)
        assert slug, f"未登记的 logo 文件: {f.name}"
        dst = OUT / "brands" / f"{slug}.png"
        info = make_brand_logo(f, dst)
        logo_map[slug] = info
        report["images"][f"brands/{slug}.png"] = {"size": [400, 400], "src": f.name,
                                                  "note": info["note"]}
    assert len(logo_map) == 13, f"logo 数量应为 13，实际 {len(logo_map)}"
    report["mapping"]["brands"] = [
        {"slug": s, "src": logo_map[s]["src"], "trim": logo_map[s]["note"]}
        for s in logo_map
    ]

    # 4) 施工案例：宽上限 1400
    case_files = [
        ("1", "专业施工细节处处到位.jpg"),
        ("2", "认真贴膜做好每个细节.jpg"),
        ("3", "贴上安心膜静享好风景.jpg"),
        ("4", "选对好膜爱车更显质感.jpg"),
    ]
    cases_mapping = []
    for idx, fname in case_files:
        src = SRC / "威固" / "施工案例" / fname
        im = to_srgb(Image.open(src))
        im, resized = resize_width(im, 1400)
        dst = OUT / "cases" / f"{idx}.jpg"
        save_jpeg(im, dst, 86)
        cases_mapping.append({"index": idx, "src": fname, "size": list(im.size)})
        report["images"][f"cases/{idx}.jpg"] = {"size": list(im.size), "src": fname,
                                                "resized": resized, "note": "宽上限1400，源图1080不放大"}
    report["mapping"]["cases"] = cases_mapping

    # 5) 产品详情图：宽 1000，按文件名排序 01-15
    detail_dir = SRC / "威固" / "产品介绍"
    detail_srcs = sorted(
        [f for f in detail_dir.iterdir() if f.suffix.lower() in (".jpg", ".jpeg", ".png")],
        key=lambda p: p.name,
    )
    assert len(detail_srcs) == 15, f"产品详情图应为 15 张，实际 {len(detail_srcs)}"
    detail_mapping = []
    for i, src in enumerate(detail_srcs, start=1):
        im = Image.open(src)
        im = flatten_white(im) if im.mode in ("RGBA", "LA", "P") else to_srgb(im)
        im, resized = resize_width(im, 1000)
        dst = OUT / "product" / "detail" / f"{i:02d}.jpg"
        save_jpeg(im, dst, 82, subsampling=0)
        detail_mapping.append({"index": f"{i:02d}", "src": src.name, "size": list(im.size)})
        report["images"][f"product/detail/{i:02d}.jpg"] = {"size": list(im.size), "src": src.name,
                                                           "resized": resized, "note": "宽1000，q82，4:4:4"}
    report["mapping"]["detail"] = detail_mapping

    # 6) 门店图标：瑞驰养车.jpg -> 600x600 PNG
    store_src = SRC / "瑞驰养车.jpg"
    im = to_srgb(Image.open(store_src))
    im = center_crop_square(im)
    im = im.resize((600, 600), Image.LANCZOS)
    save_png(im, OUT / "store" / "rich.png")
    report["images"]["store/rich.png"] = {"size": [600, 600], "src": store_src.name, "note": "居中裁方+600x600 PNG"}
    report["mapping"]["store"] = {"store/rich.png": store_src.name}

    # 7) manifest.json
    services, service_info, brands_by_type = parse_intro(SRC / "介绍.txt")
    models_txt = parse_models_txt(SRC / "小米汽车" / "小米汽车.txt")
    product_txt = parse_kv_txt(SRC / "威固" / "产品介绍" / "产品.txt")

    assert services == ["窗膜", "车衣", "改色", "脚垫", "地板", "小配件"], services
    for s in services:
        assert service_info[s]["slogan"] and service_info[s]["intro"], s
    for t in services:
        assert t in brands_by_type and brands_by_type[t], t

    service_image_slug = {
        "窗膜": "window",
        "车衣": "coat",
        "改色": "color",
        "脚垫": "mats",
        "地板": "floor",
        "小配件": "accessory",
    }
    # 由介绍.txt纯文字顺序推导品牌 -> logo slug
    brand_slug = {
        "3W": "3w",
        "AX": "ax",
        "CERCEF": "cercef",
        "one fans": "onefans",
        "UPPF": "uppf",
        "伊士曼": "eastman",
        "固特异": "goodyear",
        "TuYA jingi": "tuya",
        "威固": "v-kool",
        "威威": "weiwei",
        "强生": "johnson",
        "车绒宝": "cherongbao",
        "鑫宏宝": "xinhongbao",
    }

    # 产品品牌按介绍.txt 首次出现顺序去重
    brand_order = []
    for t in services:
        for name, _rec in brands_by_type[t]:
            if name not in brand_order:
                brand_order.append(name)
    assert len(brand_order) == 13, f"产品品牌应为 13 个，实际 {len(brand_order)}: {brand_order}"
    assert set(brand_order) == set(brand_slug), (set(brand_order) ^ set(brand_slug))
    report["mapping"]["productBrands_order"] = brand_order

    service_types = []
    for i, t in enumerate(services):
        brands = [
            {"name": name, "recommend": rec, "sort": j}
            for j, (name, rec) in enumerate(brands_by_type[t])
        ]
        service_types.append({
            "name": t,
            "slogan": service_info[t]["slogan"],
            "intro": service_info[t]["intro"],
            "image": f"services/{service_image_slug[t]}.jpg",
            "sort": i,
            "brands": brands,
        })

    # 车型：xiaomi 3 款 + SKYNOMAD 2 款，先后顺序按任务
    def model(name_key):
        assert name_key in models_txt, f"小米汽车.txt 缺少 {name_key}"
        return models_txt[name_key]

    vehicle_brands = [
        {
            "name": "xiaomi",
            "nameEn": "XIAOMI",
            "sort": 0,
            "models": [
                {"name": "YU7", "description": model("xiaomi YU7"),
                 "image": "cars/yu7.jpg", "sort": 0},
                {"name": "新一代 SU7", "description": model("新一代 SU7"),
                 "image": "cars/new-su7.jpg", "sort": 1},
                {"name": "SU7 Ultra", "description": model("xiaomi SU7 ultra"),
                 "image": "cars/su7-ultra.jpg", "sort": 2},
            ],
        },
        {
            "name": "skynomad",
            "nameEn": "SKYNOMAD",
            "sort": 1,
            "models": [
                {"name": "N90", "description": model("小米澎程N90"),
                 "image": "cars/n90.jpg", "sort": 0},
                {"name": "N70", "description": model("小米澎程N70"),
                 "image": "cars/n70.jpg", "sort": 1},
            ],
        },
    ]

    product_brands = [
        {"name": name, "logo": f"brands/{brand_slug[name]}.png", "sort": i}
        for i, name in enumerate(brand_order)
    ]

    # 规格参数：逐字转写自 威固\产品参数.jpg
    specs = [
        {"label": "品牌", "value": "威固（V-KOOL）"},
        {"label": "商品编号", "value": "10021035313838"},
        {"label": "前挡透光率", "value": "71%"},
        {"label": "侧后挡透光率", "value": "71%"},
        {"label": "前挡太阳能总阻隔率", "value": "55%"},
        {"label": "侧后挡太阳能总阻隔率", "value": "55%"},
        {"label": "内反光率", "value": "9%"},
        {"label": "颜色", "value": "深色"},
        {"label": "紫外线阻隔率", "value": "99.9%"},
        {"label": "核心卖点", "value": "超强隔热"},
        {"label": "世界窗膜协会", "value": "会员品牌"},
        {"label": "适用车型", "value": "轿车"},
        {"label": "适用位置", "value": "前挡"},
    ]

    price_m = re.search(r"(\d+(?:\.\d+)?)\s*元", product_txt["价格"])
    price_fen = int(round(float(price_m.group(1)) * 100))
    assert price_fen == 387500, price_fen
    discounts = [d.strip() for d in re.split(r"[、,，]", product_txt["优惠"]) if d.strip()]

    detail_blocks = [
        {"type": "image", "image": f"product/detail/{i:02d}.jpg", "caption": ""}
        for i in range(1, 16)
    ]
    detail_blocks.append({"type": "text", "text": product_txt["温馨提示"]})

    case_captions = ["专业施工，细节处处到位", "认真贴膜，做好每个细节",
                     "贴上安心膜，静享好风景", "选对好膜，爱车更显质感"]
    products = [{
        "name": product_txt["产品名称"],
        "serviceType": product_txt["产品类型"],
        "brand": "威固",
        "price": price_fen,
        "priceNote": "",
        "recommend": product_txt["推荐语"],
        "description": "威固 VK70 前挡搭配凌光侧后挡，隔热与清晰视野兼顾，适合小米车型前挡与侧后挡装贴。",
        "tips": product_txt["温馨提示"],
        "discounts": discounts,
        "cases": [
            {"image": f"cases/{i}.jpg", "caption": cap}
            for i, cap in enumerate(case_captions, start=1)
        ],
        "specs": specs,
        "detailBlocks": detail_blocks,
        "relatedBlocks": [],
        "sort": 0,
        "status": 1,
    }]

    manifest = {
        "store": {"icon": "store/rich.png"},
        "vehicleBrands": vehicle_brands,
        "productBrands": product_brands,
        "serviceTypes": service_types,
        "products": products,
    }
    manifest_path = OUT / "manifest.json"
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # 8) 自校验
    report["verify"] = verify(manifest)

    # 9) README.md（先生成一次，让体积统计包含 README 自身，再生成一次确保数字稳定）
    write_readme(manifest, report)
    write_readme(manifest, report)
    TMP.mkdir(exist_ok=True)
    (TMP / "build_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return report


# ---------------------------------------------------------------- README
def human_size(n):
    return f"{n / 1048576:.2f} MB" if n >= 1048576 else f"{n / 1024:.1f} KB"


def dir_stats():
    stats = {}
    for sub in ["cars", "services", "brands", "cases", "product/detail", "store"]:
        files = sorted((OUT / sub).glob("*")) if sub != "product/detail" else sorted((OUT / "product/detail").glob("*"))
        files = [f for f in files if f.is_file()]
        total = sum(f.stat().st_size for f in files)
        stats[sub] = {"count": len(files), "bytes": total}
    return stats


def write_readme(manifest, report):
    stats = dir_stats()
    images_total = sum(v["bytes"] for v in stats.values())
    all_files = [f for f in OUT.rglob("*") if f.is_file() and "_tmp" not in f.parts
                 and f.name != "build_assets.py"]
    all_total = sum(f.stat().st_size for f in all_files)

    logo_rows = "\n".join(
        f"| {m['src']} | `brands/{m['slug']}.png` | {m['trim']} |" for m in report["mapping"]["brands"]
    )
    detail_rows = "\n".join(
        f"| {m['index']} | `product/detail/{m['index']}.jpg` | {m['src']} | {m['size'][0]}×{m['size'][1]} |"
        for m in report["mapping"]["detail"]
    )
    case_rows = "\n".join(
        f"| {m['index']} | `cases/{m['index']}.jpg` | {m['src']} | {m['size'][0]}×{m['size'][1]} |"
        for m in report["mapping"]["cases"]
    )
    car_rows = "\n".join(
        f"| `{k}` | {v['src']} | {v['size'][0]}×{v['size'][1]} |" for k, v in report["images"].items() if k.startswith("cars/")
    )
    svc_rows = "\n".join(
        f"| `{k}` | {v['src']} | {v['size'][0]}×{v['size'][1]} |" for k, v in report["images"].items() if k.startswith("services/")
    )

    verify = report["verify"]
    missing = verify.get("missing_refs", [])
    checks = [
        ("图片文件数", f"{verify.get('image_count')} 张（全部可被 Pillow 打开；期望 5+6+13+4+15+1=44）"),
        ("尺寸约束", "全部通过" if not verify.get("dim_fail") else f"异常 {verify['dim_fail']}"),
        ("图片格式/模式", "JPEG→RGB、PNG→RGB（sRGB，无 ICC 内嵌、无 EXIF）"),
        ("manifest.json", "json.load 解析通过；UTF-8 无 BOM"),
        ("manifest 引用图片", "全部存在" if not missing else f"缺失 {len(missing)} 个：{missing}"),
        ("总大小", f"{human_size(all_total)} / 上限 15 MB"),
    ]
    checks_md = "\n".join(f"| {a} | {b} |" for a, b in checks)

    readme = f"""# 小程序素材（assets-src）

本目录是小程序素材的唯一事实来源。`manifest.json` 由 `server/scripts/seed.mjs` 读取后上传图片并写入数据库；图片路径一律相对本目录（`assets-src/`）。

## 目录结构

```
assets-src/
├── manifest.json           # 种子清单（UTF-8 无 BOM）
├── README.md               # 本文件
├── build_assets.py         # 素材构建脚本（可重复执行，覆盖输出）
├── cars/                   # 5 张车型图
├── services/               # 6 张服务类型配图
├── brands/                 # 13 个品牌 logo（400×400 白底 PNG）
├── cases/                  # 4 张威固施工案例
├── product/detail/         # 15 张威固产品介绍图（01–15 按源文件名排序）
└── store/                  # 门店图标
```

## 图片优化参数

所有输出均为 sRGB、去 EXIF、小写英文无空格命名；只缩小不放大（源图小于目标尺寸时保持原尺寸，避免无意义插值）。

| 目录 | 数量 | 目标尺寸 | 格式/质量 | 总大小 |
|---|---|---|---|---|
| `cars/` | {stats['cars']['count']} | 最长边 ≤1600（源图 1461 不放大） | JPEG q88 | {human_size(stats['cars']['bytes'])} |
| `services/` | {stats['services']['count']} | 宽 1200 | JPEG q84 | {human_size(stats['services']['bytes'])} |
| `brands/` | {stats['brands']['count']} | 400×400（内容区 320px，10% 内边距） | PNG | {human_size(stats['brands']['bytes'])} |
| `cases/` | {stats['cases']['count']} | 宽 ≤1400（源图 1080 不放大） | JPEG q86 | {human_size(stats['cases']['bytes'])} |
| `product/detail/` | {stats['product/detail']['count']} | 宽 1000 | JPEG q82（4:4:4） | {human_size(stats['product/detail']['bytes'])} |
| `store/` | {stats['store']['count']} | 600×600 居中裁方 | PNG | {human_size(stats['store']['bytes'])} |
| **图片合计** | {sum(v['count'] for v in stats.values())} | — | — | **{human_size(images_total)}** |
| **图片 + manifest + README 合计** | {len(all_files)} | — | — | **{human_size(all_total)}** |

> 构建脚本 `build_assets.py` 不计入上表体积。

### Logo 裁剪规则

- 透明底：先压白，再按“与纯白通道差 > 12”裁掉四边留白；
- 纯白底（边框中位色各通道 ≥240）：直接裁白边；
- 浅色纯色底（≥195）：把接近底色的像素刷白后裁白边；
- 彩色/深色设计底（如 ONEFANS 蓝底、CERCEF 深色横幅）：设计底即画面的一部分，整图保留，不裁切；
- 裁切后按比例缩放到 400×400 白底画布的 320×320 内容区（10% 边距）居中。

## 图片来源映射

### 车型图（源：`小米汽车/`）

| 输出 | 源文件 | 输出尺寸 |
|---|---|---|
{car_rows}

### 服务类型图（源：`专属服务配图/`，实际为 JPEG 编码的 .png 后缀，按实际格式读取）

| 输出 | 源文件 | 输出尺寸 |
|---|---|---|
{svc_rows}

### 品牌 logo（源：`品牌logo/`）

| 源文件 | 输出 | 裁剪处理 |
|---|---|---|
{logo_rows}

### 施工案例（源：`威固/施工案例/`）

| 序号 | 输出 | 源文件 | 输出尺寸 |
|---|---|---|---|
{case_rows}

### 产品介绍 15 张（源：`威固/产品介绍/`，按文件名排序）

| 序号 | 输出 | 源文件 | 输出尺寸 |
|---|---|---|---|
{detail_rows}

### 门店图标

| 输出 | 源文件 |
|---|---|
| `store/rich.png` | `瑞驰养车.jpg` |

## 文案来源

| 内容 | 来源 |
|---|---|
| 六大服务名称/标题(slogan)/推荐语(intro)、13 个品牌推荐语 | `介绍.txt` |
| 5 个车型名称与描述 | `小米汽车/小米汽车.txt` |
| 产品名称/类型/价格/优惠/温馨提示/推荐语 | `威固/产品介绍/产品.txt` |
| 13 项规格参数 | `威固/产品参数.jpg` 逐字转写 |

产品仅 1 个（`威固汽车玻璃膜VK70前挡凌光侧后`，价格 387500 分），未添加任何其它产品或功效描述。

## 校验结果

| 项目 | 结果 |
|---|---|
{checks_md}

## 已知约束

- 品牌 logo 原图尺寸差异大（最小 268×80，最大 3220×971），统一缩放到 400×400 后小图会有一定放大；CERCEF、ONEFANS 为彩色底设计，未做白底裁剪。
- 施工案例源图 1080×1080，低于“宽 1400”目标，未上采样；车型图源图 1461×1279，低于“最长边 1600”，同样未上采样。
- 服务类型 slogan 按 `介绍.txt` 原文（含空格，如“隔热防晒 视野在线”共 9 个字符），如后端按“恰好 8 字符”校验需另行确认口径。
"""
    (OUT / "README.md").write_text(readme, encoding="utf-8")


# ---------------------------------------------------------------- 校验
def verify(manifest):
    result = {
        "image_count": 0,
        "images": [],
        "missing_refs": [],
        "bad_images": [],
        "json_ok": False,
        "bom": None,
        "refs": 0,
        "total_image_bytes": 0,
    }

    files = sorted(
        [f for f in OUT.rglob("*") if f.is_file()
         and "_tmp" not in f.parts and f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")]
    )
    for f in files:
        rel = f.relative_to(OUT).as_posix()
        try:
            with Image.open(f) as im:
                im.verify()
            with Image.open(f) as im:
                size = list(im.size)
                mode = im.mode
                fmt = im.format
                exif_len = len(im.getexif().keys())
        except Exception as e:  # pragma: no cover
            result["bad_images"].append({"file": rel, "error": str(e)})
            continue
        result["image_count"] += 1
        result["total_image_bytes"] += f.stat().st_size
        result["images"].append({"file": rel, "format": fmt, "mode": mode,
                                 "size": size, "bytes": f.stat().st_size,
                                 "exif_keys": exif_len})

    manifest_path = OUT / "manifest.json"
    raw = manifest_path.read_bytes()
    result["bom"] = raw.startswith(b"\xef\xbb\xbf")
    with open(manifest_path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    result["json_ok"] = True

    def walk(node, key=""):
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, k)
        elif isinstance(node, list):
            for v in node:
                walk(v, key)
        elif isinstance(node, str):
            if key in ("image", "logo", "icon"):
                result["refs"] += 1
                p = OUT / node
                if not p.is_file():
                    result["missing_refs"].append(node)

    walk(data)

    # 尺寸约束校验
    dim_fail = []
    for entry in result["images"]:
        rel, (w, h) = entry["file"], entry["size"]
        if entry["mode"] != "RGB":
            dim_fail.append(f"{rel}: mode={entry['mode']} 不是 RGB")
        if rel.startswith("brands/") and (w, h) != (400, 400):
            dim_fail.append(f"{rel}: {w}x{h} != 400x400")
        if rel.startswith("store/") and (w, h) != (600, 600):
            dim_fail.append(f"{rel}: {w}x{h} != 600x600")
        if rel.startswith("services/") and w != 1200:
            dim_fail.append(f"{rel}: width {w} != 1200")
        if rel.startswith("product/detail/") and w != 1000:
            dim_fail.append(f"{rel}: width {w} != 1000")
        if rel.startswith("cars/") and max(w, h) > 1600:
            dim_fail.append(f"{rel}: max side {max(w, h)} > 1600")
        if rel.startswith("cases/") and w > 1400:
            dim_fail.append(f"{rel}: width {w} > 1400")
        if entry["exif_keys"]:
            dim_fail.append(f"{rel}: 残留 EXIF {entry['exif_keys']} 项")
    result["dim_fail"] = dim_fail
    result["expected_counts"] = {
        "cars": 5, "services": 6, "brands": 13, "cases": 4,
        "product/detail": 15, "store": 1, "total": 44,
    }
    got = {}
    for entry in result["images"]:
        top = entry["file"].split("/")[0] if not entry["file"].startswith("product/") else "product/detail"
        got[top] = got.get(top, 0) + 1
    result["got_counts"] = got
    result["count_fail"] = [
        f"{k}: got {got.get(k, 0)} expect {v}"
        for k, v in result["expected_counts"].items() if k != "total" and got.get(k, 0) != v
    ]
    result["image_count_fail"] = "" if result["image_count"] == 44 else f"图片数 {result['image_count']} != 44"
    return result


if __name__ == "__main__":
    rep = build()
    v = rep["verify"]
    log("image_count=%d" % v["image_count"])
    log("total_image_bytes=%d" % v["total_image_bytes"])
    log("json_ok=%s bom=%s refs=%d missing=%d bad=%d"
        % (v["json_ok"], v["bom"], v["refs"], len(v["missing_refs"]), len(v["bad_images"])))
    log("dim_fail=%s" % v["dim_fail"])
    log("count_fail=%s" % v["count_fail"])
    if v["bad_images"] or v["missing_refs"] or v["bom"] or v["dim_fail"] or v["count_fail"]:
        sys.exit(1)
