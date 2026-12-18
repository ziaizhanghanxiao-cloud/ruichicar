"""Rasterize the RICH Millet icon set from svg path definitions.
Renders one transparent sheet per color with headless Edge, then crops cells.
Outputs 192x192 PNGs into miniprogram/assets/icons/.
"""
import json
import os
import subprocess
import sys
import time
ROOT = r"C:\Users\ziaiz\Desktop\design\rich-millet"
ICON_DIR = os.path.join(ROOT, "miniprogram", "assets", "icons")
WORK = os.path.join(ROOT, "tools", "icons", "_render")
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
CELL = 192
OUT_SIZE = 96
COLS = 6
ICONS = {
    "home": [
        '<path d="M3.2 10.6 L12 3.2 L20.8 10.6"/>',
        '<path d="M5.6 9.6 V20.2 H18.4 V9.6"/>',
        '<path d="M9.8 20.2 V14.6 H14.2 V20.2"/>',
    ],
    "bag": [
        '<path d="M5.6 7.8 H18.4 L17.4 20.6 H6.6 Z"/>',
        '<path d="M9 7.8 V6.2 A3 3 0 0 1 15 6.2 V7.8"/>',
    ],
    "user": [
        '<circle cx="12" cy="8" r="3.6"/>',
        '<path d="M4.6 20.6 C4.6 16.6 8 14.2 12 14.2 C16 14.2 19.4 16.6 19.4 20.6"/>',
    ],
    "users": [
        '<circle cx="9.2" cy="8.6" r="3.2"/>',
        '<circle cx="16.6" cy="9.6" r="2.6"/>',
        '<path d="M3.4 19.8 C3.4 16.2 6 14.2 9.2 14.2 C12.4 14.2 15 16.2 15 19.8"/>',
        '<path d="M16.2 14.6 C19 14.6 20.8 16.3 20.8 19.2"/>',
    ],
    "chevron-right": ['<path d="M9 4.8 L16.2 12 L9 19.2"/>'],
    "chevron-left": ['<path d="M15 4.8 L7.8 12 L15 19.2"/>'],
    "chevron-down": ['<path d="M4.8 8.8 L12 16 L19.2 8.8"/>'],
    "chevron-up": ['<path d="M4.8 15.2 L12 8 L19.2 15.2"/>'],
    "arrow-right": ['<path d="M3.6 12 H20.2"/>', '<path d="M14.2 5.8 L20.2 12 L14.2 18.2"/>'],
    "arrow-up": ['<path d="M12 20.2 V4"/>', '<path d="M5.8 10.4 L12 4.2 L18.2 10.4"/>'],
    "arrow-down": ['<path d="M12 3.8 V20"/>', '<path d="M5.8 13.6 L12 19.8 L18.2 13.6"/>'],
    "plus": ['<path d="M12 5 V19"/>', '<path d="M5 12 H19"/>'],
    "minus": ['<path d="M5 12 H19"/>'],
    "close": ['<path d="M6 6 L18 18"/>', '<path d="M18 6 L6 18"/>'],
    "check": ['<path d="M4.8 12.8 L9.6 17.6 L19.2 6.4"/>'],
    "edit": [
        '<path d="M4 20 L4.8 15.4 L15.6 4.6 A2.3 2.3 0 0 1 19.4 8.4 L8.6 19.2 Z"/>',
        '<path d="M13.8 6.4 L17.6 10.2"/>',
    ],
    "trash": [
        '<path d="M4 7 H20"/>',
        '<path d="M9 7 V4.6 H15 V7"/>',
        '<path d="M6.4 7 L7.4 20 H16.6 L17.6 7"/>',
        '<path d="M10 10.8 V16.8"/>',
        '<path d="M14 10.8 V16.8"/>',
    ],
    "camera": [
        '<path d="M3.2 8.4 H7.2 L9.2 5.2 H14.8 L16.8 8.4 H20.8 V20 H3.2 Z"/>',
        '<circle cx="12" cy="13.6" r="3.6"/>',
    ],
    "image": [
        '<rect x="3.2" y="4.4" width="17.6" height="15.2" rx="2.6"/>',
        '<circle cx="8.4" cy="9.4" r="1.6"/>',
        '<path d="M3.8 18.2 L9.8 12.2 L14.2 16.6 L16.6 14.2 L20.2 17.8"/>',
    ],
    "lock": [
        '<rect x="4.4" y="10.2" width="15.2" height="10.4" rx="2.6"/>',
        '<path d="M8 10.2 V7.4 A4 4 0 0 1 16 7.4 V10.2"/>',
        '<circle cx="12" cy="15.2" r="1.2" fill="CURRENT"/>',
    ],
    "info": [
        '<circle cx="12" cy="12" r="8.8"/>',
        '<path d="M12 11 V16.6"/>',
        '<circle cx="12" cy="7.6" r="1.1" fill="CURRENT"/>',
    ],
    "ticket": [
        '<path d="M3.2 8.4 A2 2 0 0 1 5.2 6.4 H18.8 A2 2 0 0 1 20.8 8.4 V10.2 A1.8 1.8 0 0 0 20.8 13.8 V15.6 A2 2 0 0 1 18.8 17.6 H5.2 A2 2 0 0 1 3.2 15.6 V13.8 A1.8 1.8 0 0 0 3.2 10.2 Z"/>',
        '<path d="M12 9 V11"/>',
        '<path d="M12 13 V15"/>',
    ],
    "pin": [
        '<path d="M12 21 C12 21 19 15.4 19 9.4 A7 7 0 0 0 5 9.4 C5 15.4 12 21 12 21 Z"/>',
        '<circle cx="12" cy="9.4" r="2.6"/>',
    ],
    "phone": [
        '<path d="M5.2 4.2 H8.8 L10.4 9 L8.2 10.6 A12.6 12.6 0 0 0 13.4 15.8 L15 13.6 L19.8 15.2 V18.8 A2 2 0 0 1 17.8 20.8 A16.8 16.8 0 0 1 3.2 6.2 A2 2 0 0 1 5.2 4.2 Z"/>',
    ],
    "calendar": [
        '<rect x="3.2" y="5.2" width="17.6" height="15.2" rx="2.6"/>',
        '<path d="M8 3.2 V7.4"/>',
        '<path d="M16 3.2 V7.4"/>',
        '<path d="M3.2 10.4 H20.8"/>',
    ],
    "calendar-check": [
        '<rect x="3.2" y="5.2" width="17.6" height="15.2" rx="2.6"/>',
        '<path d="M8 3.2 V7.4"/>',
        '<path d="M16 3.2 V7.4"/>',
        '<path d="M3.2 10.4 H20.8"/>',
        '<path d="M8.4 15.2 L11 17.6 L15.8 12.4"/>',
    ],
    "clock": [
        '<circle cx="12" cy="12" r="8.8"/>',
        '<path d="M12 6.8 V12.4 L16 14.6"/>',
    ],
    "settings": [
        '<path d="M4 7.2 H20"/>',
        '<path d="M4 12 H20"/>',
        '<path d="M4 16.8 H20"/>',
        '<circle cx="9.2" cy="7.2" r="2.2" fill="BG"/>',
        '<circle cx="15.2" cy="12" r="2.2" fill="BG"/>',
        '<circle cx="7.6" cy="16.8" r="2.2" fill="BG"/>',
    ],
    "shield": [
        '<path d="M12 3.2 L19 6.2 V11.6 C19 16.2 15.8 19.8 12 21.2 C8.2 19.8 5 16.2 5 11.6 V6.2 Z"/>',
        '<path d="M8.8 12 L11.2 14.4 L15.4 9.8"/>',
    ],
    "doc": [
        '<path d="M6 3.2 H14 L19 8.2 V20.8 H6 Z"/>',
        '<path d="M14 3.2 V8.2 H19"/>',
        '<path d="M9 12.4 H16"/>',
        '<path d="M9 16 H14.4"/>',
    ],
    "logout": [
        '<path d="M10 4.2 H5 V19.8 H10"/>',
        '<path d="M13 8 L17 12 L13 16"/>',
        '<path d="M8.4 12 H17.2"/>',
    ],
    "store": [
        '<path d="M4 9.4 L5.8 4 H18.2 L20 9.4"/>',
        '<path d="M4.6 9.4 V20 H19.4 V9.4"/>',
        '<path d="M9.4 20 V14.2 H14.6 V20"/>',
        '<path d="M4 9.4 H20"/>',
    ],
    "car": [
        '<path d="M3.2 14.4 L5.4 8.8 C5.8 7.4 6.9 6.6 8.4 6.6 H15.6 C17.1 6.6 18.2 7.4 18.6 8.8 L20.8 14.4"/>',
        '<path d="M3.2 14.4 V18 H5.6"/>',
        '<path d="M20.8 14.4 V18 H18.4"/>',
        '<path d="M6.6 18 H9.4"/>',
        '<path d="M14.6 18 H17.4"/>',
        '<circle cx="7.4" cy="18" r="1.9"/>',
        '<circle cx="16.6" cy="18" r="1.9"/>',
        '<path d="M5 14.4 H19"/>',
    ],
    "layers": [
        '<path d="M12 3.2 L20.8 8 L12 12.8 L3.2 8 Z"/>',
        '<path d="M3.2 12 L12 16.8 L20.8 12"/>',
        '<path d="M3.2 16 L12 20.8 L20.8 16"/>',
    ],
    "box": [
        '<path d="M12 3.2 L20.8 7.8 V16.2 L12 20.8 L3.2 16.2 V7.8 Z"/>',
        '<path d="M3.2 7.8 L12 12.4 L20.8 7.8"/>',
        '<path d="M12 12.4 V20.8"/>',
    ],
    "search": [
        '<circle cx="11" cy="11" r="6.4"/>',
        '<path d="M15.8 15.8 L20.6 20.6"/>',
    ],
    "filter": [
        '<path d="M4 5.2 H20 L14 12.2 V19 L10 21 V12.2 Z"/>',
    ],
    "wechat": [
        '<path d="M9.6 4.4 C5.8 4.4 2.8 6.9 2.8 10 C2.8 11.7 3.8 13.3 5.4 14.4 L4.8 17 L7.6 15.6 C8.2 15.7 8.9 15.8 9.6 15.8 C10 15.8 10.4 15.8 10.8 15.7"/>',
        '<path d="M14.8 8.8 C18.4 8.8 21.2 11.1 21.2 14 C21.2 15.6 20.2 17 18.8 18 L19.4 20.4 L16.8 19 C16.1 19.2 15.4 19.2 14.8 19.2 C11.2 19.2 8.4 16.9 8.4 14 C8.4 11.1 11.2 8.8 14.8 8.8 Z"/>',
        '<circle cx="7.4" cy="9.2" r="0.9" fill="CURRENT"/>',
        '<circle cx="11.6" cy="9.2" r="0.9" fill="CURRENT"/>',
    ],
    "refresh": [
        '<path d="M20 12 A8 8 0 1 1 17.4 6.1"/>',
        '<path d="M17.4 3.4 V6.6 H20.6"/>',
    ],
    "eye": [
        '<path d="M2.4 12 C4.8 7.2 8 4.8 12 4.8 C16 4.8 19.2 7.2 21.6 12 C19.2 16.8 16 19.2 12 19.2 C8 19.2 4.8 16.8 2.4 12 Z"/>',
        '<circle cx="12" cy="12" r="3.1"/>',
    ],
    "eye-off": [
        '<path d="M2.4 12 C4.8 7.2 8 4.8 12 4.8 C16 4.8 19.2 7.2 21.6 12 C19.2 16.8 16 19.2 12 19.2 C8 19.2 4.8 16.8 2.4 12 Z"/>',
        '<circle cx="12" cy="12" r="3.1"/>',
        '<path d="M4 4 L20 20"/>',
    ],
    "grid": [
        '<rect x="3.4" y="3.4" width="7.2" height="7.2" rx="2"/>',
        '<rect x="13.4" y="3.4" width="7.2" height="7.2" rx="2"/>',
        '<rect x="3.4" y="13.4" width="7.2" height="7.2" rx="2"/>',
        '<rect x="13.4" y="13.4" width="7.2" height="7.2" rx="2"/>',
    ],
    "key": [
        '<circle cx="8" cy="16" r="4"/>',
        '<path d="M11 13 L20 4"/>',
        '<path d="M17 7 L19 9"/>',
        '<path d="M15 9 L17 11"/>',
    ],
    "bell": [
        '<path d="M6.4 17.6 H17.6 C16.6 16.4 16.2 14.8 16.2 12.8 V10.4 A4.2 4.2 0 0 0 7.8 10.4 V12.8 C7.8 14.8 7.4 16.4 6.4 17.6 Z"/>',
        '<path d="M10.4 20 A1.8 1.8 0 0 0 13.6 20"/>',
        '<path d="M12 4.4 V3.2"/>',
    ],
    "star": [
        '<path d="M12 3.6 L14.5 9 L20.4 9.8 L16.2 13.8 L17.2 19.6 L12 16.9 L6.8 19.6 L7.8 13.8 L3.6 9.8 L9.5 9 Z"/>',
    ],
    "gift": [
        '<rect x="4" y="9.4" width="16" height="11.2" rx="1.8"/>',
        '<path d="M3.2 9.4 H20.8"/>',
        '<path d="M12 9.4 V20.6"/>',
        '<path d="M12 9.4 C10.4 5.8 7.2 4.6 6.2 6.2 C5.4 7.6 8 9.4 12 9.4 Z"/>',
        '<path d="M12 9.4 C13.6 5.8 16.8 4.6 17.8 6.2 C18.6 7.6 16 9.4 12 9.4 Z"/>',
    ],
    "wrench": [
        '<path d="M14.4 3.6 A5.4 5.4 0 0 0 9 10.2 L3.8 15.4 A2.2 2.2 0 0 0 6.9 18.5 L12.1 13.3 A5.4 5.4 0 0 0 18.7 7.9 L15.6 11 L13 8.4 Z"/>',
    ],
    "sparkle": [
        '<path d="M12 3.2 L13.6 9.6 L20 11.2 L13.6 12.8 L12 19.2 L10.4 12.8 L4 11.2 L10.4 9.6 Z"/>',
        '<path d="M18.8 3.4 L19.4 5.4 L21.4 6 L19.4 6.6 L18.8 8.6 L18.2 6.6 L16.2 6 L18.2 5.4 Z"/>',
    ],
}
COLORS = {
    "white": "#F7F3EC",
    "dark": "#1B1915",
    "orange": "#FF6A1A",
    "copper": "#C2601C",
    "muted": "#A7A099",
    "danger": "#D8544A",
}
def svg_for(icon, color_name):
    color = COLORS[color_name]
    body = []
    for e in ICONS[icon]:
        if 'fill="BG"' in e:
            body.append(
                e.replace('fill="BG"', f'fill="{COLOR_BG[color_name]}"').replace(
                    "<circle", f'<circle stroke="{color}"'
                )
            )
        else:
            body.append(
                e.replace('stroke="CURRENT"', f'stroke="{color}"').replace(
                    'fill="CURRENT"', f'fill="{color}"'
                )
            )
    els = "\n".join(body)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CELL}" height="{CELL}" '
        f'viewBox="-2.4 -2.4 28.8 28.8" fill="none" stroke="{color}" '
        f'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">{els}</svg>'
    )
