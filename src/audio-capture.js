import { SileroCaptureDetector } from './silero-capture.js?v=short-20261213';

const MIC_REQUEST={audio:{channelCount:1,echoCancellation:false,
  noiseSuppression:false,autoGainControl:false},video:false};
const BGM_WASM_ENGINES={
  aec3:{
    label:'AEC3',
    wasm:new URL('../assets/experimental-aec3/webrtc-audio-processing.wasm',import.meta.url),
    worklet:new URL('../worklets/aec3-pcm-capture-worklet.js?v=resume-v145',import.meta.url),
  },
  speex:{
    label:'SpeexDSP',
    wasm:new URL('./vendor/speex-dsp/speex.wasm',import.meta.url),
    worklet:new URL('../worklets/speex-pcm-capture-worklet.js?v=resume-v145',import.meta.url),
  },
};
const stopStream=stream=>stream?.getTracks?.().forEach(track=>track.stop());
// Stop every processor, including failed or not-yet-ready WASM instances.
// Let the processor receive stop before it closes its end of the port.
const releasedWorklets=new WeakSet();
function releaseWorklet(node){
  if(!node||releasedWorklets.has(node))return;
  releasedWorklets.add(node);
  node.onprocessorerror=null;
  if(node.port){
    node.port.onmessage=null;
    try{node.port.postMessage({type:'stop'});}catch{}
  }
  try{node.disconnect();}catch{}
}
const safeMicError=error=>['NotAllowedError','NotReadableError','NotFoundError',
  'AbortError','NotSupportedError','SecurityError','TimeoutError'].includes(error?.name)
  ? error.name : 'Error';
export const DEFAULT_SOFT_INPUT_GAIN = 2.5;

export function applySoftInputGain(frame, gain = DEFAULT_SOFT_INPUT_GAIN) {
  if (!frame?.length || !Number.isFinite(gain) || gain <= 1) return frame;
  const k = gain - 1;
  const out = new Float32Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const x = frame[i];
    const ax = x < 0 ? -x : x;
    out[i] = (gain * x) / (1 + k * ax);
  }
  return out;
}

export class EmmaMicrophone {
  constructor({ onState, onUtterance, shouldIgnore, onDiagnostic, endpointMode = 'silero', onWarning, onError,
    echoCancellation = false, bgmContext = null, aec3 = false, onAec3Failure = null,
    speex = false, suppressPlaybackEcho = false, onSpeexFailure = null, onSpeechActivity = null,
    clockNowMs = null, isPlaybackActive = null, inputGain = DEFAULT_SOFT_INPUT_GAIN, getPlaybackContext = null,
    allowShortSpeech = false }) {
    this.endpointMode = endpointMode;
    this.allowShortSpeech = allowShortSpeech;
    this.bgmContext = bgmContext;
    this.getPlaybackContext = getPlaybackContext;
    this.sharedContext = Boolean(bgmContext);
    this.playbackGate = null;
    this.lastResume = null;
    this.bgmReference = null;
    this.bgmWasmMode = speex ? 'speex' : aec3 ? 'aec3' : null;
    this.aec3Ready = false;
    this.speexReady = false;
    this.speexResEnabled = false;
    this.captureSampleRate = 0;
    this.inputGain = Number.isFinite(inputGain) && inputGain >= 1 ? inputGain : 1;
    this.suppressPlaybackEcho = suppressPlaybackEcho;
    this.onAec3Failure = onAec3Failure;
    this.onSpeexFailure = onSpeexFailure;
    this.onSpeechActivity = onSpeechActivity;
    this.clockNowMs = clockNowMs;
    this.isPlaybackActive = isPlaybackActive;
    this.sileroSpeechActive = false;
    this.micRequest={...MIC_REQUEST,audio:{...MIC_REQUEST.audio,echoCancellation}};
    this.onWarning = onWarning;
    this.onError = onError;
    this.onState = onState;
    this.onUtterance = onUtterance;
    this.shouldIgnore = shouldIgnore;
    this.onDiagnostic = onDiagnostic;
    this.generation = 0;
    this.stream = null;
    this.context = null;
    this.node = null;
    this.source = null;
    this.recoveryPending = false;
    this.vad = new AdaptiveEndpointDetector();
    // Aggregate levels only: diagnostics never retain or export microphone PCM.
    this.captureStats = {frames:0,samples:0,nonzeroFrames:0,lastRms:0,peakRms:0};
  }

