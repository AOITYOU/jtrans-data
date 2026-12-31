# 背景に敷く和紙の地紋（継ぎ目なし。800px を 400px で敷く）を作る
# 使い方: python3 scripts/paper/make_paper.py static/paper/paper-1.webp
# 色を変えたら、出てきた平均の色を base.css の --bg に書く
import numpy as np, cv2, sys
N=800
def noise(r,s):  # 端がつながる、ぼかしたノイズ（標準偏差1）
    n=r.standard_normal((N,N)).astype(np.float32); f=np.fft.fft2(n); k=np.fft.fftfreq(N); g=np.exp(-2*(np.pi*s)**2*(k[:,None]**2+k[None,:]**2)); a=np.fft.ifft2(f*g).real; a-=a.mean(); return (a/a.std()).astype(np.float32)
def light(h,a=0.7):  # 斜め上から光を当てた凹凸
    g=(np.roll(h,1,0)-np.roll(h,-1,0))*np.sin(a)+(np.roll(h,1,1)-np.roll(h,-1,1))*np.cos(a); return g/g.std()
def fibers(r,count,length,w,bend=0.05):
    M=3; c=np.zeros((N*M,N*M),np.uint8)
    for _ in range(count):
        x,y=r.uniform(0,N,2); t=r.uniform(0,2*np.pi); L=int(r.uniform(.4,1)*length); d=r.normal(0,bend/3); P=[]
        for _ in range(L//4): P.append((x,y)); t+=d+r.normal(0,bend); x+=4*np.cos(t); y+=4*np.sin(t)
        P=np.array(P)
        for dx in (0,N,2*N):
            for dy in (0,N,2*N): cv2.polylines(c,[np.int32((P+[dx,dy])*16)],False,int(r.uniform(90,255)),w,cv2.LINE_AA,4)
    return c[N:2*N,N:2*N].astype(np.float32)/255
def save(rgb,t):
    a=np.clip(np.array(rgb,np.float32)[None,None,:]*(1+t[...,None]),0,255); a=np.round(a).astype(np.uint8); cv2.imwrite(sys.argv[1],a[...,::-1],[cv2.IMWRITE_WEBP_QUALITY,82]); print('平均 #%02x%02x%02x'%tuple(int(round(v)) for v in a.reshape(-1,3).mean(0)),'ゆらぎ',round(float(t.std()*100),2),'%')
r=np.random.default_rng(7)
F=fibers(r,150,420,2); D=fibers(r,60,260,1)
save((243,241,235),light(noise(r,2.2))*.007+noise(r,.8)*.005+(F-F.mean())*.03-(D-D.mean())*.07)
