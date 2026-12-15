import { SileroEndpointPolicy, AnalysisResampler, RawPcmWindow } from './silero-endpoint.js?v=short-20261213';

export class SileroCaptureDetector {
  get backend() { return 'silero'; }
  static async create(options) {
    const detector=new SileroCaptureDetector(options);
    try { await detector.ready;return detector; } catch(error) { detector.close();throw error; }
  }
  constructor({sampleRate,onResult,onError,onDiagnostic,signal,allowShortSpeech=false,
    clockNowMs=()=>performance.now(),isPlaybackActive=()=>false,
    workerFactory=()=>new Worker(new URL('./silero-worker.js',import.meta.url),{type:'module'})}) {
    this.rate=sampleRate;this.onResult=onResult;this.onError=onError;this.onDiagnostic=onDiagnostic;
    this.clockNowMs=clockNowMs;this.isPlaybackActive=isPlaybackActive;
    this.workerStats={sent:0,received:0,stale:0,errors:0,resets:0,overflow:0,maxPending:0,lastReceivedAt:null};
    this.window=new RawPcmWindow(sampleRate*30);this.policy=new SileroEndpointPolicy({allowShortSpeech});this.resampler=new AnalysisResampler(sampleRate);
    this.epoch=0;this.pending=0;this.frame=new Float32Array(512);this.frameCount=0;this.vadSamples=0;this.base=0;
    this.captureStart=null;this.pendingEnd=null;this.pendingShort=false;this.dirty=false;this.closed=false;
    this.firstCandidateSample=null;this.belowCandidateCount=0;this.lastPlaybackFloor=0;
    this.lastVoicedSample=null;this.voicedRunFrames=0;
    this.clockAnchorSample=null;this.clockAnchorMs=null;
    this.worker=workerFactory();
    this.ready=new Promise((resolve,reject)=>{
      this.timer=setTimeout(()=>reject(Error('声の判定モデルの準備が完了しませんでした。')),15000);
      this.worker.onerror=()=>{this.noteWorker('error');reject(Error('声の判定処理を読み込めませんでした。'));this.fail();};
      this.worker.onmessage=({data})=>{
        if(this.closed)return;
        if(data.type==='ready'){clearTimeout(this.timer);this.initialized=true;resolve();}
        else if(data.type==='error'){
          if(data.epoch!==undefined&&data.epoch!==this.epoch){this.noteWorker('stale');return;}
          this.noteWorker('error');reject(Error(data.message));this.fail();
        }
        else if(data.type==='probability') {
          if(data.epoch!==this.epoch){this.noteWorker('stale');return;}
          this.pending=Math.max(0,this.pending-1);
          this.noteWorker('received');
          if(this.pendingEnd)return;
          const isVoice=data.probability>=(this.policy.inSpeech ? .35 : .5);
          if(!this.policy.inSpeech) {
            if(data.probability>=.35) {
              if(this.firstCandidateSample===null) {
                this.firstCandidateSample=Math.max(0,data.endSample-Math.round(this.rate*(512/16000)));
              }
              this.belowCandidateCount=0;
            } else if(data.probability<.25) {
              this.belowCandidateCount++;
              if(this.belowCandidateCount>=3) {
                this.firstCandidateSample=null;
                this.belowCandidateCount=0;
              }
            }
          }
          let event;try { event=this.policy.push(data.probability); } catch { this.fail();return; }
          if(event==='speech-start') {
            this.voicedRunFrames=5;
            this.lastVoicedSample=data.endSample;
          } else if(this.policy.inSpeech) {
            if(isVoice) {
              this.voicedRunFrames++;
              // Require >=5 consecutive voiced frames (>=160ms) after any silence gap so an
              // isolated 32ms post-clip VAD spike cannot extend voicedEndMs (Codex e4c9385).
              if(this.voicedRunFrames>=5)this.lastVoicedSample=data.endSample;
            } else {
              this.voicedRunFrames=0;
            }
          }
          if(event==='speech-start') {
            const defaultStart=data.endSample-Math.round(this.rate*.55);
            const candidateStart=this.firstCandidateSample!==null
              ? this.firstCandidateSample-Math.round(this.rate*.35) : defaultStart;
            const maxBack=data.endSample-Math.round(this.rate*.95);
            let start=Math.max(0,maxBack,Math.min(defaultStart,candidateStart));
            // Only apply lastPlaybackFloor when playback has ended and speech started after it.
            if(!this.isPlaybackActive() && this.firstCandidateSample!==null &&
               this.firstCandidateSample>this.lastPlaybackFloor) {
              start=Math.max(start,this.lastPlaybackFloor);
            }
            this.captureStart=start;
            this.onResult({event,captureStartMs:this.sampleToClockMs(start)});
          }
          if(event==='cancel') {
            this.captureStart=null;this.firstCandidateSample=null;this.belowCandidateCount=0;
            this.lastVoicedSample=null;this.voicedRunFrames=0;
            this.onResult({event:'speech-cancel'});
          }
          if(event==='utterance'||event==='short-utterance') {
            this.pendingShort=event==='short-utterance';
            this.pendingEnd=data.endSample+Math.round(this.rate*.14);
            this.flushEndpoint();
          }
        }
      };
      const abort=()=>{reject(Error('Silero initialization cancelled'));this.close();};
      this.removeAbort=()=>signal?.removeEventListener('abort',abort);
      if(signal?.aborted){abort();return;}
      signal?.addEventListener('abort',abort,{once:true});
      this.worker.postMessage({type:'init'});
    });
  }
  sampleToClockMs(sample) {
    if(this.clockAnchorMs===null || this.clockAnchorSample===null)return this.clockNowMs();
    return this.clockAnchorMs+((sample-this.clockAnchorSample)/this.rate)*1000;
  }
  syncClockAnchor(nowMs=this.clockNowMs()) {
    this.clockAnchorSample=this.window.end;
    this.clockAnchorMs=nowMs;
  }
  markPlaybackEnded() {
    this.lastPlaybackFloor=this.window.end;
  }
  // Counts are metadata only; never expose PCM, probabilities or transcripts.
  noteWorker(kind) {
    const stats=this.workerStats;
    if(kind==='sent')stats.sent++;
    else if(kind==='received'){stats.received++;stats.lastReceivedAt=Date.now();}
    else if(kind==='stale')stats.stale++;
    else if(kind==='error')stats.errors++;
    else if(kind==='reset')stats.resets++;
    else if(kind==='overflow')stats.overflow++;
    stats.maxPending=Math.max(stats.maxPending,this.pending);
    try{this.onDiagnostic?.({kind,pending:this.pending});}catch{}
  }
  getDiagnostics() {
    const stats=this.workerStats;
    return {backend:this.backend,initialized:Boolean(this.initialized),closed:this.closed,
      pending:this.pending,maxPending:stats.maxPending,
      sent:stats.sent,received:stats.received,stale:stats.stale,
      errors:stats.errors,resets:stats.resets,overflow:stats.overflow,
      lastReceivedAgeMs:stats.lastReceivedAt===null?null:Math.max(0,Date.now()-stats.lastReceivedAt)};
  }
  fail() {
    if(this.closed)return;
    const initialized=this.initialized;this.close();
    if(initialized)this.onError?.(Error('声の判定処理が中断しました。設定で従来方式に戻して再開してください。'));
  }
  push(frame) {
    if(this.closed)return {event:'none'};
    this.dirty=true;this.window.append(frame);
    // Anchor sample clock once per epoch so main-thread delivery stalls never
    // shift timestamps of previously received samples (P2-1).
    if(this.clockAnchorMs===null) {
      this.clockAnchorSample=this.window.end;
      this.clockAnchorMs=this.clockNowMs();
    }
    if(this.pendingEnd){this.flushEndpoint();return {event:'none'};}
    if(this.captureStart!==null && this.window.end-this.captureStart>=this.rate*30) {
      const startSample=this.captureStart,endSample=this.window.end;
      const captureStartMs=this.sampleToClockMs(startSample),captureEndMs=this.sampleToClockMs(endSample);
      const voicedEndMs=this.lastVoicedSample!==null ? this.sampleToClockMs(this.lastVoicedSample) : null;
      const audio=this.forceCurrentUtterance();
      this.onResult({event:'utterance',audio,startSample,endSample,captureStartMs,captureEndMs,voicedEndMs});
      return {event:'none'};
    }
    for(const sample of this.resampler.push(frame)) {
      this.frame[this.frameCount++]=sample;
      if(this.frameCount===512) {
        if(this.pending>=64){this.noteWorker('overflow');this.fail();return {event:'none'};}
        this.vadSamples+=512;this.pending++;
        const samples=this.frame;this.frame=new Float32Array(512);this.frameCount=0;
        this.worker.postMessage({type:'frame',samples,epoch:this.epoch,endSample:this.base+Math.round(this.vadSamples*this.rate/16000)},[samples.buffer]);
        this.noteWorker('sent');
      }
    }
    return {event:'none'};
  }
  flushEndpoint() {
    if(this.pendingEnd===null || this.window.end<this.pendingEnd)return;
    const startSample=this.captureStart??Math.max(0,this.pendingEnd-this.rate*.55),endSample=this.pendingEnd;
    const captureStartMs=this.sampleToClockMs(startSample),captureEndMs=this.sampleToClockMs(endSample);
    const voicedEndMs=this.lastVoicedSample!==null ? this.sampleToClockMs(this.lastVoicedSample) : null;
    const audio=this.window.slice(startSample,endSample);
    const shortCandidate=this.pendingShort;
    this.resetSpeechOnly();
    this.onResult({event:'utterance',audio,startSample,endSample,captureStartMs,captureEndMs,voicedEndMs,shortCandidate});
  }
  forceCurrentUtterance() {
    const audio=this.window.slice(this.captureStart??Math.max(0,this.window.end-this.rate*.55));
    this.resetSpeechOnly();return audio;
  }
  resetSpeechOnly() {
    if(!this.dirty)return;
    this.epoch++;this.pending=0;this.noteWorker('reset');this.frameCount=0;this.vadSamples=0;
    this.captureStart=null;this.pendingEnd=null;this.pendingShort=false;
    this.firstCandidateSample=null;this.belowCandidateCount=0;this.lastPlaybackFloor=0;
    this.lastVoicedSample=null;this.voicedRunFrames=0;
    this.clockAnchorSample=null;this.clockAnchorMs=null;
    this.policy.reset();this.resampler.reset();this.window.clear();this.base=0;this.dirty=false;
    if(!this.closed)this.worker.postMessage({type:'reset',epoch:this.epoch});
  }
  reset() { this.resetSpeechOnly(); }
  close() { if(this.closed)return;this.closed=true;clearTimeout(this.timer);this.removeAbort?.();this.worker.terminate(); }
}