  async start() {
    const generation = ++this.generation;
    const requested = navigator.mediaDevices.getUserMedia(this.micRequest);
    requested.then(stream=>{ if(generation !== this.generation) stream.getTracks().forEach(track=>track.stop()); },()=>{});
    let stream;
    try { stream = await withTimeout(requested, 15000,
      'マイクの開始が完了しませんでした。サイト設定でマイクを許可し、Androidで他アプリのバブルやオーバーレイが表示されている場合は閉じてから、もう一度お試しください。'); }
    catch(error) { if(generation === this.generation) this.generation++; throw error; }
    if(generation !== this.generation) return;
    this.stream = stream;
    const shared = this.bgmContext ?? this.getPlaybackContext?.();
    this.sharedContext = Boolean(shared);
    const context = this.context = shared ?? new AudioContext({ latencyHint: 'interactive' });
    this.captureSampleRate = context.sampleRate;
    this.speexResEnabled = false;
    if (['suspended','interrupted'].includes(this.context.state)) {
      await withTimeout(
        this.context.resume(),
        5000,
        'マイク音声処理を開始できませんでした。「会話を始める」をもう一度押してください。'
      );
    }
    if(generation !== this.generation) return;
    let bgmNode;
    if (this.bgmContext) {
      try {
        const mode=this.bgmWasmMode;
        if(mode) {
          const engine=BGM_WASM_ENGINES[mode];
          if(mode==='aec3' && context.sampleRate!==48000 && context.sampleRate!==16000)
            throw Error('AEC3 supports 48 kHz or 16 kHz audio only');
          const response=await withTimeout(fetch(engine.wasm),12000,engine.label+' WASM fetch timed out');
          if(!response.ok)throw Error(engine.label+' WASM unavailable (HTTP '+response.status+')');
          const wasmModule=await withTimeout(WebAssembly.compile(await response.arrayBuffer()),12000,engine.label+' compilation timed out');
          await withTimeout(context.audioWorklet.addModule(engine.worklet),12000,engine.label+' processor unavailable');
          if(generation!==this.generation)return;
          bgmNode=new AudioWorkletNode(context,'emma-'+mode+'-pcm-capture',{
            numberOfInputs:2,channelCount:1,channelCountMode:'explicit',channelInterpretation:'speakers',
            processorOptions:{module:wasmModule,resEnabled:false}
          });
          const aecNode=bgmNode;
          // Own the provisional node before awaiting ready.
          this.bgmReference=aecNode;
          let cancelInit;
          let readyInfo=null;
          try {
            readyInfo=await withTimeout(new Promise((resolve,reject)=>{
              cancelInit=()=>reject(Error('Audio worklet initialization cancelled'));
              this.cancelBgmInit=cancelInit;
              aecNode.port.onmessage=event=>{
                if(event.data?.type==='ready')resolve(event.data);
                else if(event.data?.type===mode+'-error')reject(Error(event.data.message||engine.label+' failed'));
              };
              aecNode.onprocessorerror=()=>reject(Error(engine.label+' processor failed'));
            }),10000,engine.label+' initialization timed out');
          } finally {
            if(this.cancelBgmInit===cancelInit)this.cancelBgmInit=null;
          }
          if(generation!==this.generation){releaseWorklet(aecNode);return;}
          this.aec3Ready=mode==='aec3';
          this.speexReady=mode==='speex';
          if(mode==='speex'){
            if(Number.isFinite(readyInfo?.outputSampleRate) && readyInfo.outputSampleRate>=8000)
              this.captureSampleRate=readyInfo.outputSampleRate;
            this.speexResEnabled=Boolean(readyInfo?.resEnabled);
          }
        } else {
          await withTimeout(context.audioWorklet.addModule(
            new URL('../worklets/bgm-pcm-capture-worklet.js?v=resume-v145',import.meta.url)),
            5000,'BGM echo filter did not load');
          if(generation!==this.generation)return;
          bgmNode=new AudioWorkletNode(context,'emma-bgm-pcm-capture',{
            numberOfInputs:2,channelCount:1,channelCountMode:'explicit',channelInterpretation:'speakers'
          });
        }
        this.bgmReference=bgmNode;
      } catch(error) {
        releaseWorklet(bgmNode);
        if(generation!==this.generation)return;
        bgmNode=null;
        this.bgmReference=null;
        this.captureSampleRate=context.sampleRate;
        this.speexResEnabled=false;
        this.onDiagnostic?.('bgm-echo-filter-unavailable',{name:safeMicError(error)});
        this.handleBgmEchoFailure(error);
        // Fail closed: continue raw microphone capture, but never play BGM.
      }
    }
    try {
      if (!bgmNode) await withTimeout(
        context.audioWorklet.addModule(new URL('../worklets/pcm-capture-worklet.js?v=resume-v145', import.meta.url)),
        15000,
        'マイク音声処理の読み込みが完了しませんでした。ページを再読み込みして、もう一度お試しください。'
      );
    } catch(error) {
      // A user Stop during post-TTS microphone restoration closes this
      // context and aborts addModule. That superseded start is cancellation.
      if(generation!==this.generation || context!==this.context)return;
      throw error;
    }
    if(generation !== this.generation) return;
    const captureRate = this.captureSampleRate || context.sampleRate;
    if(this.endpointMode === 'silero') {
      try {
        this.vadAbort=new AbortController();
        const detector=await SileroCaptureDetector.create({
          signal:this.vadAbort.signal,
          sampleRate:captureRate,
          allowShortSpeech:this.allowShortSpeech,
          clockNowMs:this.clockNowMs || (()=>performance.now()),
          isPlaybackActive:this.isPlaybackActive || (()=>false),
          onDiagnostic:details=>{if(generation===this.generation)this.onDiagnostic?.('vad-worker',details);},
          onResult:result=>{if(generation===this.generation && !this.shouldIgnore?.())this.handleResult(result);},
          onError:error=>{if(generation===this.generation)this.onError?.(error);}
        });
        if(generation!==this.generation){detector.close();return;}
        this.vad=detector;
      } catch(error) {
        if(generation!==this.generation)return;
        console.warn('Silero preparation failed; using volume-based detection.',error);
        this.vad=new AdaptiveEndpointDetector();
        this.onWarning?.('声の判定を準備できなかったため、今回は従来方式で会話します。設定で判定方式を変更できます。');
      }
    } else this.vad=new AdaptiveEndpointDetector();
    const source = this.source = this.context.createMediaStreamSource(this.stream);
    this.node = bgmNode ?? new AudioWorkletNode(this.context, 'emma-pcm-capture');
    const silent = this.silent = this.context.createGain();
    silent.gain.value = 0;
    source.connect(this.node).connect(silent).connect(this.context.destination);
    this.node.port.onmessage = event => {
      if(generation!==this.generation || this.context!==context)return;
      if(this.bgmWasmMode && event.data?.type===this.bgmWasmMode+'-error'){
        this.handleBgmEchoFailure(Error(event.data.message||'Echo cancellation failed'));
      } else if(event.data?.type==='worklet-stats'){
        this.onDiagnostic?.('worklet-stats',event.data);
      } else if(event.data?.pcm instanceof Float32Array) {
        this.handleFrame(event.data.pcm, event.data.firstFrame);
      } else if(event.data instanceof Float32Array) this.handleFrame(event.data);
    };
    if(bgmNode && this.bgmWasmMode) {
      this.node.onprocessorerror=()=>{
        if(generation!==this.generation || this.context!==context)return;
        this.handleBgmEchoFailure(Error('Echo cancellation processor failed'));
        this.onError?.(Error('音声の処理が中断しました。会話を再開してください。'));
      };
    }
    this.onState?.('listening');
  }

