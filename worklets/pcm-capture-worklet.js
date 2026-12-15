class EmmaPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.stopped=false;
    this.port.onmessage=({data})=>{
      if(data?.type==='stop'&&!this.stopped){
        this.stopped=true;
        this.port.onmessage=null;
        this.port.close?.();
      }
    };
  }
  process(inputs) {
    if(this.stopped)return false;
    const input = inputs[0];
    if (input && input[0] && input[0].length) {
      const copy = new Float32Array(input[0]);
      this.port.postMessage({pcm:copy,firstFrame:currentFrame}, [copy.buffer]);
    }
    return true;
  }
}
registerProcessor('emma-pcm-capture', EmmaPcmCaptureProcessor);
