from PIL import Image, ImageDraw
from pathlib import Path
import shutil

src = Path(r"C:\Users\Administrator\.dsh\attachments\v1\objects\bf\bf4ec22c5c1441eafe96459c8e575eb405aecafe5f1b516bbc653d73cde9b2b1")
lock = Path(r"C:\Users\Administrator\.dsh\attachments\v1\objects\70\701a5461b8ba67cdc7313aa226a4dcce523dd096947abb795f57f73ffa0155c2")
out = Path("public/brand")
out.mkdir(parents=True, exist_ok=True)

im = Image.open(src).convert("RGB")
print("source mark:", im.size)
# Crop away the white margins, keep the whole iO011 mark.
gray = im.convert("L")
mask = gray.point(lambda p: 255 if p < 242 else 0)
bbox = mask.getbbox()
print("bbox:", bbox)
pad = 26
left, top, right, bottom = bbox
left = max(0, left - pad); top = max(0, top - pad)
right = min(im.width, right + pad); bottom = min(im.height, bottom + pad)
crop = im.crop((left, top, right, bottom))
# center in a square with white background
side = max(crop.width, crop.height)
sq = Image.new("RGB", (side, side), "white")
sq.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2))
for size in (512, 180, 96):
    sq.resize((size, size), Image.LANCZOS).save(out / f"io011-mark-{size}.png")

# Rounded-square favicon (transparent corners)
def rounded_icon(size, radius_ratio=0.22, name="favicon-32.png"):
    base = sq.resize((size, size), Image.LANCZOS).convert("RGBA")
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    r = int(size * radius_ratio)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    base.putalpha(m)
    base.save(out / name)

for size in (16, 32, 48, 64):
    rounded_icon(size, 0.22, f"favicon-{size}.png")
rounded_icon(180, 0.2, "apple-touch-icon.png")
sq.resize((64, 64), Image.LANCZOS).save(out / "favicon-64-square.png")

# Keep the source references for future brand work.
shutil.copyfile(src, out / "io011-mark-source.webp")
shutil.copyfile(lock, out / "io011-lockup-source.jpg")
print("saved:", sorted(p.name for p in out.iterdir()))
