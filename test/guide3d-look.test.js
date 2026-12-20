// 3D guide: one character in every picture, and the film gets the guide video together with the approved pictures
const test=require("node:test"),assert=require("node:assert"),g=require("../lib/guide3d"),fs=require("fs"),os=require("os"),path=require("path");const P="data:image/png;base64,AAAA",L="data:image/png;base64,LOOK";
const {Readable}=require("stream");
test("pictures after the first are tied to it, and the film gets guide + pictures",async()=>{
 for(const sc of["world","dunes"]){assert.match(g.stillPrompt(sc,"s3","","","a man",null,"","",true),/LAST reference picture/);assert.doesNotMatch(g.stillPrompt(sc,"s3","","","a man",null,"",""),/LAST reference/)}
 const s={s1:P,s2:P,s3:P,s4:P},r=g.videoRequest("muse","world",10,"",s,"a man walks",null,"","","https://x.y/g.mp4");assert.equal(r.body.input_references.length,5);assert.equal(r.body.input_references[0].type,"video_url");assert.equal(r.video,1.7);assert.match(r.body.prompt,/Preserve the original camera/);assert.ok(g.videoRequest("muse","world",10,"",s,"a",null,"","","http://x").error);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"g3-")),calls=[];let verdict='{"ok":true,"same":false,"problems":"other man"}',fal=true;
 const ctx={STORE:dir,API:"https://or",POLL_MS:1,getKey:()=>"k",orHeaders:()=>({}),readBody:async q=>q.b,spend:{capBlock:async()=>null,log(){}},history:null,send:(q,c,o)=>{q.out={c,o}},providers:{falUpload:async()=>{if(!fal)throw new Error("401");return "https://cdn/g.mp4"}},
  orFetch:async(u,o)=>{const b=o.body&&JSON.parse(o.body);calls.push({u,b});const j=/images/.test(u)?{data:[{b64_json:"QQ=="}]}:/chat/.test(u)?{choices:[{message:{content:verdict}}]}:/content/.test(u)?null:o.method==="POST"?{id:"v1"}:{status:"completed"};return{ok:true,status:200,json:async()=>j,arrayBuffer:async()=>new ArrayBuffer(4)}}};
 const h=require("../routes/guide3d")(ctx),go=async(p,b,m="POST")=>{const q={};await h({method:m,b},q,new URL("http://x/api/guide3d"+p));return q.out};
 await go("/still",{scene:"world",shot:"s1",frame:P,idea:"a man",look:L});assert.deepEqual(calls.at(-1).b.input_references.map(x=>x.image_url.url),[P,L]);
 let c=await go("/check",{image:P,scene:"world",look:L});assert.equal(c.o.ok,false);assert.equal(c.o.onlyLook,true);verdict='{"ok":true,"same":true}';c=await go("/check",{image:P,scene:"world",look:L});assert.equal(c.o.ok,true);
 const sid="0123456789ab";fs.mkdirSync(path.join(dir,"work/guide3d/export-"+sid),{recursive:true});fs.writeFileSync(path.join(dir,"work/guide3d/export-"+sid,"guide.mp4"),"x");
 const b={guide:sid,model:"muse",scene:"world",seconds:10,stills:s,idea:"a man"};let v=await go("/video",b);assert.equal(v.c,200);for(let i=0;i<50;i++)await new Promise(r=>setTimeout(r,4));const sent=calls.find(x=>/videos$/.test(x.u)).b;assert.equal(sent.input_references[0].video_url.url,"https://cdn/g.mp4");assert.equal(sent.input_references.length,5);assert.equal((await go("/"+v.o.id,0,"GET")).o.status,"done");
 fal=false;v=await go("/video",b);await new Promise(r=>setTimeout(r,20));assert.match((await go("/"+v.o.id,0,"GET")).o.error,/could not be sent/);
 fal=true;assert.equal((await go("/video",{guide:sid,model:"guided",seconds:5,idea:"a"})).c,200);
});