  handleBgmEchoFailure(error) {
    this.aec3Ready=false;
    this.speexReady=false;
    this.setSileroSpeechActive(false);
    if(this.bgmWasmMode==='aec3')this.onAec3Failure?.(error);
    if(this.bgmWasmMode==='speex')this.onSpeexFailure?.(error);
  }

  setSileroSpeechActive(active) {
    if (this.sileroSpeechActive === active) return;
    this.sileroSpeechActive = active;
    this.onSpeechActivity?.(active);
  }

  // firstFrame and endFrame both use the shared AudioContext sample clock,
  // independent of MessagePort delivery order relative to source.onended.
  schedulePlaybackGate(source, seconds) {
    const ctx=this.context;
    this.lastResume=null;
    if(!ctx || source.context!==ctx || !Number.isFinite(seconds) || seconds<=0)return;
    const rate=ctx.sampleRate;
    // Schedule two render quanta ahead, so source.start can reach the audio thread.
    const startFrame=Math.round(ctx.currentTime*rate)+256;
    this.resetDetector();
    this.playbackGate={source,endFrame:startFrame+Math.round(seconds*rate),frames:[],samples:0,manual:false};
    return startFrame/rate;
  }

  shortenPlaybackGate(source) {
    const gate=this.playbackGate;
    if(!gate || gate.source!==source || !this.context)return;
    gate.endFrame=Math.min(gate.endFrame,Math.round(this.context.currentTime*this.context.sampleRate));
    gate.manual=true;
  }

