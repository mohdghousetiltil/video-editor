const fs=require('fs');(async()=>{const all=[];for(let o=0;o<3000;o+=250){const j=await(await fetch(`https://ambientcg.com/api/v2/full_json?sort=popular&limit=250&offset=${o}&include=downloadData,tagData`)).json();all.push(...j.foundAssets);if(j.foundAssets.length<250)break;}
const types={};for(const a of all)types[a.dataType]=(types[a.dataType]||0)+1;console.log(types);
const pick=a=>{const d=a.downloadFolders&&a.downloadFolders.default&&a.downloadFolders.default.downloadFiletypeCategories;if(!d)return null;const z=d.zip&&d.zip.downloads||[];return z.find(x=>x.attribute==='1K-JPG')||z.find(x=>/1K/.test(x.attribute))||z.find(x=>/glb|gltf/i.test(x.attribute))||null};
const rows=all.map(a=>({id:a.assetId,type:a.dataType,tags:a.tags,dl:pick(a)})).filter(r=>r.dl);
fs.writeFileSync('acg.json',JSON.stringify(rows));
const sum=rs=>(rs.reduce((t,r)=>t+r.dl.size,0)/1e9).toFixed(2);console.log('with 1K', rows.length, sum(rows),'GB; top 500', sum(rows.slice(0,500)),'GB; non-material', rows.filter(r=>r.type!=='Material').map(r=>r.type+':'+r.id).slice(0,10));
console.log(JSON.stringify(rows[0].dl));})();
