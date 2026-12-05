import {WHISPER_THREAD_KEY,WHISPER_LANGUAGE_MODE_KEY,
  THREAD_OPTIONS,LANGUAGE_DETECTION_OPTIONS,normalizeThreads,normalizeLanguageDetection}
  from './performance.js';

// Developer-only A/B controls; never switch to a smaller Whisper model or GPU.
export function installWhisperPerformanceControls({
  document=globalThis.document,storage=globalThis.localStorage,onChange=()=>{},
  onForgetLanguage=()=>{},onImportAcftFile=async()=>{},hasAcftModel=async()=>false
}={}){
  const host=document.getElementById('developerTools');
  if(!host)return {apply:()=>{}};
  const block=document.createElement('section');
  block.className='developer-test-panel';block.id='whisperPerformanceControls';
  block.lang='en';block.dir='ltr';block.dataset.noI18n='';
  const heading=document.createElement('strong');heading.textContent='Whisper Small performance comparison';
  const help=document.createElement('p');help.className='small muted';
  help.textContent='CPU only, using the same Whisper Small model. Changing the thread count stops the conversation and restarts the model.';
  block.append(heading,help);
  const makeSelect=(id,title,choices,key,normalize)=>{
    const label=document.createElement('label');
    label.textContent=title;
    const select=document.createElement('select');select.id=id;
    for(const [value,caption] of choices){
      const opt=document.createElement('option');opt.value=value;opt.textContent=caption;select.append(opt);
    }
    let saved=null;try{saved=storage.getItem(key);}catch{}
    select.value=normalize(saved);
    select.addEventListener('change',()=>{
      const value=normalize(select.value);
      try{storage.setItem(key,value);}catch{}
      onChange({threads:getThreads(),languageDetection:getDetection()});
    });
    label.append(select);block.append(label);return select;
  };
  const threads=makeSelect('whisperThreadCount','WASM thread count',
    [['auto','Automatic (up to 4)'],['1','1 (comparison)'],['2','2'],['4','4']],
    WHISPER_THREAD_KEY,normalizeThreads);
  const detection=makeSelect('whisperLanguageDetection','Spoken language detection',
    [['once','Detect once (recommended)'],['every','Detect every time (comparison)'],
      ['fixed','English only (comparison)']],
    WHISPER_LANGUAGE_MODE_KEY,normalizeLanguageDetection);
  const getThreads=()=>normalizeThreads(threads.value);
  const getDetection=()=>normalizeLanguageDetection(detection.value);
  const button=document.createElement('button');button.type='button';
  button.className='outline-button compact-button';
  button.textContent='Forget detected language and detect again';
  button.addEventListener('click',()=>onForgetLanguage());
  const label=document.createElement('p');label.className='small muted';
  label.textContent='The detected language is also cleared when the conversation ends. Compare using the same utterance and audio duration.';
  block.append(button,label);
  const modelInfo=document.createElement('p');modelInfo.className='small muted';
  modelInfo.textContent='Experimental ACFT Small (5/10-second windows): import the official small_acft_q8_0.bin (about 264 MB) to enable short-window multilingual ASR. Audio stays on your device.';
  const link=document.createElement('a');link.href='https://voiceinput.futo.org/VoiceInput/small_acft_q8_0.bin';
  link.target='_blank';link.rel='noopener noreferrer';link.textContent='Download the official FUTO model';
  const modelInput=document.createElement('input');modelInput.type='file';
  modelInput.accept='.bin,application/octet-stream';modelInput.id='acftSmallModelImport';
  modelInput.setAttribute('aria-label','ACFT Small model (GGML)');
  const modelStatus=document.createElement('p');modelStatus.className='small muted';
  modelStatus.id='acftSmallModelStatus';modelStatus.textContent='Checking model status…';
  const refreshModelStatus=async()=>{
    try{modelStatus.textContent=(await hasAcftModel())?'ACFT Small: stored on this device (5/10-second windows available)':'ACFT Small: not stored. Standard Whisper Small remains in use until imported.';}
    catch(e){console.warn('ACFT storage status:',e);modelStatus.textContent='Could not check model storage. Please retry.';}
  };
  modelInput.addEventListener('change',async()=>{
    const file=modelInput.files?.[0];if(!file)return;
    modelInput.disabled=true;modelStatus.textContent='Verifying the ACFT model SHA-256 and saving it on this device…';
    try{await onImportAcftFile(file);await refreshModelStatus();}
    catch(e){console.warn('ACFT import:',e);modelStatus.textContent='Could not save the model. Check the file and available storage.';}
    finally{modelInput.value='';modelInput.disabled=false;}
  });
  block.append(modelInfo,link,modelInput,modelStatus);
  host.prepend(block);
  refreshModelStatus();
  return {apply(language){block.hidden=language!=='en';if(!block.hidden)refreshModelStatus();},threads,detection,refreshModelStatus};
}
