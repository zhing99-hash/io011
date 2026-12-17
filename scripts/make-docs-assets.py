from PIL import Image
from pathlib import Path
pairs = {
  'desktop-home':'desktop-home.png',
  'desktop-visit-beam':'desktop-visit-beam.png',
  'desktop-satellite-hover':'desktop-satellite-hover.png',
  'desktop-project-io011':'desktop-project-io011.png',
  'desktop-layer':'desktop-layer.png',
  'desktop-layer-ny':'desktop-layer-ny.png',
  'mobile-home':'mobile-home.png',
  'mobile-layer':'mobile-layer.png',
  'mobile-layer-links':'mobile-layer-links.png',
  'tablet-home':'tablet-home.png',
  'desktop-1920x1080':'desktop-1920x1080.png',
  'desktop-1280x720':'desktop-1280x720.png',
  'desktop-1024x768':'desktop-1024x768.png',
  'manager-desktop':'manager-desktop.png',
  'manager-mobile':'manager-mobile.png',
  'manager-add':'manager-add.png',
  'manager-added-home':'manager-added-home.png',
}
out = Path('docs/assets'); out.mkdir(exist_ok=True)
for name, src in pairs.items():
    p = Path('shots')/src
    if not p.exists():
        print('MISSING', p); continue
    im = Image.open(p).convert('RGB')
    dst = out/f'{name}.webp'
    im.save(dst, 'WEBP', quality=84, method=6)
    print(f'{dst.name:34s} {dst.stat().st_size//1024:5d} KB  from {src}')
