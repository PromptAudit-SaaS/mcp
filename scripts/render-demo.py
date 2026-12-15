from PIL import Image, ImageDraw, ImageFont
W,H=920,470
BG=(11,21,38); BAR=(18,32,56); FG=(214,222,235); DIM=(128,144,170); RED=(226,58,62); GRN=(120,200,150); PH=(255,196,92)
F="/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
FB="/usr/share/fonts/truetype/DejaVuSansMono-Bold.ttf"
import os
if not os.path.exists(FB): FB=F
f=ImageFont.truetype(F,15); fb=ImageFont.truetype(FB,15); fs=ImageFont.truetype(F,13)
src=open('notes.txt').read().rstrip('\n').split('\n')
out=open('npx-out.txt').read().rstrip('\n').split('\n')
cmd1="cat notes.txt"; cmd2="npx @promptaudit/mcp@0.2.1 mask notes.txt"
X=28; Y0=64; LH=24
import re
def frame(c1,show_src,c2,show_out,cursor):
    im=Image.new('RGB',(W,H),BG); d=ImageDraw.Draw(im)
    d.rectangle([0,0,W,40],fill=BAR)
    for i,c in enumerate([(226,58,62),(232,180,70),(120,200,150)]): d.ellipse([18+i*22,14,30+i*22,26],fill=c)
    d.text((W//2-150,12),"PromptAudit MCP — local masking",font=fs,fill=DIM)
    y=Y0
    def prompt(txt,cur):
        nonlocal y
        d.text((X,y),"$",font=fb,fill=RED); d.text((X+20,y),txt,font=f,fill=FG)
        if cur: 
            w=d.textlength(txt,font=f); d.rectangle([X+22+w,y+2,X+31+w,y+18],fill=FG)
        y+=LH
    if c1 is not None: prompt(c1, cursor==1)
    if show_src:
        for l in src: d.text((X,y),l,font=f,fill=DIM); y+=LH
        y+=10
    if c2 is not None: prompt(c2, cursor==2)
    if show_out:
        for l in out[:show_out]:
            x=X
            for part in re.split(r'(\[[A-Z_]+_\d+\])',l):
                if not part: continue
                ph=part.startswith('[') and part.endswith(']')
                d.text((x,y),part,font=fb if ph else f,fill=PH if ph else FG); x+=d.textlength(part,font=fb if ph else f)
            y+=LH
    if show_out>=len(out):
        y+=10; d.text((X,y),"$",font=fb,fill=RED); 
        if cursor==3: d.rectangle([X+22,y+2,X+31,y+18],fill=FG)
    d.line([0,H-44,W,H-44],fill=BAR)
    d.text((X,H-31),"Fictional data · output of the published 0.2.1 mask command · notes.txt is not changed",font=fs,fill=DIM)
    return im
frames=[];dur=[]
def add(im,ms): frames.append(im); dur.append(ms)
# The first frame is the complete result, so a paused player or a preview still shows the example.
add(frame(cmd1,True,cmd2,len(out),0),3500)
add(frame("",False,None,0,1),700)
for i in range(2,len(cmd1)+1,2): add(frame(cmd1[:i],False,None,0,1),70)
add(frame(cmd1,False,None,0,1),300)
add(frame(cmd1,True,"",0,2),2200)
for i in range(3,len(cmd2)+1,3): add(frame(cmd1,True,cmd2[:i],0,2),60)
add(frame(cmd1,True,cmd2,0,2),500)
for n in range(1,len(out)+1): add(frame(cmd1,True,cmd2,n,0),260)
for k in range(2):
    add(frame(cmd1,True,cmd2,len(out),3),700); add(frame(cmd1,True,cmd2,len(out),0),700)
pal=frames[-1].quantize(colors=32,dither=Image.Dither.NONE)
q=[fr.quantize(palette=pal,dither=Image.Dither.NONE) for fr in frames]
q[0].save('demo.gif',save_all=True,append_images=q[1:],duration=dur,loop=0,optimize=True)
frames[-1].save('last.png'); frames[len(cmd1)//2+3].save('mid.png')
print(len(frames),sum(dur)/1000,'s',os.path.getsize('demo.gif'),'bytes')