  hasSpeechCandidate() {
    return Boolean(this.vad.policy?.onset || this.vad.policy?.inSpeech ||
      this.vad.inSpeech || this.vad.aboveSince);
  }

  handleFrame(frame, firstFrame) {
    if(!this.context)return;
    let power=0;
    for(const sample of frame)power+=sample*sample;
    const rms=frame.length?Math.sqrt(power/frame.length):0;
    this.captureStats.frames++;this.captureStats.samples+=frame.length;
    this.captureStats.lastRms=rms;this.captureStats.peakRms=Math.max(this.captureStats.peakRms,rms);
    if(rms>0)this.captureStats.nonzeroFrames++;
    const blocked=Boolean(this.shouldIgnore?.());
    const gate=this.playbackGate;
    const rate=this.captureSampleRate || this.context.sampleRate;
    const timed=gate && Number.isFinite(firstFrame);
    const skip=timed ? Math.max(0,Math.round((gate.endFrame-firstFrame)*rate/this.context.sampleRate)) : 0;
    const ignored=blocked || skip>=frame.length;
    this.onDiagnostic?.('frame',{rms,samples:frame.length,ignored});
    if(gate){
      // Discard even a late-delivered playback block. Only the suffix AFTER
      // the boundary may survive, including a boundary inside a render block.
      if(skip>=frame.length)return;
      if(skip>0)frame=frame.slice(skip);
      if(blocked){
        // onended can be delayed by work on the UI thread. Hold at most
        // 500 ms of post-playback input in memory until the app is ready.
        if(timed){
          // Keep the queued audio contiguous even on a prolonged UI stall.
          while(gate.frames.length && gate.samples+frame.length>rate*.5){
            gate.samples-=gate.frames.shift().length;
          }
          gate.frames.push(frame);
          gate.samples+=frame.length;
        }
        return;
      }
      this.playbackGate=null;
      const firstSampleMs=timed
        ? 1000*(firstFrame/this.context.sampleRate+(skip-gate.samples)/rate) : null;
      if(timed)this.vad.syncClockAnchor?.(firstSampleMs);
      this.lastResume={
        manual:gate.manual,
        bufferedMs:Math.round(1000*gate.samples/rate),
        gapMs:timed ? Math.max(0,Math.round(firstSampleMs-1000*gate.endFrame/this.context.sampleRate)) : null
      };
      for(const saved of gate.frames)this.feedDetector(saved,rate);
    }
    if (blocked) {
      this.vad.resetSpeechOnly();
      this.setSileroSpeechActive(false);
      return;
    }
    this.feedDetector(frame,rate);
  }

  feedDetector(frame,rate) {
    const vadFrame = this.inputGain > 1 ? applySoftInputGain(frame, this.inputGain) : frame;
    const result = this.vad.push(vadFrame, rate, performance.now());
    this.handleResult(result);
  }

  // Developer-only, one-shot recovery in hidden persistent-mic sessions. Keep
  // the original source alive until a replacement has connected successfully.
  // A blocked/late background permission request never discards the old track.
  async reacquireInput({canApply=()=>true,timeoutMs=7000}={}) {
    if(this.recoveryPending)return {status:'busy'};
    if(!this.context||!this.node||!this.stream)return {status:'unavailable'};
    this.recoveryPending=true;
    const generation=this.generation,context=this.context,node=this.node;
    let expired=false,accepted=false,released=false,nextStream=null,nextSource=null;
    const release=stream=>{if(!stream||released)return;released=true;try{stopStream(stream);}catch{}};
    try {
      const request=Promise.resolve().then(()=>navigator.mediaDevices.getUserMedia(this.micRequest));
      request.then(stream=>{
        if(expired||generation!==this.generation||context!==this.context||!canApply())
          release(stream);
      },()=>{});
      nextStream=await withTimeout(request,timeoutMs,'Microphone recovery timed out');
      if(generation!==this.generation||context!==this.context||node!==this.node||!canApply())
        return {status:'cancelled'};
      nextSource=context.createMediaStreamSource(nextStream);
      nextSource.connect(node);
      if(generation!==this.generation||context!==this.context||node!==this.node||!canApply())
        return {status:'cancelled'};
      const oldStream=this.stream,oldSource=this.source;
      // A new capture may become active after a quiet period; reset partial VAD.
      this.vad.resetSpeechOnly();
      this.playbackGate=null;
      this.setSileroSpeechActive(false);
      this.source=nextSource;
      this.stream=nextStream;
      accepted=true;
      try{oldSource?.disconnect?.();}catch{}
      try{stopStream(oldStream);}catch{}
      return {status:'replaced-no-signal'};
    } catch(error) {
      return {status:'failed',errorName:error?.message==='Microphone recovery timed out'
        ? 'TimeoutError' : safeMicError(error)};
    } finally {
      expired=true;
      if(!accepted){
        try{nextSource?.disconnect?.();}catch{}
        release(nextStream);
      }
      this.recoveryPending=false;
    }
  }

