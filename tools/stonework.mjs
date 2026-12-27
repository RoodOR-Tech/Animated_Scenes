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
  // Validate the rounded, welded mesh that actually ships in the scene.
  const edges=new Set();
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const a=indices[i+j], b=indices[i+(j+1)%3], key=a+','+b;
      if(a===b || edges.has(key))throw Error(name+': collapsed or repeated edge '+key);
      edges.add(key);
    }
  }
  if(!edges.size || points.some(p=>!p.every(Number.isFinite)))throw Error(name+': invalid geometry');
  for(const edge of edges){
    if(!edges.has(edge.split(',').reverse().join(',')))throw Error(name+': open edge '+edge);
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
// Forged crest and turned lantern pedestal.
const lily=mirror([[7,0],[7,16],[15,16],[15,22],[8,22],[19,34],[25,33],
  [29,26],[34,36],[31,46],[23,50],[15,47],[6,33],[11,57],[0,80]]);
await bake('lily','extrude2d('+tuples(lily)+',-3,3) | bevel(outer_rim,0.8)');
await bake('post','revolve([(0,0),(13,0),(13,4),(11,6),(10,22),(8,25),(8,28),(10,30),(10,33),(6,38),(0,38)],segs=12)');
// Open foot end leaves room for the lunge and walk-out. Coordinates in cm.
const shell=[[39,-68],[55,32],[36,73],[-36,73],[-55,32],[-39,-68],
  [-34,-67],[-50,31],[-33,68],[33,68],[50,31],[34,-67]];
await bake('casework','extrude2d('+tuples(shell)+',-38,0) | bevel(outer_rim,0.8)');
// The western figure walks sideways out of the case. Remove that rail up to the shoulder.
const breached=shell.map(([x,z])=>x<0 && z<0 ? [x===-39?-52:-47,15] : [x,z]);
await bake('breached','extrude2d('+tuples(breached)+',-38,0) | bevel(outer_rim,0.8)');
// Separate boards follow the shoulder taper, with staggered splinters at the break.
for(let i=0;i<5;i++){
  const x=(i-2)*14, end=[-42,-60,-47,-63,-51][i],head=72-Math.abs(i)*6;
  const board=[[x-6.8,end],[x-3,end+13],[x,end+4],[x+2,end+12],[x+6.8,end+2],
    [x+6.8,head-Math.max(0,i-2)*4],[x-6.8,head-Math.max(0,2-i)*4]];
  await bake('plank'+i,'extrude2d('+tuples(board)+',-4,0) | bevel(outer_rim,0.45)');
}
// Memorials in centimetres. Four square stations form the taper and pyramidion.
const square=r=>tuples([[-r,-r],[r,-r],[r,r],[-r,r]]);
await bake('obelisk','loft([(0,'+square(26)+'),(187,'+square(15)+'),(224,'+square(.4)+')],segs=8)');
const fracture=[[-32,104],[-19,113],[-11,95],[-4,99],[5,78],[12,90],[20,74],[32,80],[32,145],[-32,145]];
await bake('ruin','cyl(23,130,segs=20) | move(0,0,65) | cut(extrude2d('+tuples(fracture)+',-32,32,plane="xz"))');
await bake('urn','revolve([(0,0),(18,0),(18,4),(10,8),(9,14),(14,17),(21,24),(25,36),(24,43),(19,51),(15,53),(15,58),(20,59),(20,63),(16,64),(9,70),(4,71),(6,76),(0,82)],segs=16)');
const gable=[[-79,0],[79,0],[79,6],[0,36],[-79,6]];
await bake('gable','extrude2d('+tuples(gable)+',-29,29) | bevel(outer_rim,1.5)');
// Small props, in centimetres. The ruined lantern is assembled on its side.
const blade=mirror([[14,36],[14,16],[11,8],[0,0]]).reverse();
await bake('spade','extrude2d('+tuples(blade)+',-1,1) | bevel(outer_rim,0.35)');
await bake('rubble','loft([(0,[(-9,-6),(5,-8),(12,2),(3,7),(-8,4)]),(8,[(-6,-2),(3,-5),(6,1),(2,4),(-4,3)])],segs=8)');
await bake('vent','revolve([(0,0),(13,0),(13,2),(6,6),(6,10),(7,10),(7,11),(0,11)],segs=12)');
const html=readFileSync(file,'utf8');
const pattern=/^const carvedStone = .*;$/m;
if(!pattern.test(html))throw Error('Stonework declaration missing');
const updated=html.replace(pattern,'const carvedStone = '+JSON.stringify(meshes)+';');
if(process.argv.includes('--check')){
  if(updated!==html)throw Error('Embedded stonework is stale. Run npm run build in tools/');
  console.log('Verified '+Object.keys(meshes).length+' embedded meshes');
}else writeFileSync(file,updated);
