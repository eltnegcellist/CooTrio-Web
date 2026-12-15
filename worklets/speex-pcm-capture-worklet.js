import { createSpeexCanceller, createSpeex16kStreamCanceller, createLinear16kDecimator } from '../src/speex-echo-canceller.js?v=speex-16k-v2';

class EmmaSpeexPcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.engine = null;
    this.nativeRate = true;
    this.fallbackDecimator = null;
    this.nativeOut = null;
    this.stopped = false;
    this.statInSamples = 0;
    this.statOutSamples = 0;
    this.statQuanta = 0;
    this.statInEnergy = 0;
    this.statRefEnergy = 0;
    this.statOutEnergy = 0;
    this.statRefActiveFrames = 0;
    this.statRefActiveInEnergy = 0;
    this.statRefActiveInSamples = 0;
    this.statRefActiveOutEnergy = 0;
    this.statRefActiveOutSamples = 0;
    this.currentQuantumRefActive = false;
    this.statProcessMsSum = 0;
    this.statProcessMsMax = 0;
    this.statOverruns = 0;
    this.statIntervalSamples = Math.max(1, Math.round(sampleRate * 0.75));
    try {
      const { module, resEnabled = false } = options.processorOptions || {};
      if (resEnabled) {
        this.nativeRate = false;
        this.fallbackDecimator = createLinear16kDecimator(sampleRate);
        this.engine = createSpeex16kStreamCanceller(module, sampleRate, { resEnabled: true });
      } else {
        this.nativeRate = true;
        this.engine = createSpeexCanceller(module, sampleRate);
      }
      this.port.postMessage({
        type: 'ready',
        outputSampleRate: this.engine.outputSampleRate || sampleRate,
        resEnabled: Boolean(this.engine.resEnabled),
      });
    } catch (error) {
      this.reportFailure(error);
    }
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'stop' && !this.stopped) {
        this.stopped = true;
        this.closeEngine();
        this.port.onmessage = null;
        this.port.close?.();
      }
    };
  }

  closeEngine() {
    const engine = this.engine;
    this.engine = null;
    try { engine?.destroy(); } catch {}
  }

  reportFailure(error) {
    this.port.postMessage({ type: 'speex-error', message: String(error?.message || error) });
  }

  emitChunk(chunk) {
    let outE = 0;
    for (let i = 0; i < chunk.length; i++) {
      const o = chunk[i];
      outE += o * o;
    }
    this.statOutEnergy += outE;
    this.statOutSamples += chunk.length;
    if (this.currentQuantumRefActive) {
      this.statRefActiveOutEnergy += outE;
      this.statRefActiveOutSamples += chunk.length;
    }
    const pcm = new Float32Array(chunk.length);
    pcm.set(chunk);
    this.port.postMessage({pcm:pcm,firstFrame:currentFrame-(this.nativeRate ? this.engine?.latencySamples ?? 0 : 0)}, [pcm.buffer]);
  }

  process(inputs) {
    if (this.stopped) return false;
    const mic = inputs[0]?.[0];
    if (!mic) return true;
    const ref = inputs[1]?.[0];
    let inE = 0, refE = 0;
    for (let i = 0; i < mic.length; i++) {
      const m = mic[i]; inE += m * m;
      const r = ref ? ref[i] : 0; refE += r * r;
    }
    const refActive = refE > mic.length * 1e-6;
    this.currentQuantumRefActive = refActive;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const onChunk = chunk => this.emitChunk(chunk);
    if (this.engine) {
      try {
        if (this.nativeRate) {
          if (!this.nativeOut || this.nativeOut.length !== mic.length) this.nativeOut = new Float32Array(mic.length);
          this.engine.cancel(mic, ref, this.nativeOut);
          this.emitChunk(this.nativeOut);
        } else {
          this.engine.process(mic, ref, onChunk);
        }
      } catch (error) {
        this.reportFailure(error);
        this.closeEngine();
        if (this.nativeRate) this.emitChunk(mic);
        else this.fallbackDecimator?.process(mic, onChunk);
      }
    } else if (this.nativeRate) {
      this.emitChunk(mic);
    } else {
      this.fallbackDecimator?.process(mic, onChunk);
    }
    if (t0) {
      const elapsed = performance.now() - t0;
      this.statProcessMsSum += elapsed;
      if (elapsed > this.statProcessMsMax) this.statProcessMsMax = elapsed;
      if (elapsed > (mic.length / sampleRate) * 1000) this.statOverruns++;
    }
    this.statInEnergy += inE;
    this.statRefEnergy += refE;
    if (refActive) {
      this.statRefActiveFrames++;
      this.statRefActiveInEnergy += inE;
      this.statRefActiveInSamples += mic.length;
    }
    this.statInSamples += mic.length;
    this.statQuanta++;
    if (this.statInSamples >= this.statIntervalSamples) {
      const inRms = Math.sqrt(this.statInEnergy / this.statInSamples);
      const refRms = Math.sqrt(this.statRefEnergy / this.statInSamples);
      const outRms = this.statOutSamples > 0 ? Math.sqrt(this.statOutEnergy / this.statOutSamples) : 0;
      const activeInRms = this.statRefActiveInSamples > 0
        ? Math.sqrt(this.statRefActiveInEnergy / this.statRefActiveInSamples) : 0;
      const activeOutRms = this.statRefActiveOutSamples > 0
        ? Math.sqrt(this.statRefActiveOutEnergy / this.statRefActiveOutSamples) : 0;
      const erleDb = (this.statRefActiveFrames > 0 && activeInRms > 1e-6 && activeOutRms > 1e-6)
        ? 20 * Math.log10(activeInRms / activeOutRms) : null;
      const ir = this.engine?.getImpulseStats?.() || null;
      const div = this.engine?.getDivergenceStats?.() || null;
      this.port.postMessage({
        type: 'worklet-stats',
        inRms, refRms, outRms, erleDb,
        refActiveFrames: this.statRefActiveFrames,
        estimatedLagMs: ir?.estimatedLagMs ?? null,
        tailSaturationRatio: ir?.tailSaturationRatio ?? null,
        divergenceClamps: div?.clamps ?? 0,
        divergenceResets: div?.resets ?? 0,
        workletAvgMs: this.statQuanta ? this.statProcessMsSum / this.statQuanta : null,
        workletMaxMs: this.statProcessMsMax || null,
        overruns: this.statOverruns,
      });
      this.statInSamples = 0; this.statOutSamples = 0; this.statQuanta = 0;
      this.statInEnergy = 0; this.statRefEnergy = 0; this.statOutEnergy = 0;
      this.statRefActiveFrames = 0;
      this.statRefActiveInEnergy = 0; this.statRefActiveInSamples = 0;
      this.statRefActiveOutEnergy = 0; this.statRefActiveOutSamples = 0;
      this.statProcessMsSum = 0; this.statProcessMsMax = 0; this.statOverruns = 0;
    }
    return true;
  }
}

registerProcessor('emma-speex-pcm-capture', EmmaSpeexPcmCapture);