  getVADDiagnostics() {
    return this.vad.backend==='silero'
      ? this.vad.getDiagnostics() : {backend:'legacy'};
  }

  getDiagnostics() {
    const tracks=this.stream?.getAudioTracks?.()||[];
    return {...this.captureStats,
      resumeTrigger:this.lastResume ? (this.lastResume.manual?'stop':'natural') : 'unmeasured',
      resumeBufferedMs:this.lastResume?.bufferedMs??'unmeasured',
      resumeInputGapMs:this.lastResume?.gapMs??'unmeasured',
      contextState:this.context?.state||'closed',
      captureSampleRate:this.captureSampleRate||this.context?.sampleRate||0,
      liveTracks:tracks.filter(track=>track.readyState==='live').length,
      mutedTracks:tracks.filter(track=>track.muted).length};
  }

  handleResult(result) {
    if(!this.context)return;
    if(result.event==='speech-cancel') {
      this.setSileroSpeechActive(false);
      this.onDiagnostic?.('speech-cancel');
      this.onState?.('listening',{discardedContinuation:true});
      return;
    }
    if (result.event === 'speech-start') {
      if(this.vad.backend==='silero') this.setSileroSpeechActive(true);
      this.onDiagnostic?.('speech-start');
      this.onState?.('endpoint');
    }
    if (result.event === 'utterance') {
      const downsampled = resampleLinear(result.audio, this.captureSampleRate || this.context.sampleRate, 16000);
      if (downsampled.length >= 16000 * 0.32) {
        const nowMs = this.clockNowMs ? this.clockNowMs() : performance.now();
        const durMs = (downsampled.length / 16000) * 1000;
        const captureEndMs = Number.isFinite(result.captureEndMs) ? result.captureEndMs : nowMs;
        const captureStartMs = Number.isFinite(result.captureStartMs) ? result.captureStartMs : captureEndMs - durMs;
        const voicedEndMs = Number.isFinite(result.voicedEndMs) ? result.voicedEndMs : null;
        this.onDiagnostic?.('utterance');
        this.onUtterance?.(downsampled, { captureStartMs, captureEndMs, voicedEndMs,
          shortCandidate:result.shortCandidate===true,
          // Only a sample-clock boundary proves all playback samples were discarded.
          afterPlaybackGate:Number.isFinite(this.lastResume?.gapMs) });
        this.setSileroSpeechActive(false);
      } else {
        this.setSileroSpeechActive(false);
        // No ASR job owns the state for a discarded short endpoint.
        this.onState?.('listening',{discardedContinuation:true});
      }
      // An accepted utterance is now owned by the ASR caller.
    }
  }

  markPlaybackEnded() {
    this.vad?.markPlaybackEnded?.();
  }

  resetDetector() {
    this.vad.reset();
    this.setSileroSpeechActive(false);
  }

  forceUtterance() {
    if (!this.context) return null;
    const audio = this.vad.forceCurrentUtterance();
    this.setSileroSpeechActive(false);
    if (!audio || !audio.length) return null;
    const downsampled = resampleLinear(audio, this.captureSampleRate || this.context.sampleRate, 16000);
    if (downsampled.length < 16000 * 0.32) return null;
    this.onState?.('listening');
    return downsampled;
  }

  async ensureActive() {
    if (this.context && ['suspended','interrupted'].includes(this.context.state)) {
      await withTimeout(
        this.context.resume(),
        5000,
        'マイク音声処理を再開できませんでした。「会話を始める」をもう一度押してください。'
      );
    }
  }

