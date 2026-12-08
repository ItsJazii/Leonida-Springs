# side-by-side sheets: reference frame | game frame at the same run time.  python tools/pairs.py <tag> [w]
import sys, glob, os
from PIL import Image, ImageDraw
tag = sys.argv[1]; W = int(sys.argv[2]) if len(sys.argv) > 2 else 400; H = W * 9 // 16
ts = sorted(int(os.path.basename(f)[1:4]) for f in glob.glob(f'shots/{tag}/t*.png'))
per = 6
for k in range(0, len(ts), per):
    grp = ts[k:k + per]; rows = (len(grp) + 1) // 2
    s = Image.new('RGB', (W * 4, H * rows))
    for i, t in enumerate(grp):
        a = Image.open(f'../artifacts/ref_a/t{t:03d}.jpg').convert('RGB').resize((W, H), Image.LANCZOS)
        b = Image.open(f'shots/{tag}/t{t:03d}.png').convert('RGB').resize((W, H), Image.LANCZOS)
        ImageDraw.Draw(a).text((6, 4), f'REF {t}s', fill=(255, 255, 0)); ImageDraw.Draw(b).text((6, 4), f'MINE {t}s', fill=(255, 255, 0))
        x = (i % 2) * W * 2; y = (i // 2) * H
        s.paste(a, (x, y)); s.paste(b, (x + W, y))
    s.save(f'shots/{tag}/pairs{k // per + 1}.jpg', quality=88)
print('ok', ts)