COLOR_BG = {
    "white": "#08090B",
    "dark": "#F4EFE7",
    "orange": "#FF6A1A",
    "copper": "#C2601C",
    "muted": "#08090B",
    "danger": "#D8544A",
}
def build_sheet(color, names):
    rows = (len(names) + COLS - 1) // COLS
    cells = []
    for i, name in enumerate(names):
        x = (i % COLS) * CELL
        y = (i // COLS) * CELL
        cells.append(f'<div style="position:absolute;left:{x}px;top:{y}px;width:{CELL}px;height:{CELL}px">{svg_for(name, color)}</div>')
    html = (
        "<!doctype html><html><head><meta charset='utf-8'><style>"
        "html,body{margin:0;padding:0;background:transparent;width:100%;height:100%;}"
        "</style></head><body>"
        + "".join(cells)
        + "</body></html>"
    )
    path = os.path.join(WORK, f"sheet-{color}.html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(html)
    return path, CELL * COLS, CELL * rows
def render(color, names):
    html, w, h = build_sheet(color, names)
    png = os.path.join(WORK, f"sheet-{color}.png")
    if os.path.exists(png):
        os.remove(png)
    url = "file:///" + html.replace("\\", "/")
    cmd = [
        EDGE,
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        "--default-background-color=00000000",
        f"--screenshot={png}",
        f"--window-size={w},{h}",
        url,
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    for _ in range(30):
        if os.path.exists(png) and os.path.getsize(png) > 1000:
            break
        time.sleep(0.2)
    return png, w, h
def main():
    from PIL import Image

    os.makedirs(ICON_DIR, exist_ok=True)
    os.makedirs(WORK, exist_ok=True)
    need = {
        "white": set(ICONS.keys()),
        "dark": set(ICONS.keys()),
        "orange": {"home", "bag", "user", "lock", "check", "sparkle", "ticket", "info",
                   "wechat", "shield", "pin", "car", "store", "plus"},
        "danger": {"trash", "logout", "close", "info"},
    }
    out = {}
    for color, allowed in need.items():
        names = [n for n in ICONS if n in allowed]
        png, w, h = render(color, names)
        im = Image.open(png).convert("RGBA")
        if im.size != (w, h):
            print(f"WARN {color} size {im.size} expected {(w, h)}")
        for i, name in enumerate(names):
            x = (i % COLS) * CELL
            y = (i // COLS) * CELL
            cell = im.crop((x, y, x + CELL, y + CELL))
            bbox = cell.getbbox()
            if bbox:
                cell = cell.crop(bbox)
                side = max(cell.size)
                pad = int(side * 0.12)
                canvas = Image.new("RGBA", (side + pad * 2, side + pad * 2), (0, 0, 0, 0))
                canvas.paste(cell, ((canvas.width - cell.width) // 2, (canvas.height - cell.height) // 2), cell)
                cell = canvas
            cell = cell.resize((OUT_SIZE, OUT_SIZE), Image.LANCZOS)
            suffix = "" if color == "white" else "-" + color
            fn = os.path.join(ICON_DIR, name + suffix + ".png")
            cell.save(fn, optimize=True)
            out[fn] = os.path.getsize(fn)
    total = sum(out.values())
    print(f"icons: {len(out)} files, {total/1024:.1f} KB")
if __name__ == "__main__":
    main()