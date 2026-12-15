// The athlete: anime anatomy plates drawn with Canvas 2D. Figure units are 1/800 of
// the figure height. The figure's head top sits at y 0 and the feet at about y 795.
const PI=Math.PI, tau=2*PI, clamp=x=>Math.min(1,Math.max(0,x)),smooth=x=>(x=clamp(x),x*x*(3-2*x))
const s=(a,b,v)=>smooth((v-a)/(b-a)),mix=(a,b,k)=>a+(b-a)*k
const canvas=document.createElement('canvas');document.body.style='margin:0;background:black';document.body.append(canvas)
let ctx=canvas.getContext('2d',{alpha:false})
const C={chest:'#fa4354',shoulder:'#c596ff',abs:'#19ece0',back:'#3c9dff',biceps:'#ffed41',triceps:'#ff9e2c',arm:'#fa81c1',quads:'#978bff',hams:'#f4bf3c',calf:'#fa5086',side:'#3fdb8e'}
// Mix a hex color toward black (k<1) or white (k>1). Optional alpha as two hex digits.
function tone(hex,k,alpha=''){
 const n=parseInt(hex.slice(1,7),16),c=[n>>16,n>>8&255,n&255].map(v=>Math.round(k<=1?v*k:v+(255-v)*(k-1)))
 return '#'+c.map(v=>Math.max(0,Math.min(255,v)).toString(16).padStart(2,'0')).join('')+alpha
}
let kit={shorts:'#11864a'}
// While probe is an array, every colored plate logs its center and area in canvas pixels.
// The film uses this to aim leader lines, rings and marks at any muscle in any pose.
let probe=null
function note(part,x,y,area){
 if(!probe)return
 const m=ctx.getTransform(),p=m.transformPoint({x,y})
 probe.push({part,x:p.x,y:p.y,a:Math.abs(m.a*m.d-m.b*m.c)*area})
}
const ink='#181925',fine='#434252a2',coal='#0a0b14',paper='#f5f5fa'
let light={},baseY=0
const both=fn=>{for(const j of [-1,1]){ctx.save();ctx.scale(j,1);fn(j);ctx.restore()}}
const block=(x,y,scale,angle,fn)=>{ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);fn();ctx.restore()}
function path(d,fill=null,line=ink,w=1.65){
 const p=typeof d==='string'?new Path2D(d):d
 if(fill){ctx.fillStyle=fill;ctx.fill(p)}
 if(line){ctx.strokeStyle=line;ctx.lineWidth=w;ctx.stroke(p)}
}
const mark=(d,w=1,col=fine)=>path(d,null,col,w)
function oval(x,y,w,h,fill,stroke=null,line=1){let p=new Path2D();p.ellipse(x,y,w,h,0,0,tau);path(p,fill,stroke,line)}
function grad(x,y,u,v,colors){let g=ctx.createLinearGradient(x,y,u,v);colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g}
function plate(d,x,y,w,h,part,tilt=0) {
 const p=new Path2D(d)
 if(part)note(part,x+w/2,y+h/2,w*h)
 let g=ctx.createRadialGradient(x+w*.36,y+h*.31,0,x+w*.38,y+h*.34,Math.max(w,h)*.76)
 for(const [n,c]of [[0,'#fff'],[.48,'#eeeef4'],[.77,'#b9b9cb'],[1,'#81839b']])g.addColorStop(n,c)
 path(p,g,null)
 ctx.save();ctx.clip(p)
 const a=light[part]||0
 if(a){ctx.globalAlpha*=a*.85;path(p,C[part],null);ctx.globalAlpha/=a*.85}
 // Dry brush edge on the side opposite the key light.
 ctx.lineWidth=1
 ctx.strokeStyle='#1c193a44';ctx.beginPath()
 for(let i=0;i<w*.42;i++){
   const t=i/(w*.42),u=x+w*t,v=y+h*(.73+.16*Math.sin(t*2.4+tilt))
   ctx.moveTo(u,v+5*Math.sin(i*2.6));ctx.lineTo(u-7,v+14+3*Math.cos(i*7))
 }
 ctx.stroke()
 ctx.strokeStyle='#14132a22';ctx.lineWidth=4;ctx.translate(-1,-1.4);ctx.stroke(p);ctx.restore()
 mark(p,1.45,'#292839ec')
}
function hair(profile,rear){
 const shape=profile?'M-44 66 Q-60 30 -38 17 Q-12 -6 20 5 Q55 12 48 51 L39 91 L30 79 L24 92 L18 64 L7 61 L-6 69 L-13 59 L-24 71 L-27 60 L-39 71Z':'M-44 65 Q-55 36 -39 18 Q-18 -6 15 4 Q51 12 48 50 L40 73 L31 58 L27 70 L16 61 L12 72 L4 62 L-4 73 L-12 58 L-20 70 L-25 60 L-35 73 L-39 59Z'
 path(shape,coal,'#656678',1.3)
 let seed=459
 const rand=()=>((seed=Math.imul(seed,16807)>>>0)/4294967296)
 for(let i=0;i<165;i++){
  let a=rand()*tau, r=rand(),dx=Math.cos(a),dy=Math.sin(a)
  let u=dx*24-3,v=dy*25+33,ex=dx*(43+rand()*13),ey=37+dy*(34+rand()*9)
  if(dy>.2){ey=55+rand()*23;if(profile&&dx<0)ey-=6;if(rear)ey+=16*(1-Math.abs(dx))}
  const k=(rand()-.5)*28
  const d='M'+u+' '+v+' Q'+(ex+k)+' '+(v-14)+' '+ex+' '+ey+' Q'+(ex-6*dx+k)+' '+(v+7)+' '+(u-8)+' '+(v+10)+'Z'
  path(d,i%4?'#090910':'#10101c',i%4?'#1c1c2c':'#4d4e63',.47)
  if(i%3===0)mark('M'+(u-1)+' '+v+' Q'+(ex+k-4)+' '+(v-15)+' '+(ex+3)+' '+(ey+2),.58,'#8d8c9c88')
 }
}
function head(back=false,profile=false){
 if(profile){
  plate('M-24 85 Q-6 116 -22 141 Q-9 138 6 143 L44 147 Q15 112 27 72Z',-10,84,55,59)
  path('M-23 88 L-9 127 L-5 96', '#57586b',null)
  plate('M-43 33 L-41 67 L-52 80 L-45 84 L-41 96 L-31 112 Q-25 116 -3 96 L12 75 Q30 81 27 56 L19 23Z',-47,25,75,87)
  mark('M-45 88 L-32 87 M-39 92 L-34 92 M-42 80 l6 1 M-42 65 L-32 66 L-25 62 M11 71 q3 -14 10 -10 l-3 6 M5 83 L-4 96 M9 94 Q5 123 -7 134',1.4,ink)
 }else{
  plate('M-24 65 Q-22 102 -32 113 C-45 122 -65 124 -78 140 C-61 139 -12 144 0 154 C12 144 61 139 78 140 C65 124 45 122 32 113 Q22 102 24 65Z',-45,90,90,75)
  both(()=>{
    plate('M32 63 Q54 46 44 77 L32 86Z',31,57,15,26)
    mark('M25 85 Q23 108 6 133 M27 111 Q40 124 57 130 M18 112 L9 132 M48 137 Q21 129 16 138 M7 140 Q3 145 1 140 M23 120 Q18 125 17 129',1.05)
  })
  if(!back){
    path('M-27 87Q-10 113 0 117Q14 110 26 87Z','#454559',null)
    plate('M-37 48 L-32 84 Q-20 101 -6 109 Q0 112 6 109 Q20 101 32 84 L37 48Z',-40,43,80,65)
    both(()=>mark('M5 65 L23 60 L31 64 M8 68 Q22 73 27 65 M14 69l4 1 M28 73L21 77 M32 79 L25 89',1.2,ink))
    mark('M-3 73 L-4 80 L2 81 M-10 91 Q-3 89 12 91 M-4 95 L5 95 M-2 84 L2 84',1.1,ink)
  }else mark('M0 96L0 147 M-12 94 L-5 129 M12 94 L5 129')
 }
 hair(profile,back)
}
function torso(back=false){
 both(()=>{
   plate('M0 147 L80 145 L95 201 Q79 244 64 284 L61 310 L67 356 L0 376Z',0,149,96,218,back?'back':'abs')
   if(!back){
     plate('M70 218 Q82 227 67 269 L60 318 L46 345 L26 361 L33 282Z',35,233,44,111,'side')
     for(let i=0;i<3;i++)block(-4*i,i*17,1,0,()=>{plate('M72 217 Q76 236 45 246 L34 235 Q48 234 72 217Z',40,217,35,28,'side')})
     for(const [i,y] of [221,255,286,316].entries())block(0,y,1,0,()=>{
       const w=39-i*2,h=i===3?45:34
       plate('M2 6 Q8 -3 '+w+' 2 Q'+(w+5)+' 14 '+(w-5)+' '+(h-3)+' L14 '+h+' Q-2 '+h+' 2 6Z',0,0,w,h,'abs')
       mark('M7 5 Q15 0 30 4 M26 9 L33 6',.73)
     })
     plate('M1 159 C18 142 66 130 82 152 L90 191 Q85 214 57 225 C27 230 5 223 3 211 L0 185Z',1,142,82,85,'chest')
     mark('M6 162 Q22 150 70 146 M10 170 L17 166 M75 190 Q66 209 48 217 M62 216 Q25 230 10 214 M1 172 L6 180 M7 142 L15 150',1.1)
     oval(62,206,3.1,2.1,'#5d576777',fine,.7)
   }else{
     plate('M0 136 Q24 117 74 139 L87 200 Q79 254 56 284 L40 350 L4 345Z',1,142,84,160,'back')
     plate('M78 152 Q45 150 22 171 L43 225 Q68 225 86 201Z',26,153,57,66,'back')
     plate('M4 125 L24 111 Q38 123 82 141 Q27 162 27 194 Q29 221 4 255 L0 206Z',0,118,56,138,'back')
     mark('M0 146 Q13 173 8 211 M42 229 L19 254 L5 301 M59 258 Q24 295 24 335 M61 278 L44 328 M0 255Q9 272 5 327 M27 142 Q19 151 17 170',1.6)
   }
 })
 if(!back){mark('M-32 139 Q-3 143 0 153 Q3 143 32 139 M-4 307Q0 321 4 307',1.6,ink);oval(0,312,2,2,ink)}
}
function palm(){
 plate('M-13 0 L12 0 Q23 28 14 50 L7 65 L1 68 L-3 65 L-9 65 L-13 56 L-14 36 Q-16 29 -19 43 L-22 42 Q-29 28 -13 0Z',-22,1,43,64)
 mark('M-13 19L-16 32 M-7 43L-7 60L-4 65 M0 42L0 62L2 66 M7 43 L7 58L5 65 M-9 11 L-5 28 M4 9L6 27 M13 20L11 29')
}
function fist(){
 plate('M-17 -6 Q-30 -27 -15 -35 Q-7 -44 3 -38 Q19 -39 22 -26 L23 -7 L12 9 L-13 10Z',-20,-42,40,53)
 mark('M-13 -32L-12 -16 M-3 -37 L-3 -16 M7 -35L7 -14 M16 -29L16 -12 M-19 -11Q-9 -21 5 -15 L-5 -7',1.8)
}
function arm(back,lift=0){
 ctx.save()
 if(lift){ctx.translate(100,176);ctx.rotate(-lift);ctx.translate(-100,-176)}
 plate('M78 187 Q68 226 97 271 L106 280 Q126 264 128 230 Q129 193 106 177Z',81,186,48,95,back?'triceps':'biceps')
 plate('M113 184 Q145 211 129 249 L116 270 Q124 246 118 225Z',114,192,26,68,back?'biceps':'triceps')
 plate('M98 259 Q101 275 124 242 C148 258 139 316 136 348 L132 386 L109 386 C113 353 89 301 98 259Z',95,253,46,128,'arm')
 mark('M106 269L114 288 L123 268 M130 264 Q131 273 119 303 L119 353 M105 278 Q102 297 113 317 M117 232L112 254 M129 203Q133 215 131 225')
 if(lift){block(124,392,1,PI,fist);metalDisc(124,400,30)}
 else block(122,382,1,-.04,palm)
 ctx.restore()
 if(lift){ctx.save();ctx.translate(74,150);ctx.rotate(-lift*.42);ctx.translate(-74,-150)}
 plate('M64 136 C105 128 144 167 116 211 Q109 203 83 195 Q81 166 55 143Z',59,137,61,74,'shoulder')
 mark('M65 151Q93 147 108 190 M112 204L114 187 M82 145Q111 153 115 174 M77 186L66 167 M99 199L105 207')
 if(lift)ctx.restore()
}
function leg(back){
 plate('M12 436 L83 428 Q95 485 72 551 L69 585 Q43 599 35 575 C29 549 6 491 12 436Z',9,430,77,152,back?'hams':'quads')
 plate('M44 575 Q80 549 74 591 Q95 630 72 693 L71 746 L51 748 Q47 715 37 685 C21 631 28 615 36 591Z',32,564,58,184)
 plate('M36 587 Q19 614 34 669 Q46 693 54 724 L51 654 Q72 691 76 674 Q95 622 71 588 L55 570Z',28,583,57,113,'calf')
 if(back)mark('M16 463Q22 503 47 546L51 572 M75 467L66 535L56 565 M53 596 Q65 636 52 667 M29 632 Q31 665 45 684 M41 576L66 589',1.6)
 else {
   plate('M32 546Q31 588 49 601 L58 596 Q76 570 75 545 L66 565 L57 560 Q48 550 42 566Z',30,549,43,55)
   mark('M27 457 Q31 505 56 545 L65 552 M69 462Q85 507 65 541 M36 495Q28 553 44 562 M75 478 Q62 508 60 538 M36 566L40 546 M49 568 L62 570 M40 597Q48 617 58 698 L60 736 M71 594 Q84 629 69 666',1.5)
 }
 plate('M50 732 L72 732 L78 757 L107 777 Q118 793 96 794 L56 787 Q42 784 48 762Z',48,732,61,70)
 mark('M74 750 L65 756 L82 776 M55 746L57 765 M92 774 L98 785 M102 781L106 789 M82 774L88 786')
}
function shorts(back){
 const k=kit.shorts,fold=grad(-85,350,91,476,[tone(k,.42),k,tone(k,.85),tone(k,.45),tone(k,.72)])
 path('M-65 343 Q0 355 65 343 C74 366 92 412 94 473 Q51 486 7 477 L0 448 L-7 477 Q-51 486 -94 473 C-92 412 -74 366 -65 343Z',fold,ink,2)
 mark('M-65 351 Q0 365 65 351 M-65 358 Q0 372 65 358 M0 362L0 448',2,tone(k,.4))
 both(()=>{
   mark('M69 360 Q81 421 88 470 M5 437L51 423L17 438 M8 448L30 462L14 446 M40 364L33 395M50 365L53 379',1.4,tone(k,.2,'aa'))
   mark('M15 473Q55 477 90 468 M68 373L79 454 M17 361L11 396',1.05,tone(k,1.6,'75'))
 })
 if(!back)mark('M-6 359L3 363 L12 393 M4 362L-10 392',2.4,tone(k,.22))
}
function figure(back=false,lift=0){both(()=>leg(back));torso(back);shorts(back);head(back);both(()=>arm(back,lift))}
function sideBody(){
 plate('M-27 134 Q-11 110 11 84 C17 119 53 118 63 151 Q72 166 61 198 L26 285 Q14 318 45 365 L-50 368 Q-51 323 -56 301 Q-56 252 -67 228 L-64 176Z',-62,102,125,240,'back')
 plate('M-59 213 L-7 209 Q15 273 25 292 L31 347 L-48 364 C-67 296 -49 274 -61 242Z',-59,212,82,142,'abs')
 for(let j=0;j<4;j++)block(j*1.5,21*j,1,0,()=>{
   plate('M-24 208 L10 200 Q-10 232 -36 236 Q-23 222 -24 208Z',-29,203,36,34,'side')
   mark('M-52 215 Q-36 221 -34 241 L-43 250 M-25 219L-43 227')
 })
 plate('M-21 139 Q-48 148 -70 193 C-92 238 -64 245 -44 238 Q-3 232 8 188 L2 142Z',-76,154,76,87,'chest')
 mark('M-60 230 Q-48 234 -21 215 M-46 173L-34 155 M-50 166L-22 144 M-58 212Q-58 228 -40 226 M-54 264Q-41 275 -40 287 M-45 318L-29 340 M-9 300L5 287M-25 321L-13 311 M-48 230L-55 237',1)
 oval(-65,225,3,2,'#67556d77',fine,.65)
 block(-15,0,1,0,()=>head(false,true))
 mark('M-9 80Q-5 122 -28 142 M7 105 L5 132 L34 143 M-25 142L-6 140 M14 123 L28 132')
}
const delt='M-30 159 Q-11 131 13 134 C57 135 70 161 62 201 Q44 206 28 236 Q5 231 -13 209 C-30 201 -45 186 -30 159Z'
// The three deltoid heads (side view only). Each lights on its own: light['front-delt'] etc.
const HEADS=['front-delt','side-delt','rear-delt']
function shoulder(){
 plate(delt,-36,132,98,103,'shoulder')
 ;[[-19,165],[16,180],[50,196]].forEach(([x,y],i)=>note(HEADS[i],x,y,2400))
 ctx.save();ctx.clip(new Path2D(delt))
 const slabs=['M-46 137 L14 129 Q-24 162 12 226 L-45 218Z','M14 129 Q-24 162 12 226 L31 240 Q65 173 26 131Z','M26 131Q65 173 31 240L85 213L80 114Z']
 slabs.forEach((d,i)=>{
   const a=light[HEADS[i]]||0
   if(a>0){ctx.save();ctx.globalAlpha*=a;path(d,C[HEADS[i]]+'d0','#f6ebff',1.7);ctx.restore()}
 })
 ctx.restore()
 mark('M-23 199 Q-17 207 0 212 M12 138 Q-17 159 7 214 M25 139 Q55 153 53 186 L46 202 M38 142 Q70 162 55 195 M42 204 L34 218 M-29 182 Q-31 165 -13 150 M-2 220L15 228',1.02,'#3e344d99')
 mark('M-16 150 Q8 123 40 145 M57 155L63 174',1.45,'#fafaffb0')
}
function upper(){
 plate('M7 184 Q29 163 62 186 Q75 210 50 270 L32 310 L7 307 L-8 259Z',-4,185,70,120,'triceps')
 plate('M-14 187 Q-26 223 -13 271 Q-5 293 12 291 C26 278 39 230 32 191Z',-16,195,47,98,'biceps')
 mark('M56 208 C51 232 58 249 39 266 M40 229L28 261 M-10 246L-6 266 M16 277L9 295')
}
function lower(bent=false){
 plate('M-17 -12 Q3 -22 19 -14 C41 6 14 42 -7 82 L-19 120 L-44 115 C-36 81 -42 48 -25 19Z',-40,-14,66,112,'arm')
 mark('M-9 -8 Q-10 18 -30 58 M25 3Q18 17 9 21 L-22 93 M-25 25L-34 45 M-25 58L-35 110 M16 -16L9 10')
 block(-31,117,1,.11,bent?fist:palm)
}
function sideShin(){
 plate('M-39 -19 L18 -10 Q32 26 34 66 Q12 129 17 179 L-22 186 Q-35 110 -38 59 L-48 4Z',-42,-8,73,190)
 plate('M6 2 Q45 46 32 96 L13 150 Q-18 90 -9 50Z',-12,0,53,144,'calf')
 mark('M-36 13 Q-10 50 -19 85 L-15 147 M-42 12L-28 20 M-35 45L-26 153 M26 65L20 88 M-4 96 L10 148')
}
function sideFoot(){
 plate('M-24 -27 L16 -27 Q15 -10 23 7 Q25 23 3 24 L-78 24 Q-104 19 -92 11 L-58 3Z',-83,-21,100,46)
 mark('M-12 -16L-6 -5L-16 4 M-58 7 L-74 11L-85 13 M-88 18L-81 20 M-41 16 L-18 11 M-57 12 L-37 4')
}
function sideThigh(){
 plate('M-44 -12 L49 -15 Q60 72 28 159 L20 198 L-19 208 L-42 191 Q-38 147 -48 117 C-63 89 -68 20 -44 -12Z',-56,0,102,200,'hams')
 plate('M-43 -18 L22 23 C44 66 22 145 -19 174 Q-31 170 -40 158 L-41 177 Q-49 137 -58 98 Q-67 46 -43 -18Z',-61,28,89,141,'quads')
 mark('M-41 112L-30 159 M16 73L12 111L-11 152 M24 99L19 134 M22 141L8 178 M-44 146L-33 169L-24 174 M-30 190L-18 195',1.35)
}
function sideShorts(){
 const k=kit.shorts
 path('M-54 343 Q5 345 46 332 C67 360 74 407 53 439 L53 473 Q-10 486 -64 471 Q-64 374 -54 343Z',grad(-69,356,74,438,[tone(k,.42),tone(k,.88),k,tone(k,.4)]),ink,2)
 mark('M-53 356 Q1 360 52 345 M-47 366L-53 465M-61 463 Q-13 475 51 463 M-20 357 L-27 416 M4 366L19 403L-1 393 M51 432 L37 449',1.8,tone(k,.27,'a1'))
 mark('M-45 361L-50 459 M-40 412L-35 373 M-14 361L-19 395 M-58 368L-58 411',1,tone(k,1.7,'77'))
}
function metalDisc(x,y,r){
 block(x,y,r/80,0,()=>{
  oval(0,0,80,80,grad(-51,-68,60,70,['#ced1de','#282834','#090910','#272831']),ink,3)
  oval(0,0,71,71,grad(-36,-67,41,71,['#474858','#181821','#06060e']),'#050509',2)
  for(const d of [62,53,21])oval(0,0,d,d,null,'#72738070',1.6)
  oval(0,0,17,17,'#535766','#989da9',2);oval(0,0,9,9,ink,coal,2)
 })
}
function side(curl=0){
 block(0,577,1,0,sideShin);block(0,765,1,0,sideFoot)
 block(0,395,1,0,sideThigh);sideBody();sideShorts();upper()
 block(17,288,1,2.08*curl,()=>{
   lower(curl>0)
   if(curl>0)metalDisc(-32,117,43)
 })
 shoulder()
}
function squat(bend){
 // Fixed feet, two bone chain from the ankle through the knee to the hip.
 const shin=.08+.4*bend,thigh=.09+1.16*bend
 const kx=-187*Math.sin(shin),ky=764-187*Math.cos(shin)
 const hx=kx+186*Math.sin(thigh),hy=ky-186*Math.cos(thigh)
 block(0,765,1,0,sideFoot)
 block(kx,ky,1,-shin,sideShin);block(hx,hy,1,thigh,sideThigh)
 block(hx,hy,1,-.06-.43*bend,()=>block(0,-390,1,0,()=>{
   sideBody();sideShorts();upper()
   block(16,286,1,-2.72,()=>lower(true))
   shoulder();metalDisc(43,139,66)
 }))
}
function limb(x,y,X,Y,width,forearm){
 const part=forearm?'arm':'triceps'
 const len=Math.hypot(Y-y,X-x)
 block(x,y,1,Math.atan2(Y-y,X-x),()=>{
   ctx.scale(len/110,width/50)
   if(!forearm){
    plate('M-6 -24 Q29 -40 63 -26 Q106 -29 124 -14 Q137 3 119 20 Q92 26 76 20 Q26 42 -6 28Z',-5,-35,130,68,part)
    mark('M12 -20 Q56 -1 78 15 Q103 17 108 10 M22 -23 Q68 -30 95 -11 M55 22 L68 17')
   }else{
    plate('M-12 -17 Q15 -32 45 -24 Q73 -14 111 -16 L112 16 Q85 14 56 20 Q25 30 -5 21 Q-28 12 -12 -17Z',-16,-29,123,52,part)
    mark('M-8 -10 Q22 -22 43 -13 L91 -5 M12 17Q30 22 57 9 L95 6 M18 -9L38 2 M-11 11L-16 3 M82 10L100 10')
   }
 })
}
function press(lift){
 // Incline bench, paired elbows track the grip.
 block(0,0,1,.21,()=>{
  const barY=202-149*lift
  path('M-102 -60 L104 -60L80 445 L-81 445Z','#181825','#484953',3)
  both(()=>{path('M207 -130L226 -130L226 460L207 460Z',grad(207,0,225,0,['#232331','#757786','#161621']),coal)
    for(let y=-80;y<450;y+=35)oval(217,y,3.5,5,coal)
    const ex=187-35*lift,ey=barY+103
    limb(88,181,ex,ey,56,false)
    limb(ex,ey,149,barY,48,true)
  })
  torso();shorts(false);head(false)
  both(()=>{plate('M58 145 Q116 118 125 199 L100 208 Q79 201 58 145Z',61,139,65,68,'shoulder')})
  path('M-320 '+(barY-5)+'h640v10h-640Z',grad(0,barY-5,0,barY+5,['#66697b','#fafaff','#868797','#20212e']),ink)
  both(()=>{block(151,barY+14,1,0,fist)
   for(const x of [248,261,274])oval(x,barY,20,105,grad(x-20,barY-90,x+21,barY+88,['#55586e','#10111c','#242732']),coal,2)
   oval(281,barY,15,99,'#12131c','#5c5b63',1.55)
  })
 })
}
