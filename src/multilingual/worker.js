import {loadFrequencyClassifier,applyOptionalE5FrequencyClassifier} from '../frequency/classifier.js';
import {classifyTemperatureWithEncoder} from '../frequency/temperature-direction.js';
let frequencyModel;
import {prepareAssets,digest} from './assets.js';
import {classifyE5,decodeE5Heads,speechLanguage,selectE5Axes} from './core.js';
import {resolveWhisperThreads} from './performance.js';
import {LOCAL_SEMANTIC_ASSETS} from './local-semantic-assets.js';
let recognizer,extractor,heads,runtime,preparing,effectiveThreads=1;
let initializedBackend='legacy';
let queue=Promise.resolve();
const progress=data=>self.postMessage({type:'progress',...data});
async function initialize({threadPreference='auto',asrBackend='legacy'}={}) {
  initializedBackend=asrBackend;
  const response=await fetch(new URL('./assets.json',import.meta.url));
  if(!response.ok)throw Error('Multilingual model manifest is missing');
  const manifest=await response.json();
  const whisperOnly=asrBackend==='whisper-asr-only';
  const modelAssets=whisperOnly
    ?manifest.assets.filter(item=>item.model==='whisper')
    :['acft','semantic-only'].includes(asrBackend)?manifest.assets.filter(item=>item.model==='e5'):manifest.assets;
  const localAssets=whisperOnly
    ?LOCAL_SEMANTIC_ASSETS.filter(item=>item.file.startsWith('runtime/'))
    :LOCAL_SEMANTIC_ASSETS;
  // Model persistence alone is insufficient for offline conversations: the
  // runtime module/WASM and both unchanged classification heads must survive
  // a new Worker/browser process too. Keep the original Whisper model gate.
  const cache=await prepareAssets({...manifest,assets:[...modelAssets,...localAssets]},{progress});
  runtime=await import(new URL('../../multilingual-assets/runtime/transformers.mjs',import.meta.url));
  const {env,pipeline}=runtime;
  env.allowLocalModels=true;env.allowRemoteModels=false;env.useBrowserCache=false;env.useFSCache=false;
  env.localModelPath=new URL('../../multilingual-assets/unavailable/',import.meta.url).href;
  env.useCustomCache=true;
  const allowed=new Set(modelAssets.map(m=>m.url));
  env.customCache={match:async key=>allowed.has(String(key))?(await cache.match(String(key)))||undefined:undefined,
    put:async()=>{throw Error('Unexpected model asset request');}};
  env.backends.onnx.wasm.wasmPaths=new URL('../../multilingual-assets/runtime/',import.meta.url).href;
  effectiveThreads=resolveWhisperThreads(threadPreference,{
    hardwareConcurrency:self.navigator?.hardwareConcurrency??1,
    crossOriginIsolated:self.crossOriginIsolated===true,
    sharedArrayBuffer:typeof SharedArrayBuffer==='function'
  });
  env.backends.onnx.wasm.numThreads=effectiveThreads;
  // Already running inside an application-owned Worker; ONNX proxy adds another.
  env.backends.onnx.wasm.proxy=false;
  progress({stage:'runtime-policy',threads:effectiveThreads,
    threadPreference,isolated:self.crossOriginIsolated===true});
  const opt=key=>({revision:manifest.models[key].revision,device:'wasm',dtype:'q8',local_files_only:true});
  progress({stage:'loading'});
  if(!['acft','semantic-only'].includes(asrBackend))recognizer=await pipeline('automatic-speech-recognition',manifest.models.whisper.id,opt('whisper'));
  if(whisperOnly)return;
  extractor=await pipeline('feature-extraction',manifest.models.e5.id,opt('e5'));
  const base=new URL('../../multilingual-assets/heads/',import.meta.url);
  const config=await (await cache.match(new URL('config.json',base).href)).json(),buffers={};
  for(const [name,meta]of Object.entries(config.heads)){
    const r=await cache.match(new URL(meta.file,base).href);if(!r?.ok)throw Error('E5 head missing');
    const bytes=await r.arrayBuffer();if(await digest(bytes)!==meta.sha256)throw Error('E5 head integrity check failed');buffers[name]=bytes;
  }
  heads=decodeE5Heads(buffers,config);
  frequencyModel=await loadFrequencyClassifier('e5');
}
function disposeTensors(value,seen=new Set()) {
  if(!value||typeof value!=='object'||seen.has(value))return;seen.add(value);
  if(typeof value.dispose==='function'){value.dispose();return;}
  for(const item of Object.values(value))disposeTensors(item,seen);
}
async function detectLanguage(audio) {
  // Transformers.js 3.8.1 defaults an unspecified language to English.
  // Execute Whisper's start token and restrict the next logit to language IDs.
  const features=await recognizer.processor(audio),model=recognizer.model;
  let out,ids;
  try{
    ids=new runtime.Tensor('int64',BigInt64Array.of(BigInt(model.generation_config.decoder_start_token_id)),[1,1]);
    out=await model({...features,decoder_input_ids:ids});
    const data=out.logits.data,vocab=out.logits.dims.at(-1),offset=data.length-vocab;
    const languages=model.generation_config.lang_to_id;let language=null,best=-Infinity;
    for(const [token,id]of Object.entries(languages)){const score=data[offset+id];if(score>best){best=score;language=token.slice(2,-2);}}
    if(!language||!Number.isFinite(best))throw Error('Language detection failed');
    return language;
  }finally{disposeTensors(out);disposeTensors(features);ids?.dispose();}
}
async function handle(data) {
  preparing ||= initialize({threadPreference:data.threads,asrBackend:data.asrBackend}).catch(error=>{preparing=null;throw error;});await preparing;
  if(data.type==='init')return {provider:'wasm',source:initializedBackend==='whisper-asr-only'?'whisper-small-asr-only':initializedBackend==='semantic-only'?'e5-only':recognizer?'whisper-small-e5':'acft-small-e5',ready:true,
    threads:effectiveThreads,isolated:self.crossOriginIsolated===true};
  if(data.type==='transcribe'){
    if(!recognizer)throw Error('Legacy Whisper transcription is disabled under the ACFT backend');
    const audio=new Float32Array(data.audio);
    if(!audio.length||audio.some(x=>!Number.isFinite(x)))throw Error('Invalid audio');
    const audioSeconds=audio.length/16000;
    const asrStarted=performance.now();
    const specified=data.language==='en-fixed'?'en':speechLanguage(data.language);
    if(!specified)progress({stage:'detecting-language'});
    const language=specified||await detectLanguage(audio);
    const languageMs=performance.now()-asrStarted;
    progress({stage:'transcribing',detectedLanguage:language,audioSeconds,languageMs});
    // Measure decoding independently from the optional language-detection pass.
    // Timings include preprocessing/encoding/generation for the pipeline call,
    // and do not claim to separate its internal ONNX graph operations.
    const decodeStarted=performance.now();
    // Short caregiver utterances should not spend minutes generating a long
    // hallucinated transcript on mobile CPU; allow up to 80 tokens.
    const result=await recognizer(audio,{language,task:'transcribe',max_new_tokens:80,return_timestamps:false});
    const transcribeMs=performance.now()-decodeStarted;
    const timings={
      audioSeconds:Number(audioSeconds.toFixed(2)),
      languageMs:Math.round(languageMs),
      transcribeMs:Math.round(transcribeMs),
      totalMs:Math.round(performance.now()-asrStarted),
      realTimeFactor:Number(((performance.now()-asrStarted)/1000/audioSeconds).toFixed(2)),
      spokenLanguage:language,
      languagePass:!specified,
      threads:effectiveThreads,
      model:`whisper-small-q8-wasm-${effectiveThreads}-thread`
    };
    progress({stage:'asr-timing',timings});
    return {text:result.text.trim(),detectedLanguage:language,timings};
  }
  if(data.type==='predict' && extractor){
    const start=performance.now();
    const features=await extractor('query: '+String(data.text),{pooling:'mean',normalize:true,truncation:true,max_length:512});
    try{
      const embedding=Array.from(features.data),language=data.language||'en';
      const result=applyOptionalE5FrequencyClassifier(embedding,classifyE5(embedding,heads),frequencyModel,language);
      if(selectE5Axes(result.topic,result.interaction).topic==='temperature'){
        // Exact same pinned E5 encoder, with the same query prefix and pooling.
        // Prototypes are computed once per language and then held in memory.
        const encodePrototype=async text=>{
          const vector=await extractor('query: '+text,{pooling:'mean',normalize:true,truncation:true,max_length:512});
          try{return Array.from(vector.data);}finally{vector.dispose();}
        };
        result.temperatureDirection=await classifyTemperatureWithEncoder(embedding,result,'e5',language,encodePrototype);
      }
      return {...result,elapsedMs:performance.now()-start,
        ...(data.diagnostics?{embedding,tokenIds:Array.from(extractor.tokenizer('query: '+String(data.text),{truncation:true,max_length:512}).input_ids.data,Number)}:{})};
    }finally{features.dispose();}
  }
  throw Error('Unsupported multilingual request');
}
self.onmessage=({data})=>{queue=queue.catch(()=>{}).then(async()=>{
  try{self.postMessage({type:'result',requestId:data.requestId,result:await handle(data)});}
  catch(error){self.postMessage({type:'error',requestId:data.requestId,message:error?.message||String(error)});}
});};
