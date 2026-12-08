# contact sheet of shots: python tools/sheet.py <out.jpg> <cols> <cell width> <file> [file ...]
import sys
from PIL import Image
out, cols, W = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); fs = sys.argv[4:]; H = W * 9 // 16
s = Image.new('RGB', (W * cols, H * ((len(fs) + cols - 1) // cols)))
for i, f in enumerate(fs): s.paste(Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS), ((i % cols) * W, (i // cols) * H))
s.save(out, quality=88)
