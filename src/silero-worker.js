import {prepareAssets} from './multilingual/assets.js';
const MODEL_SHA='1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3';
let session,state,context,ort;
async function prepareRuntime(){
  // Fixed-language modes do not initialize Ruri, which used to be the only
  // owner persisting this shared runtime. Verify/cache its existing bytes
  // before importing so a new offline mic Worker can start without Ruri.
  const url=new URL('./semantic-assets-manifest.json',import.meta.url);
  const response=await fetch(url);if(!response.ok)throw Error('Silero runtime manifest unavailable');
  const manifest=await response.json();
  const assets=manifest.runtimeFiles.map(file=>({...manifest.assets[file],file,model:'silero-runtime',
    url:new URL(manifest.assets[file].url,url).href}));
  await prepareAssets({assets});
  ({ort}=await import(new URL(manifest.assets['runtime.mjs'].url,url).href));
}
function reset() { state=new Float32Array(256);context=new Float32Array(64); }
async function modelBytes() {
  const url=new URL('../assets/vad/silero_vad.onnx',import.meta.url).href;
  let cache;try { cache=await caches.open('mitsukotoba-silero-'+MODEL_SHA); } catch {}
  const verify=async response=>{
    if(!response?.ok)return null;
    const data=await response.clone().arrayBuffer();
    const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    return actual===MODEL_SHA?data:null;
  };
  let cached=null,data=null;
  try{cached=await cache?.match(url);data=await verify(cached);}catch{}
  if(data)return data;
  if(cached){try{await cache?.delete(url);}catch{}}
  // Retry the pinned network asset once after a corrupt or unavailable cache.
  const response=await fetch(url);
  if(!response.ok)throw Error('Sileroモデルを取得できませんでした。');
  data=await verify(response);
  if(!data)throw Error('Sileroモデルの検証に失敗しました。');
  try{await cache?.put(url,response);}catch{}
  return data;
}
let serial=Promise.resolve(),latestEpoch=0;
self.onmessage=({data})=>{
  // Note resets when received, not after the old inference queue drains.
  if(data.type==='reset')latestEpoch=Number.isSafeInteger(data.epoch)?Math.max(latestEpoch,data.epoch):latestEpoch+1;
  const stale=()=>data.type==='frame'&&data.epoch!==latestEpoch;
  serial=serial.then(async()=>{
    if(stale())return;
    if(data.type==='init') {
      await prepareRuntime();
      ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
      ort.env.wasm.wasmPaths=new URL('../semantic-assets/runtime-ort1.30.0-tokenizers0.2.0/',import.meta.url).href;
      session=await ort.InferenceSession.create(await modelBytes(),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
      reset();self.postMessage({type:'ready'});
    } else if(data.type==='reset')reset();
    else if(data.type==='frame') {
      const input=new Float32Array(576);input.set(context);input.set(data.samples,64);
      const feeds={input:new ort.Tensor('float32',input,[1,576]),state:new ort.Tensor('float32',state,[2,1,128]),sr:new ort.Tensor('int64',BigInt64Array.of(16000n),[])};
      let output;
      try {
        output=await session.run(feeds);state=new Float32Array(output.stateN.data);context=data.samples.slice(448);
        if(!stale())self.postMessage({type:'probability',probability:output.output.data[0],epoch:data.epoch,endSample:data.endSample});
      } finally {
        for(const t of Object.values(feeds))t.dispose();if(output)for(const t of Object.values(output))t.dispose();
      }
    }
  }).catch(error=>{if(!stale())self.postMessage({type:'error',message:error.message||String(error),...(data.type==='frame'?{epoch:data.epoch}:{})});});
  return serial;
};
