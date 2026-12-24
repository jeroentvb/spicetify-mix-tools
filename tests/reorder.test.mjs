import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Resolve the project's extensionless TS imports in native Node. No npm dependencies.
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    const candidate = new URL(specifier + '.ts', context.parentURL);
    if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
  }
  return nextResolve(specifier, context);
}});
const { reorderInPlace } = await import('../src/services/playlist.ts');
const A={uri:'spotify:track:syntheticA',uid:'a'};
const B={uri:'spotify:track:syntheticB',uid:'b'};
const C={uri:'spotify:track:syntheticC',uid:'c'};
function fixture(initial, fail=false) {
  let rows=[...initial]; const events=[];
  globalThis.Spicetify={Platform:{PlaylistAPI:{
    getContents:async()=>({items:[...rows]}),
    _playlistServiceClient:{modify:async({request})=>{
      events.push(request.operation);
      if (fail) throw Error('simulated move failure');
      const moving=rows.filter(x=>request.rows.includes(x.uid));
      rows=rows.filter(x=>!request.rows.includes(x.uid));
      rows.splice(rows.findIndex(x=>x.uid===request.before),0,...moving);
      return {status:{statusCode:200}};
    }},
    remove:async(_uri,batch)=>{events.push('remove'); rows=rows.filter(x=>!batch.some(y=>y.uid===x.uid));},
    add:async(_uri,uris)=>{events.push('add'); rows.push(...uris.map((uri,i)=>({uri,uid:'new'+i})));},
  }}};
  return {events, rows:()=>rows};
}
test('move failure never triggers remove or add', async()=>{
  const f=fixture([A,B],true);
  await assert.rejects(reorderInPlace('spotify:playlist:synthetic',[B,A]));
  assert.deepEqual(f.events,['move']);
  assert.deepEqual(f.rows(),[A,B]);
});
test('changed membership aborts before any write',async()=>{
  const f=fixture([A,B,C]);
  await assert.rejects(reorderInPlace('spotify:playlist:synthetic',[B,A]));
  assert.deepEqual(f.events,[]);
  assert.deepEqual(f.rows(),[A,B,C]);
});
test('valid in-place move preserves row identities',async()=>{
  const f=fixture([A,B]);
  await reorderInPlace('spotify:playlist:synthetic',[B,A]);
  assert.deepEqual(f.events,['move']);
  assert.deepEqual(f.rows(),[B,A]);
});
