/**
 * Opt-in, local-only Moonshine streaming specialists for the production app.
 *
 * Keep the existing Japanese engine and the existing auto-multilingual
 * Whisper/ACFT engine entirely separate. These six Streaming checkpoints
 * are the MIT-licensed Moonshine catalog models; not legacy Community Base.
 *
 * Korean uses Whisper with explicit language selection. Fixed locales fail
 * closed if their selected local recognizer is unavailable.
 */
import {MoonshineAsrClient} from '../asr-client.js';
export const MOONSHINE_SPECIALIST_LANGUAGES=Object.freeze(
  ['de','es','zh','ar','vi','tl']
);
const TINY_LANGUAGES=new Set(['zh','ar','vi','tl']);
export async function createSpecialistMoonshine(locale,{onProgress=()=>{}}={}){
  if(!MOONSHINE_SPECIALIST_LANGUAGES.includes(locale))
    throw Error('Unqualified specialist language: '+locale);
  const model=TINY_LANGUAGES.has(locale)?'tiny':'small';
  const transient=error=>/(?:HTTP\s*(?:429|5\d\d)|\bnetwork\b|\bfetch failed\b|\btemporarily unavailable\b)/i
    .test(String(error?.message||error));
  // Limited fresh-Worker retry for transient Moonshine CDN 5xx/429. We keep
  // any successfully downloaded assets in the browser Cache API. Do not
  // retry errors from model identity, license/integrity or page isolation.
  for(let attempt=1;attempt<=3;attempt++){
    let client;
    client=new MoonshineAsrClient({onEvent:event=>{
      if(event.type==='manifest'){
        onProgress({stage:'manifest',language:locale,manifest:event.manifest});
        client.resumeInit();
      } else if(['stage','progress','diagnostic','asset-event'].includes(event.type)){
        onProgress({...event,language:locale});
      }
    }});
    try {
      const ready=await client.init({model,language:locale,researchBenchmark:'app-specialist-asr'});
      if(ready?.engine!=='moonshine'||ready?.model!==model+'-streaming-'+locale)
        throw Error('Specialist worker returned an unexpected model identity');
      return {
        locale,model:ready.model,family:'moonshine',ready,
        transcribe:audio=>client.transcribe(audio),
        close:()=>client.close()
      };
    }catch(error){
      client.close();
      if(attempt>=3||!transient(error))throw error;
      onProgress({stage:'retry',language:locale,attempt,
        message:'モデル配信元への接続を再試行しています…'});
      await new Promise(resolve=>setTimeout(resolve,attempt*600));
    }
  }
  throw Error('Moonshine model initialization failed after retries');
}

/**
 * All ten fixed-language modes, excluding existing Japanese and multilingual.
 * These routes always use their explicitly selected recognizer and locale.
 */
export const FIXED_ASR_LANGUAGES=Object.freeze(['de','fr','es','zh','ko','th','hi','ar','vi','tl']);
export const FIXED_ASR_MODELS=Object.freeze({
  de:'moonshine-small-streaming-de',fr:'vosk-small-fr-0.22',
  es:'moonshine-small-streaming-es',zh:'moonshine-tiny-streaming-zh',
  ko:'whisper-small-ko-q8',th:'pengchengstarling-th',
  hi:'vosk-small-hi-0.22',ar:'moonshine-tiny-streaming-ar',
  vi:'moonshine-tiny-streaming-vi',tl:'moonshine-tiny-streaming-tl'
});
/**
 * Fail closed if the selected fixed-locale ASR is unavailable. Each adapter handles
 * Float32Array 16kHz mono and has transcribe/close.
 */
export async function createFixedLocaleAsr(locale,{onProgress=()=>{},voskArchive=null}={}){
  if(!FIXED_ASR_LANGUAGES.includes(locale))throw Error('Unsupported fixed ASR language: '+locale);
  if(MOONSHINE_SPECIALIST_LANGUAGES.includes(locale))
    return createSpecialistMoonshine(locale,{onProgress});
  if(locale==='fr'||locale==='hi'){
    const {createVoskFixedAsr}=await import('./vosk-asr.js');
    return createVoskFixedAsr(locale,{archive:voskArchive,onProgress});
  }
  if(locale==='ko'){
    if(typeof Worker!=='function')throw Error('Korean Whisper requires a browser Worker');
    const {MultilingualClient}=await import('./client.js');
    const client=new MultilingualClient({asrOnly:true,onStatus:onProgress});
    let closed=false;
    try{
      await client.prepare();
      if(client.runtimeInfo?.source!=='whisper-small-asr-only')
        throw Error('Unexpected Korean Whisper runtime');
      return {
        locale,model:FIXED_ASR_MODELS[locale],family:'whisper',
        ready:{architecture:'whisper-small-q8',license:'Apache-2.0'},
        async transcribe(audio){
          if(closed)throw Error('Korean Whisper is closed');
          const result=await client.transcribe(audio,locale);
          if(result.detectedLanguage!==locale)throw Error('Unexpected Korean Whisper language');
          return result.text;
        },
        close(){
          closed=true;
          client.cancel('Korean Whisper is closed');
        }
      };
    }catch(error){
      client.cancel();
      throw error;
    }
  }
  if(locale==='th'){
    const {createPengChengThaiAsr}=await import('./pengcheng-asr.js');
    return createPengChengThaiAsr({onProgress});
  }
  throw Error('Fixed-locale ASR adapter unavailable: '+locale);
}
