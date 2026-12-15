import { BgmEchoFilter } from '../src/bgm-echo-filter.js';

class BgmPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.filter = new BgmEchoFilter(sampleRate);
    this.stopped=false;
    this.port.onmessage=({data})=>{
      if(data?.type==='stop'&&!this.stopped){
        this.stopped=true;
        this.filter=null;
        this.port.onmessage=null;
        this.port.close?.();
      }
    };
  }

  process([input, playback]) {
    if(this.stopped)return false;
    const microphone = input?.[0];
    if (!microphone) return true;
    const pcm = new Float32Array(microphone.length);
    this.filter.process(microphone, playback?.[0], pcm);
    this.port.postMessage({pcm:pcm,firstFrame:currentFrame}, [pcm.buffer]);
    return true;
  }
}

registerProcessor('emma-bgm-pcm-capture', BgmPcmCapture);