  async stop() {
    this.generation++;
    this.playbackGate=null;
    this.setSileroSpeechActive(false);
    this.vadAbort?.abort();
    this.vadAbort=null;
    this.cancelBgmInit?.();
    this.cancelBgmInit=null;
    this.aec3Ready=false;
    this.speexReady=false;
    this.speexResEnabled=false;
    this.captureSampleRate=0;
    releaseWorklet(this.node);
    releaseWorklet(this.bgmReference);
    this.bgmReference=null;
    this.node=null;
    try{this.silent?.disconnect?.();}catch{}
    this.silent=null;
    try{this.source?.disconnect?.();}catch{}
    this.source=null;
    const stream=this.stream,context=this.context;
    this.stream=null;
    this.context=null;
    try{stopStream(stream);}catch{}
    try{this.vad.reset();}finally{
      try{this.vad.close?.();}finally{
        if(context && !this.sharedContext && context.state!=='closed')await context.close();
      }
    }
  }
}

export class AdaptiveEndpointDetector {
  constructor() { this.reset(); }
  reset() {
    this.noiseFloor = 0.006;
    this.preRoll = [];
    this.preRollSamples = 0;
    this.inSpeech = false;
    this.frames = [];
    this.speechStartAt = 0;
    this.lastVoiceAt = 0;
    this.aboveSince = 0;
  }
  resetSpeechOnly() {
    this.inSpeech = false;
    this.frames = [];
    this.aboveSince = 0;
    this.preRoll = [];
    this.preRollSamples = 0;
  }
  forceCurrentUtterance() {
    const chunks = this.inSpeech ? this.frames : this.preRoll;
    const audio = chunks.length ? concatFloat32(chunks) : null;
    this.resetSpeechOnly();
    return audio;
  }
  push(frame, sampleRate, now) {
    const rms = rootMeanSquare(frame);
    const speechThreshold = Math.max(0.012, this.noiseFloor * 3.0);
    const silenceThreshold = Math.max(0.008, this.noiseFloor * 1.65);

    if (!this.inSpeech && rms < speechThreshold) {
      const capped = Math.min(rms, 0.04);
      this.noiseFloor = this.noiseFloor * 0.985 + capped * 0.015;
    }

    if (!this.inSpeech) {
      this.preRoll.push(frame);
      this.preRollSamples += frame.length;
      const target = Math.floor(sampleRate * 0.35);
      while (this.preRollSamples > target && this.preRoll.length > 1) {
        this.preRollSamples -= this.preRoll[0].length;
        this.preRoll.shift();
      }

      if (rms >= speechThreshold) {
        if (!this.aboveSince) this.aboveSince = now;
        if (now - this.aboveSince >= 110) {
          this.inSpeech = true;
          this.speechStartAt = this.aboveSince;
          this.lastVoiceAt = now;
          this.frames = [...this.preRoll];
          this.preRoll = [];
          this.preRollSamples = 0;
          return { event: 'speech-start' };
        }
      } else {
        this.aboveSince = 0;
      }
      return { event: 'none' };
    }

    this.frames.push(frame);
    if (rms >= silenceThreshold) this.lastVoiceAt = now;
    const speechMs = now - this.speechStartAt;
    const silenceMs = now - this.lastVoiceAt;
    const neededSilence = speechMs < 2000 ? 850 : speechMs < 4000 ? 1100 : speechMs < 8000 ? 1400 : 1750;
    if ((speechMs > 320 && silenceMs >= neededSilence) || speechMs >= 30000) {
      const audio = concatFloat32(this.frames);
      this.inSpeech = false;
      this.frames = [];
      this.aboveSince = 0;
      return { event: 'utterance', audio };
    }
    return { event: 'none' };
  }
}

function rootMeanSquare(frame) {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / Math.max(1, frame.length));
}
function concatFloat32(chunks) {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(length);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}
function resampleLinear(input, sourceRate, targetRate) {
  if (sourceRate === targetRate) return input.slice();
  const ratio = sourceRate / targetRate;
  const length = Math.floor(input.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const p = i * ratio;
    const a = Math.floor(p);
    const b = Math.min(a + 1, input.length - 1);
    const t = p - a;
    out[i] = input[a] * (1 - t) + input[b] * t;
  }
  return out;
}


function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
