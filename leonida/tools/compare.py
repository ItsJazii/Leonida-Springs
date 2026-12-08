import sys
from PIL import Image
tag=sys.argv[1]; W,H=640,360; pairs=['02','08','13','18','24','29']; sheet=Image.new('RGB',(W*4,H*3))
for i,r in enumerate(pairs):
    a=Image.open(f'../artifacts/ref_frames/frame_{r}.jpg').convert('RGB').resize((W,H)); b=Image.open(f'shots/{tag}/s{r}.png').convert('RGB').resize((W,H))
    sheet.paste(a,((i%2)*2*W,(i//2)*H)); sheet.paste(b,(((i%2)*2+1)*W,(i//2)*H))
sheet.save(f'../artifacts/compare_{tag}.jpg',quality=85)
