import {readImportedAcftModel} from './acft-model-store.js';
import {planAdaptiveWindows,mergeSegmentTexts} from './acft-window-policy.js';
import {speechLanguage} from './core.js';

// Experimental: load the proven ACFT whisper.cpp WASM binary in a browser page
// (the native backend itself launches pthread workers). The extra nested
// classic-Worker shell did not pass browser initialization CI and is not used.
const MODEL='small_acft_q8_0.bin';
export const ACFT_RUNTIME_INTEGRITY='sha256-fGhQ6IiX1FdZKR/GjnUNdoG9Bd5n1N/2eKSt2f1dXLI=';
const BOOT_TIMEOUT_MS=30000,MODEL_READ_TIMEOUT_MS=60000,CHUNK_TIMEOUT_MS=60000;
let singleton=null,nativeModelLoaded=false,nativeModelPreparing=null,nativeFatal=null;
let nativeTail=Promise.resolve();
function fatalNative(error){
  nativeFatal ||= Error('ACFT native runtime unavailable; reload the page: '+String(error?.message||error));
  return nativeFatal;
}
function assertHealthy(){if(nativeFatal)throw nativeFatal;}
function deadline(task,ms,message){
  let timer;
  return Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})])
    .finally(()=>clearTimeout(timer));
}
async function loadNativeWasm(){
  assertHealthy();
  if(singleton)return singleton;
  if(typeof document==='undefined')throw Error('ACFT WASM requires a browser document');
  if(globalThis.crossOriginIsolated!==true||typeof SharedArrayBuffer!=='function')
    throw Error('ACFT WASM pthreads require crossOriginIsolated');
  // Do not append a second classic Emscripten script after uncertain startup:
  // its globals and live pthreads cannot be safely torn down.
  singleton=new Promise((resolve,reject)=>{
    let settled=false,timer;
    const script=document.createElement('script');
    const fail=error=>{
      const failure=fatalNative(error);
      if(settled)return;
      settled=true;clearTimeout(timer);script.remove();reject(failure);
    };
    const module={
      print:()=>{},printErr:()=>{},
      onAbort:reason=>fail(Error('ACFT WASM aborted: '+reason)),
      onRuntimeInitialized:()=>{
        if(settled)return;
        const missing=['acft_init','acft_run','acft_status','acft_result','acft_detected_language','acft_timings']
          .filter(name=>typeof module[name]!=='function');
        if(missing.length){fail(Error('Missing native API: '+missing.join(',')));return;}
        settled=true;clearTimeout(timer);resolve(module);
      }
    };
    globalThis.Module=module;
    script.src=new URL('../../multilingual-assets/runtime/acft-whispercpp.js',import.meta.url).href;
    script.integrity=ACFT_RUNTIME_INTEGRITY;
    script.async=true;
    script.onerror=()=>fail(Error('Failed to load verified ACFT whisper.cpp WASM bundle'));
    timer=setTimeout(()=>fail(Error('ACFT WASM startup timed out')),BOOT_TIMEOUT_MS);
    try{document.head.append(script);}catch(error){fail(error);}
  });
  return singleton;
}

function queueNative(operation){
  const task=nativeTail.catch(()=>{}).then(()=>{assertHealthy();return operation();});
  nativeTail=task;
  return task;
}

