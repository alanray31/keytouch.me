"""Re-crop the card photos from photos/originals/ (needs opencv-python-headless, numpy).

Corners are TL, TR, BR, BL in 800px-preview coordinates (x2.52 for full size). Output: /tmp/keytouch-crops/<name>.jpg
Never alters signatures, flaws or serials: only perspective, rotation and a gentle CLAHE on lightness.
"""
import cv2, numpy as np, sys, os
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
OUT = Path('/tmp/keytouch-crops'); OUT.mkdir(exist_ok=True)
F=2.52
# corners in preview coords TL,TR,BR,BL ; rot: cv2 rotate code after warp
spec={
 "kenneth-walker-iii-onyx-auto-front":([(48,110),(466,138),(503,682),(44,665)],None),
 "kenneth-walker-iii-onyx-auto-back":([(55,155),(488,165),(510,710),(60,705)],None),
 "jaxon-smith-njigba-mosaic-auto-front":([(120,22),(800,0),(800,548),(105,540)],"ccw"),
 "jaxon-smith-njigba-mosaic-auto-back":([(35,35),(548,40),(552,760),(40,752)],None),
 "chas-mccormick-finest-auto-front":([(45,35),(720,48),(727,532),(48,550)],"ccw"),
 "chas-mccormick-finest-auto-back":([(108,112),(548,120),(553,755),(108,750)],None),
 "tyson-bagent-prizm-dp-front":([(68,60),(745,52),(758,550),(85,562)],"ccw"),
 "tyson-bagent-prizm-dp-back":([(0,95),(518,98),(522,800),(0,800)],None),
 "alessio-romagnoli-select-back":([(0,0),(705,0),(705,550),(0,550)],None),
 "luis-suarez-global-graphs-front":([(72,38),(760,65),(772,550),(68,560)],"180"),
}
which=sys.argv[1:] or spec
for k in which:
    pts,rot=spec[k]
    im=cv2.imread(str(ROOT / 'photos/originals' / f'{k}-original.jpg'))
    H,W=im.shape[:2]
    p=np.array(pts,float)*F
    c=p.mean(0); p=c+(p-c)*1.025  # small margin so corners are never clipped
    p[:,0]=p[:,0].clip(0,W-1); p[:,1]=p[:,1].clip(0,H-1)
    w=int(max(np.linalg.norm(p[1]-p[0]),np.linalg.norm(p[2]-p[3])))
    h=int(max(np.linalg.norm(p[3]-p[0]),np.linalg.norm(p[2]-p[1])))
    M=cv2.getPerspectiveTransform(p.astype(np.float32),np.float32([[0,0],[w,0],[w,h],[0,h]]))
    out=cv2.warpPerspective(im,M,(w,h),flags=cv2.INTER_CUBIC)
    if rot=="cw": out=cv2.rotate(out,cv2.ROTATE_90_CLOCKWISE)
    elif rot=="ccw": out=cv2.rotate(out,cv2.ROTATE_90_COUNTERCLOCKWISE)
    elif rot=="180": out=cv2.rotate(out,cv2.ROTATE_180)
    # modest lighting: CLAHE on L channel, gentle
    lab=cv2.cvtColor(out,cv2.COLOR_BGR2LAB); l,a,b=cv2.split(lab)
    l=cv2.createCLAHE(clipLimit=1.15,tileGridSize=(8,8)).apply(l)
    out=cv2.cvtColor(cv2.merge([l,a,b]),cv2.COLOR_LAB2BGR)
    cv2.imwrite(str(OUT / f'{k}.jpg'),out,[cv2.IMWRITE_JPEG_QUALITY,92])
    print(k,out.shape)
