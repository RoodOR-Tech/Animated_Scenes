// From tools/: npm install && npm run build. The scene needs no runtime dependencies.
import {exportMesh} from 'sculta-3d';
import {readFileSync,writeFileSync} from 'node:fs';
const file=new URL('../rood-hill-cemetery.html',import.meta.url);
const meshes={};
async function bake(name,shape){
  const bytes=await exportMesh('stone = '+shape,'stl',{strict:true});
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const points=[],indices=[],lookup=new Map();
  for(let i=0;i<view.getUint32(80,true);i++){
    for(let j=0;j<3;j++){
      const p=[0,1,2].map(k=>+view.getFloat32(96+i*50+j*12+k*4,true).toFixed(4));
      const key=p.join(',');
      if(!lookup.has(key)){lookup.set(key,points.length);points.push(p);}
      indices.push(lookup.get(key));
    }
  }
  meshes[name]=[points,indices];
}
const tuples=points=>'['+points.map(p=>'('+p.join(',')+')').join(',')+']';
const mirror=side=>side.concat(side.slice(0,-1).reverse().map(([x,y])=>[-x,y]));
const crowns=[
  [[48,72],[45,82],[37,90],[25,96],[12,99],[0,100]],
  [[48,67],[37,73],[24,88],[0,100]],
  [[48,76],[39,76],[39,87],[26,87],[26,93],[0,100]],
  [[48,80],[37,80],[30,91],[20,98],[0,100]],
  [[48,71],[41,77],[41,84],[48,87],[48,90],[0,100]],
  [[48,85],[38,85],[31,93],[15,93],[0,100]]
];
for(const [i,crown] of crowns.entries()){
  const path=mirror([[48,0],...crown]);
  await bake('slab'+i,'extrude2d('+tuples(path)+',-10,10) | bevel(outer_rim,1.3)');
}
const cross=[[10,0],[10,55],[39,55],[45,50],[50,50],[50,76],[45,76],[39,71],[10,71],[10,89],[16,94],[16,100],[0,100]];
await bake('cross','extrude2d('+tuples(mirror(cross).filter(([x])=>x!==0))+',-10,10) | bevel(outer_rim,1.5)');
await bake('ring','revolve([(0,-4),(30,-4),(32,-2),(32,2),(30,4),(0,4)],segs=24) | cut(cyl(20,12,segs=24))');
await bake('collar','revolve([(16,0),(28,0),(28,3),(25,6),(25,9),(28,12),(28,15),(16,15)],segs=20)');
await bake('spire','revolve([(0,0),(18,0),(18,6),(13,10),(13,16),(17,20),(12,25),(5,63),(0,76)],segs=8)');
const html=readFileSync(file,'utf8');
const pattern=/^const carvedStone = .*;$/m;
if(!pattern.test(html))throw Error('Stonework declaration missing');
writeFileSync(file,html.replace(pattern,'const carvedStone = '+JSON.stringify(meshes)+';'));