export class AdaptiveAcftClient {
  constructor({onStatus=()=>{}}={}){
    this.onStatus=onStatus;this.preparing=null;this.ready=false;
    this.module=null;this.generation=0;this.cancelWaiters=new Set();
  }
  assertCurrent(generation){
    if(generation!==this.generation)throw Error('ACFT task cancelled');
    assertHealthy();
  }
  waitCurrent(task,generation){
    let rejectCancellation;
    const cancelled=new Promise((_,reject)=>{rejectCancellation=reject;this.cancelWaiters.add(reject);});
    if(generation!==this.generation)rejectCancellation(Error('ACFT task cancelled'));
    return Promise.race([task,cancelled]).finally(()=>this.cancelWaiters.delete(rejectCancellation));
  }
  prepare(){
    if(nativeFatal)return Promise.reject(nativeFatal);
    if(this.ready)return Promise.resolve();
    if(this.preparing)return this.preparing;
    const generation=this.generation;
    const task=(async()=>{
      this.onStatus({stage:'loading-acft'});
      const wasm=await loadNativeWasm();
      this.assertCurrent(generation);
      if(!nativeModelLoaded){
        nativeModelPreparing ||= queueNative(async()=>{
          // readImportedAcftModel uses the chunk store's full SHA-256 check.
          const bytes=await deadline(readImportedAcftModel(),MODEL_READ_TIMEOUT_MS,'ACFT model read timed out');
          assertHealthy();
          try{wasm.FS_unlink('/'+MODEL);}catch{}
          try{
            wasm.FS_createDataFile('/',MODEL,new Uint8Array(bytes),true,true);
            if(!wasm.acft_init(MODEL))throw Error('ACFT Small model initialization failed');
          }catch(error){throw fatalNative(error);}
          nativeModelLoaded=true;
        }).catch(error=>{nativeModelPreparing=null;throw error;});
        await nativeModelPreparing;
      }
      this.assertCurrent(generation);
      this.module=wasm;this.ready=true;
      this.onStatus({stage:'acft-ready'});
    })();
    const pending=this.waitCurrent(task,generation).finally(()=>{if(this.preparing===pending)this.preparing=null;});
    this.preparing=pending;
    return pending;
  }
  async runChunk(samples,language,threads,windowSeconds){
    const generation=this.generation,wasm=this.module;
    if(!wasm||!this.ready)throw Error('ACFT WASM is not initialized');
    if(samples.length>windowSeconds*16000)throw Error('Audio exceeds the selected ACFT window');
    this.assertCurrent(generation);
    if(!samples.length||samples.some(value=>!Number.isFinite(value)))throw Error('Expected finite mono 16kHz PCM');
    const operation=queueNative(async()=>{
      this.assertCurrent(generation);
      const start=performance.now(),expires=Date.now()+CHUNK_TIMEOUT_MS;
      let code;
      try{code=wasm.acft_run(samples,language,threads,windowSeconds*50);}catch(error){throw fatalNative(error);}
      if(code===-2)throw fatalNative(Error('Native ACFT inference unexpectedly busy'));
      if(code!==0)throw Error('ACFT inference rejected: '+code);
      // Cancellation rejects the caller immediately, but the shared native
      // lane is held until the pthread finishes. Timeout/abort poisons it.
      while(true){
        assertHealthy();
        let state;
        try{state=wasm.acft_status();}catch(error){throw fatalNative(error);}
        if(state===1)break;
        if(state!==0)throw Error('Native ACFT inference failed: '+state);
        if(Date.now()>=expires)throw fatalNative(Error('ACFT inference timed out'));
        await new Promise(resolve=>setTimeout(resolve,80));
      }
      this.assertCurrent(generation);
    let nativeTimings={};
    try{nativeTimings=JSON.parse(wasm.acft_timings()||'{}')}catch{}
    return {
      text:wasm.acft_result().trim(),
      detectedLanguage:wasm.acft_detected_language()||'',
      timings:{
        asrMs:Math.round(performance.now()-start),
        audioSeconds:Number((samples.length/16000).toFixed(2)),
        windowSeconds,
        encoderPasses:nativeTimings.encodeRuns??null,
        encoderTotalMs:nativeTimings.encodeTotalMs??null,
        nativeTimings
      }
    };
    });
    return this.waitCurrent(operation,generation);
  }
  async transcribe(audio,requestedLanguage,{threads=4}={}){
    const generation=this.generation;
    const pcm=audio instanceof Float32Array?audio:new Float32Array(audio);
    const windows=planAdaptiveWindows(pcm),started=performance.now();
    await this.prepare();
    this.assertCurrent(generation);
    let spoken=requestedLanguage==='en-fixed'?'en':speechLanguage(requestedLanguage);
    const languagePass=!spoken,texts=[],chunks=[];
    let encoderPasses=0,encoderTotalMs=0;
    for(let i=0;i<windows.length;i++){
      this.assertCurrent(generation);
      const part=windows[i],requested=spoken||'auto';
      this.onStatus({stage:requested==='auto'?'detecting-language':'transcribing',
        segment:i+1,segmentCount:windows.length,windowSeconds:part.windowSeconds});
      const result=await this.runChunk(pcm.subarray(part.start,part.end),
        requested,threads,part.windowSeconds);
      this.assertCurrent(generation);
      texts.push(result.text);
      chunks.push({...part,asrMs:result.timings.asrMs,
        encoderPasses:result.timings.encoderPasses,
        nativeTimings:result.timings.nativeTimings,
        detectedLanguage:result.detectedLanguage});
      if(Number.isFinite(result.timings.encoderPasses))encoderPasses+=result.timings.encoderPasses;
      if(Number.isFinite(result.timings.encoderTotalMs))encoderTotalMs+=result.timings.encoderTotalMs;
      if(!spoken&&/^[a-z]{2,3}(?:-[a-z]+)?$/i.test(result.detectedLanguage||'')){
        spoken=result.detectedLanguage;
      }
    }
    const totalMs=Math.round(performance.now()-started);
    const timings={
      audioSeconds:Number((pcm.length/16000).toFixed(2)),totalMs,
      realTimeFactor:Number((totalMs/(pcm.length/16)).toFixed(2)),
      languageMs:null,transcribeMs:totalMs,spokenLanguage:spoken||'und',
      languagePass,threads,model:'futo-acft-whisper-small-q8-whispercpp-wasm',
      windowsUsed:windows.map(x=>x.windowSeconds),segments:chunks.length,
      encoderPasses,encoderTotalMs:Number(encoderTotalMs.toFixed(2)),
      chunks
    };
    this.onStatus({stage:'asr-timing',timings});
    return {text:mergeSegmentTexts(texts),detectedLanguage:spoken||null,timings};
  }
  cancel(){
    // Native inference is not interruptible within the page at this stage.
    // Ignore its result, but never free native state while a pthread is running.
    this.generation++;
    this.ready=false;this.preparing=null;
    for(const reject of this.cancelWaiters)reject(Error('ACFT task cancelled'));
    this.cancelWaiters.clear();
  }
}
