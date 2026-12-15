// Anime anatomy film engine. Runs in Chrome after anatomy.js.
// Design space is 1920 x 1080. render.mjs resolves the episode JSON into absolute
// times (shots, words, lights, leaders) and calls setup() once, then paint(t, width).
const gold='#ffcf55',rose='#ff4e77',white='#fafaff',mint='#3fdb8e'
const DISPLAY='Impact, AtlasDisplay, "Arial Black", sans-serif'
let F=null,scale=1,unit=1

function fade(a,draw){if(a<=0)return;ctx.save();ctx.globalAlpha*=clamp(a);draw();ctx.restore()}
function box(x,y,w,h,color,r=0,border=null,b=1){let p=new Path2D();p.roundRect(x,y,w,h,r);path(p,color,border,b)}
function bloom(x,y,w,h,col){
 block(x,y,1,0,()=>{ctx.scale(w,h);let g=ctx.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');box(-1,-1,2,2,g)})
}
function type(msg,x,y,size,col=white,align='center',thin=false){
 ctx.textBaseline='middle';ctx.textAlign=align;ctx.font=thin?'bold '+size+'px Arial, Helvetica, sans-serif':size+'px '+DISPLAY;ctx.fillStyle=col;ctx.fillText(msg,x,y)
}
function measure(msg,size){ctx.font=size+'px '+DISPLAY;return ctx.measureText(msg).width}
const ease={
 push:p=>1-Math.pow(1-p,3),
 snap:p=>1-Math.pow(1-clamp(p*2.2),4),
 drift:p=>p,
 smooth:p=>smooth(p),
}
const grow=(a,t,len=.32)=>{const k=s(a,a+len,t);return k?k+.16*Math.sin(PI*k):0}

function bg(t,power=1,axis=960){
 box(0,0,1920,1080,'#010106')
 bloom(axis,380,1120,660,'#162440')
 bloom(axis,302,660,470,'#1d305084')
 fade(power,()=>{
   for(let [j,y] of [136,226,340,458,562,692,832].entries()){
    box(0,y,1920,1.6,grad(0,y,1920,y,['#5578c000','#99bbef46','#addbff50','#99bbef46','#5578c000']))
    const u=((t*155+237*j)%2000)-160
    box(u,y-1,192,3,grad(u,y,u+192,y,['#dcf0ff00','#dcf0ff40','#dcf0ff00']))
   }
 })
}
function scanBar(x,y,w,tint='#b388ff'){
 bloom(x,y,w*.66,125,tint+'4d')
 bloom(x,y,w*.60,39,'#dbb5ffbf')
 box(x-w/2,y-6,w,12,grad(x-w/2,y,x+w/2,y,[tint+'00','#fefaff','#ffffff','#fefaff',tint+'00']))
 bloom(x+w*.35,y,145,65,'#e4bcff95')
}
function mirror(y){
 if(y>=1075)return
 ctx.save();ctx.translate(0,y);ctx.scale(1,-.73);ctx.globalAlpha*=.29
 ctx.drawImage(canvas,0,0,canvas.width,canvas.height,0,-y,1920,1080);ctx.restore()
 box(0,y,1920,1080-y,grad(0,y,0,1080,['#01010655','#010106cd','#010106fe']))
}
function card(x,y,z,num,angle=0){
 block(x,y,z,angle,()=>{
  const ask=num==='?',c=ask?gold:'#9099b4'
  if(ask)bloom(0,0,140,166,'#ffbc2752')
  box(-51,-63,102,126,grad(-24,-61,12,56,ask?['#513004','#120b02']:['#161826','#030307']),10,c,ask?3.5:1.5)
  ctx.shadowBlur=ask?16:0;ctx.shadowColor=c
  type(''+num,0,4,ask?94:62,ask?gold:white)
 })
}

// ---------- poses and framing ----------
const cycle=(shot,t)=>{
 if(shot.hold!=null)return shot.hold
 const p=Math.max(0,t-shot.start)/(shot.tempo||1.5)
 return .5-.5*Math.cos(tau*p)
}
const VIEWS={
 front:{draw:()=>figure(false)},
 back:{draw:()=>figure(true)},
 side:{draw:()=>side(0),profile:true},
 curl:{draw:v=>side(.08+.86*v),profile:true},
 raise:{draw:v=>figure(false,.1+1.32*v)},
 press:{draw:v=>press(.12+.82*v),frames:{full:[40,215,1.45],upper:[45,200,2.6],head:[10,100,3.4],waist:[40,280,2.4]}},
 squat:{draw:v=>squat(.05+.92*v),profile:true,frames:{full:[0,470,1.12],upper:[-10,330,1.8],legs:[-30,620,1.7]}},
}
const FRAMES={full:[0,395,.98],upper:[0,222,2.05],head:[0,118,3.45],waist:[0,300,1.75],legs:[0,598,1.62]}
let anchorsAt={}
// Draw each view once at rest to learn where every muscle sits in figure units.
function learn(){
 const keep=ctx,scratch=document.createElement('canvas');scratch.width=scratch.height=8
 ctx=scratch.getContext('2d')
 for(const [name,view] of Object.entries(VIEWS)){
   probe=[];light={};ctx.setTransform(1,0,0,1,0,0);view.draw(.5)
   anchorsAt[name]=pick(probe,0,'right',view.profile);probe=null
 }
 ctx=keep
}
// Group probe entries by muscle and choose the side nearest the labels.
function pick(list,axis,side,profile){
 const out={},by={}
 for(const e of list)(by[e.part]=by[e.part]||[]).push(e)
 for(const [part,all] of Object.entries(by)){
   let use=all
   if(!profile){
     const right=all.filter(e=>e.x>=axis-1),left=all.filter(e=>e.x<axis-1)
     use=(side==='left'?left:right).length?(side==='left'?left:right):all
   }
   const a=use.reduce((u,e)=>u+e.a,0)||1
   out[part]={x:use.reduce((u,e)=>u+e.x*e.a,0)/a,y:use.reduce((u,e)=>u+e.y*e.a,0)/a,r:.62*Math.sqrt(Math.max(...use.map(e=>e.a)))}
 }
 return out
}
function frameOf(view,spec){
 const o=typeof spec==='object'&&spec?spec:{on:spec||'full'}
 const presets={...FRAMES,...(VIEWS[view].frames||{})}
 let [x,y,z]=presets.full
 if(presets[o.on])[x,y,z]=presets[o.on]
 else if(anchorsAt[view][o.on]){const a=anchorsAt[view][o.on];x=a.x;y=a.y;z=VIEWS[view].profile?3.6:3.2}
 return {x:o.x??x,y:o.y??y,z:(o.zoom??z)*(o.push?1.08:1)}
}
function camera(shot,t){
 const [A,B]=shot.camera,a=frameOf(shot.view,A),b=frameOf(shot.view,B??A)
 const span=Math.min(shot.move||1e9,shot.end-shot.start),p=clamp((t-shot.start)/span)
 const e=(ease[shot.ease]||ease.push)(p)
 return {x:mix(a.x,b.x,e),y:mix(a.y,b.y,e),z:a.z*Math.pow(b.z/a.z,e)}
}

// ---------- shot state ----------
function lights(shot,t){
 light={}
 for(const L of shot.lights){
   let v=L.at<=shot.start-.4?1:s(L.at,L.at+.22,t)
   if(L.off!=null)v*=1-s(L.off,L.off+.25,t)
   if(v>0)light[L.key]=Math.max(light[L.key]||0,v)
 }
}
function withColors(shot,fn){
 const keep={}
 for(const L of shot.lights)if(L.color){keep[L.key]=C[L.key];C[L.key]=L.color}
 fn()
 Object.assign(C,keep)
}
// Run a draw with the probe on and return anchors in design pixels.
function probed(draw,axisX,side,profile){
 probe=[];draw()
 const list=probe.map(e=>({...e,x:e.x/scale,y:e.y/scale,a:e.a/(scale*scale)}));probe=null
 return pick(list,axisX,side,profile)
}

// ---------- overlays ----------
function leader(x,y,X,Y,L,k,leftSide){
 if(k<=0)return
 const tint=L.color,dx=X-x,dy=Y-y,d=clamp(k*1.48)
 bloom(x,y,44,44,tint.slice(0,7)+'7a')
 mark('M'+x+' '+y+'l'+dx*d+' '+dy*d,7,'#120d26b0')
 mark('M'+x+' '+y+'l'+dx*d+' '+dy*d,3,tint)
 oval(x,y,10,10,white,ink,4)
 const z=s(.5,1,k)
 if(!z)return
 const w=measure(L.label,64)+56
 block(X,Y,z,0,()=>{
   const x0=leftSide?-w+8:-8
   bloom(x0+w/2,0,w,128,tint.slice(0,7)+'30')
   box(x0,-50,w,100,tint,10)
   const n=parseInt(tint.slice(1,7),16),light=(.299*(n>>16)+.587*(n>>8&255)+.114*(n&255))/255>.5
   type(L.label,x0+w/2,4,64,light?'#141025':white)
   if(L.sub)type(L.sub,x0+w/2,96,48,white)
 })
}
function leaders(shot,t,anchors,leftSide){
 const list=shot.leaders.filter(L=>anchors[L.key])
 if(!list.length)return
 const order=[...list].sort((a,b)=>anchors[a.key].y-anchors[b.key].y),n=order.length
 const gap=n>1?Math.min(250,520/(n-1)):0,top=n>1?490-gap*(n-1)/2:0
 order.forEach((L,i)=>{
   const a=anchors[L.key]
   const Y=n>1?top+gap*i:clamp((a.y-150-190)/530)*530+190
   const X=leftSide?560:1360
   fade(L.off!=null?1-s(L.off,L.off+.3,t):1,()=>leader(a.x,a.y,X,Y,L,s(L.at,L.at+.55,t),leftSide))
 })
}
function ring(R,t,a,tint){
 if(!a||t<R.at)return
 fade(1-s(R.at+R.hold,R.at+R.hold+.4,t),()=>{
   const p=new Path2D();p.arc(a.x,a.y,a.r*1.05,-PI/2,-PI/2+tau*s(R.at,R.at+.6,t))
   ctx.shadowColor=tint;ctx.shadowBlur=23;mark(p,6,tint)
 })
}
function arrow(A,t,a){
 if(!a||t<A.at)return
 const k=s(A.at,A.at+.65,t)
 fade(s(A.at,A.at+.2,t),()=>block(a.x+a.r*1.05+40,a.y+70-100*k,.95,0,()=>{
   bloom(0,0,91,152,'#fa477250');path('M-28 86 Q15 38 1 -19 L-29 -16 L2 -102 L56 -31 L28 -26 Q38 44 -28 86Z',A.color||rose,null)
 }))
}
function marks(list,t,anchorsFor){
 for(const M of list){
   const a=anchorsFor(M)
   if(!a||t<M.at)continue
   const d=s(M.at,M.at+.18,t)
   block(a.x+(M.dx||0),a.y+(M.dy||0),d+.22*Math.sin(PI*d),.07,()=>{
     const c=M.kind==='check'?mint:rose
     bloom(0,0,94,94,c+'47')
     if(M.kind==='check')mark('M-30 2 L-8 26 L32 -28',14,c)
     else mark('M-29 -29 L29 29 M29 -29 L-29 29',14,c)
   })
 }
}
function stat(S,t,leftSide){
 if(!S||t<S.at)return
 const x=leftSide?480:1440,y=390,z=grow(S.at,t,.35)
 let value=S.value
 const m=/^(\d+)(%?)$/.exec(value)
 if(m)value=Math.round(+m[1]*s(S.at,S.at+.7,t))+m[2]
 block(x,y,z,0,()=>{
   bloom(0,0,420,190,S.color.slice(0,7)+'45')
   ctx.save();ctx.lineWidth=14;ctx.strokeStyle='#080811';ctx.font='220px '+DISPLAY;ctx.textAlign='center';ctx.textBaseline='middle';ctx.strokeText(value,0,0);ctx.restore()
   type(value,0,0,220,S.color)
 })
 if(S.label)fade(s(S.at+.2,S.at+.45,t),()=>{
   const w=measure(S.label,56);const k=Math.min(1,600/w)
   block(x,y+150,k,0,()=>{ctx.save();ctx.lineWidth=10;ctx.strokeStyle='#080811';ctx.font='56px '+DISPLAY;ctx.textAlign='center';ctx.textBaseline='middle';ctx.strokeText(S.label,0,0);ctx.restore();type(S.label,0,0,56,white)})
 })
}
function title(T,t){
 if(!T||t<T.at)return
 if(T.kicker)fade(s(T.at,T.at+.3,t),()=>type(T.kicker,960,80,49,white))
 const z=s(T.at+(T.kicker?.35:0),T.at+(T.kicker?.7:.35),t)
 if(z)block(960,172,z+.09*Math.sin(z*PI),0,()=>{
   const k=Math.min(1,1500/measure(T.text,110))
   ctx.scale(k,k);bloom(0,0,399,123,T.color.slice(0,7)+'51');type(T.text,0,0,110,T.color)
 })
}
function hud(t,shot){
 const G=F.group;if(!G||!shot.hud)return
 const n=String(G.number).padStart(2,'0'),of=G.of?'/ '+G.of:'',ticks=Math.min(G.of||0,12)
 fade(s(shot.start,shot.start+.3,t),()=>{
   type(n,104,101,66,F.accent,'left');if(of)type(of,104+measure(n,66)+14,109,33,'#99a1bf','left',true)
   type(G.name,104,169,46,white,'left')
   for(let i=0;i<ticks;i++){
     const on=i===G.number-1
     box(105,228+34*i,on?76:28,4,on?F.accent:'#55627a')
     type(String(i+1).padStart(2,'0'),on?194:146,231+34*i,17,on?F.accent:'#717d97','left',true)
   }
 })
}

// ---------- scenes ----------
function figureScene(shot,t){
 bg(t,shot.lines??.33)
 const v=VIEWS[shot.view],cam=camera(shot,t),leftSide=shot.place==='right'
 const sx=shot.place==='left'?770:shot.place==='right'?1150:960,sy=shot.sy??540
 const toScreen=()=>{ctx.translate(sx,sy);ctx.scale(cam.z,cam.z);ctx.translate(-cam.x,-cam.y)}
 const pose=cycle(shot,t),axis=sx-cam.x*cam.z
 lights(shot,t)
 const lit={...light}
 let anchors={}
 withColors(shot,()=>{
   const draw=()=>{ctx.save();toScreen();v.draw(pose);ctx.restore()}
   if(shot.scan&&t<shot.scanAt+1.1){
     const y=mix(-60,1140,s(shot.scanAt,shot.scanAt+1.05,t))
     light={};anchors=probed(draw,axis,leftSide?'left':'right',v.profile)
     ctx.save();ctx.beginPath();ctx.rect(0,0,1920,y);ctx.clip();light=lit;draw();ctx.restore()
     fade(s(shot.scanAt,shot.scanAt+.12,t)*(1-s(shot.scanAt+.95,shot.scanAt+1.1,t)),()=>{scanBar(960,y,1700,F.scanTint);for(const [d,c]of [[-79,'#94fbff'],[79,'#e2caff']])box(180,y+d,1560,4,c+'aa')})
   }else anchors=probed(draw,axis,leftSide?'left':'right',v.profile)
 })
 const floor=sy+(795-cam.y)*cam.z
 if(cam.z<1.25&&!['press'].includes(shot.view))mirror(floor)
 if(shot.ring)ring(shot.ring,t,anchors[shot.ring.key],shot.ring.color)
 if(shot.arrow)arrow(shot.arrow,t,anchors[shot.arrow.key])
 leaders(shot,t,anchors,leftSide)
 marks(shot.marks,t,M=>anchors[M.key])
 stat(shot.stat,t,leftSide)
 title(shot.title,t)
 hud(t,shot)
}
function lineupScene(shot,t){
 bg(t,shot.lines??.7)
 const hasTitle=!!shot.title
 const oy=hasTitle?205:150,k=hasTitle?.82:.86
 const zf=shot.zoomFrom??1.14,fx=[540,960,1380][shot.focus??1]
 const zt=1+(zf-1)*(1-ease.push(clamp((t-shot.start)/Math.min(.9,shot.end-shot.start))))
 lights(shot,t)
 const lit={...light},xs=[540,960,1380],views=['front','side','back']
 const per=[]
 withColors(shot,()=>{
   const draw=(collect)=>{
     ctx.save();ctx.translate(fx,540);ctx.scale(zt,zt);ctx.translate(-fx,-540)
     xs.forEach((x,i)=>{
       if(collect){probe=[]}
       block(x,oy,k,0,()=>views[i]==='front'?figure(false):views[i]==='side'?side():figure(true))
       if(collect){per[i]=pick(probe.map(e=>({...e,x:e.x/scale,y:e.y/scale,a:e.a/(scale*scale)})),fx+(x-fx)*zt,'right',i===1);probe=null}
     })
     ctx.restore()
   }
   for(const x of xs)bloom(fx+(x-fx)*zt,540+(oy+795*k-540)*zt,220*zt,14,'#a5b3db55')
   if(shot.scan&&t<shot.scanAt+1.1){
     const y=mix(90,oy+795*k+40,s(shot.scanAt,shot.scanAt+1.05,t))
     light={};draw(true)
     ctx.save();ctx.beginPath();ctx.rect(0,0,1920,y);ctx.clip();light=lit;draw(false);ctx.restore()
     fade(s(shot.scanAt,shot.scanAt+.12,t)*(1-s(shot.scanAt+.95,shot.scanAt+1.1,t)),()=>{scanBar(960,y,1540,F.scanTint);for(const [d,c]of [[-79,'#94fbff'],[79,'#e2caff']])box(226,y+d,1468,4,c+'aa')})
   }else draw(true)
 })
 mirror(540+(oy+795*k-540)*zt)
 // A title shot sweeps a light line across the row as the name lands.
 if(hasTitle){
   const T=shot.title,d=s(T.at,T.at+1.1,t)
   if(t>T.at&&t<T.at+1.5)fade(s(T.at,T.at+.15,t)*(1-s(T.at+1.1,T.at+1.5,t)),()=>scanBar(mix(0,960,d),oy+148*k/.84,1760*d,F.scanTint))
 }
 if(shot.cards){
   const n=shot.cards,gap=Math.min(127,1500/n),x0=960-gap*(n-1)/2
   for(let i=0;i<n;i++){
     const d=s(shot.start+.15+i*.065,shot.start+.52+i*.065,t)
     if(!d)continue
     const isPick=shot.pick===i+1,fl=isPick?s(shot.pickAt,shot.pickAt+.45,t):0
     const drop=shot.pick&&!isPick?s(shot.pickAt+.3,shot.pickAt+.8,t):0
     if(isPick&&fl>0){
       const up=s(shot.pickAt+.45,shot.pickAt+1.05,t)
       block(mix(x0+gap*i,960,up),mix(916-188,170,up),1+.5*up,0,()=>{ctx.scale(Math.abs(Math.cos(PI*fl))||.02,1);card(0,0,1,fl<.5?i+1:'?')})
     }else card(x0+gap*i,916-188*d-36*Math.sin(d*PI)+420*drop,d*.99*(1-drop*.4),i+1,-(1-d)*.3)
   }
 }
 marks(shot.marks,t,M=>per[M.figure??1]?.[M.key])
 title(shot.title,t)
 stat(shot.stat,t,false)
}

function captions(t){
 const g=F.groups.find(g=>t>=g.start&&t<g.end)
 if(!g)return
 box(0,770,1920,310,grad(0,770,0,1080,['#00000000','#02020a6a','#000000c4']))
 const words=F.words.slice(g.from,g.to),shown=words.filter(w=>t>=w.start-.02)
 if(!shown.length)return
 ctx.font='88px '+DISPLAY
 const width=w=>ctx.measureText(w.text).width
 const total=shown.reduce((u,w)=>u+width(w)+19,0)-19
 let x=-total/2
 block(960,955,Math.min(1,1710/total),0,()=>{
   ctx.textAlign='left';ctx.textBaseline='middle'
   for(const w of shown){
     const col=w.color==='gold'?gold:w.color==='red'?rose:w.color==='accent'?F.accent:white
     const y=(1-s(0,.093,t-w.start))*12
     ctx.lineWidth=11;ctx.strokeStyle='#080811';ctx.strokeText(w.text,x,y)
     ctx.fillStyle=col;ctx.fillText(w.text,x,y);x+=width(w)+19
   }
 })
}

window.setup=async(film,fontData)=>{
 F=film
 Object.assign(C,F.colors||{})
 HEADS.forEach((h,i)=>{if(!F.colors?.[h])C[h]=tone(C.shoulder,[1.12,.86,.62][i])})
 if(F.kit)Object.assign(kit,F.kit)
 if(fontData){
   const face=new FontFace('AtlasDisplay','url(data:font/ttf;base64,'+fontData+')')
   await face.load();document.fonts.add(face)
 }
 await document.fonts.load('88px Impact');await document.fonts.load('88px AtlasDisplay')
 learn()
 return {impact:document.fonts.check('88px Impact')}
}
window.paint=(t,w,quality=.95)=>{
 if(canvas.width!==w){canvas.width=w;canvas.height=Math.round(w*9/16/2)*2}
 scale=w/1920
 ctx.setTransform(scale,0,0,scale,0,0);ctx.globalAlpha=1;ctx.lineJoin='round';ctx.lineCap='round'
 light={}
 const shot=F.shots.find(x=>t>=x.start&&t<x.end)||F.shots[F.shots.length-1]
 if(shot.scene==='lineup')lineupScene(shot,t)
 else figureScene(shot,t)
 captions(t)
 for(const x of F.shots){
   if(x.start>0&&t>=x.start&&t<x.start+.12)fade(.13*(1-s(x.start,x.start+.12,t)),()=>box(0,0,1920,1080,'#abc3ff'))
 }
 return canvas.toDataURL('image/jpeg',quality).split(',')[1]
}
