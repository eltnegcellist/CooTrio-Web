// Direct, allocation-free PCM bridge to the pinned speex-kmp WASM.
const PCM_SCALE = 32768;
const SET_SAMPLING_RATE = 24;
const TARGET_SPEEX_RATE = 16000;
const SPEEX_16K_FRAME = 320; // 20 ms at 16 kHz
const WORKLET_CHUNK_SIZE = 128;

// SpeexDSP preprocess control IDs (speex_preprocess.h)
const SPEEX_PREPROCESS_SET_DENOISE = 0;
const SPEEX_PREPROCESS_SET_AGC = 2;
const SPEEX_PREPROCESS_SET_VAD = 4;
const SPEEX_PREPROCESS_SET_DEREVERB = 8;
const SPEEX_PREPROCESS_SET_NOISE_SUPPRESS = 18;
const SPEEX_PREPROCESS_SET_ECHO_SUPPRESS = 20;
const SPEEX_PREPROCESS_SET_ECHO_SUPPRESS_ACTIVE = 22;
const SPEEX_PREPROCESS_SET_ECHO_STATE = 24;

function toPcm16(value) {
  return Number.isFinite(value)
    ? Math.max(-PCM_SCALE, Math.min(PCM_SCALE - 1, Math.round(value * PCM_SCALE)))
    : 0;
}

function instantiateSpeex(module) {
  let wasm;
  const imports = {
    env: { emscripten_notify_memory_growth() {} },
    wasi_snapshot_preview1: {
      proc_exit(code) { throw new Error('SpeexDSP exited: ' + code); },
      fd_close() { return 8; }, // EBADF
      fd_seek() { return 70; }, // ESPIPE
      // Discard the library's diagnostic text in the audio render thread.
      fd_write(_fd, iov, count, written) {
        const view = new DataView(wasm.memory.buffer);
        let size = 0;
        for (let i = 0; i < count; i++) size += view.getUint32(iov + i * 8 + 4, true);
        view.setUint32(written, size, true);
        return 0;
      },
    },
  };
  wasm = new WebAssembly.Instance(module, imports).exports;
  wasm._initialize();
  return wasm;
}

function readImpulseStats(wasm, handle, countPtr, sampleRate, tailMs = 240) {
  if (!handle || typeof wasm.xdsp_echo_impulse_response !== 'function') return null;
  const irPtr = wasm.xdsp_echo_impulse_response(handle, countPtr);
  const outputCount = new Int32Array(wasm.memory.buffer, countPtr, 1);
  const irLen = outputCount[0];
  if (!irPtr || !irLen) return null;
  const ir = new Int32Array(wasm.memory.buffer, irPtr, irLen);
  let maxIdx = 0, maxAbs = 0, totalEnergy = 0, tailEnergy = 0;
  const tailStart = Math.floor(irLen * (Math.max(0, tailMs - 40) / Math.max(1, tailMs)));
  for (let i = 0; i < irLen; i++) {
    const v = ir[i];
    const a = v < 0 ? -v : v;
    if (a > maxAbs) { maxAbs = a; maxIdx = i; }
    const e = v * v;
    totalEnergy += e;
    if (i >= tailStart) tailEnergy += e;
  }
  return {
    estimatedLagMs: Math.round((maxIdx / sampleRate) * 10000) / 10,
    tailSaturationRatio: totalEnergy > 0 ? Math.round((tailEnergy / totalEnergy) * 10000) / 10000 : 0,
  };
}

// Pure-JS 16 kHz fallback decimator used when SpeexDSP WASM fails at runtime so
// the Worklet keeps emitting 16 kHz PCM matching captureSampleRate = 16000.
export function createLinear16kDecimator(inputRate, chunkSize = WORKLET_CHUNK_SIZE) {
  const rate = Number.isFinite(inputRate) && inputRate >= 8000 ? inputRate : TARGET_SPEEX_RATE;
  const ratio = rate / TARGET_SPEEX_RATE;
  const outBuf = new Float32Array(chunkSize);
  let outPos = 0;
  let phase = 0;
  let prevSample = 0;
  let hasPrev = false;

  return {
    outputSampleRate: TARGET_SPEEX_RATE,
    process(mic, onChunk) {
      if (!mic || !mic.length) return;
      if (rate === TARGET_SPEEX_RATE) {
        for (let i = 0; i < mic.length; i++) {
          outBuf[outPos++] = mic[i];
          if (outPos === chunkSize) {
            onChunk(outBuf);
            outPos = 0;
          }
        }
        return;
      }
      const n = mic.length;
      while (phase < n) {
        const idx = Math.floor(phase);
        const frac = phase - idx;
        let s0, s1;
        if (idx < 0) {
          s0 = hasPrev ? prevSample : mic[0];
          s1 = mic[0];
        } else {
          s0 = mic[idx];
          s1 = idx + 1 < n ? mic[idx + 1] : mic[n - 1];
        }
        outBuf[outPos++] = s0 + (s1 - s0) * frac;
        if (outPos === chunkSize) {
          onChunk(outBuf);
          outPos = 0;
        }
        phase += ratio;
      }
      phase -= n;
      prevSample = mic[n - 1];
      hasPrev = true;
    },
  };
}

// Band-limited 16 kHz SpeexDSP stream canceller with dual Speex resamplers
// (inputRate -> 16 kHz) and NS0_ES40_15 Residual Echo Suppression (RES).
export function createSpeex16kStreamCanceller(
  module,
  inputRate,
  {
    resEnabled = true,
    echoSuppress = -40,
    echoSuppressActive = -15,
    tailMs = 240,
    resamplerQuality = 3,
    chunkSize = WORKLET_CHUNK_SIZE,
  } = {}
) {
  if (!Number.isFinite(inputRate) || inputRate < 8000 || inputRate > 96000) {
    throw new Error('Unsupported SpeexDSP input sample rate: ' + inputRate);
  }
  const wasm = instantiateSpeex(module);
  const frameSize = SPEEX_16K_FRAME;
  const tailSamples = Math.max(frameSize, Math.round((TARGET_SPEEX_RATE * tailMs) / 1000));
  const needsResample = inputRate !== TARGET_SPEEX_RATE;

  let echoHandle = 0;
  let ppHandle = 0;
  let micResampler = 0;
  let refResampler = 0;
  let inMicPtr = 0;
  let inRefPtr = 0;
  let inCap = 512;
  let micPtr = 0;
  let refPtr = 0;
  let ppBufPtr = 0;
  let countPtr = 0;

  const destroy = () => {
    if (ppHandle) wasm.xdsp_preprocess_free(ppHandle);
    if (echoHandle) wasm.xdsp_echo_free(echoHandle);
    if (micResampler) wasm.xdsp_resampler_free(micResampler);
    if (refResampler) wasm.xdsp_resampler_free(refResampler);
    if (inMicPtr) wasm.free(inMicPtr);
    if (inRefPtr) wasm.free(inRefPtr);
    if (micPtr) wasm.free(micPtr);
    if (refPtr) wasm.free(refPtr);
    if (ppBufPtr) wasm.free(ppBufPtr);
    if (countPtr) wasm.free(countPtr);
    ppHandle = echoHandle = micResampler = refResampler = 0;
    inMicPtr = inRefPtr = micPtr = refPtr = ppBufPtr = countPtr = 0;
  };

  try {
    echoHandle = wasm.xdsp_echo_create(frameSize, tailSamples, 1, 1);
    if (!echoHandle || wasm.xdsp_echo_ctl_int(echoHandle, SET_SAMPLING_RATE, TARGET_SPEEX_RATE) !== 0) {
      throw new Error('SpeexDSP 16 kHz echo state creation failed');
    }

    if (resEnabled && typeof wasm.xdsp_preprocess_create === 'function') {
      ppHandle = wasm.xdsp_preprocess_create(frameSize, TARGET_SPEEX_RATE);
      if (!ppHandle) throw new Error('SpeexDSP preprocess creation failed');
      // DENOISE=1 is required for SpeexDSP to execute RES; NOISE_SUPPRESS=0 keeps
      // stationary noise suppression neutral so near-end speech is preserved.
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_DENOISE, 1);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_NOISE_SUPPRESS, 0);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_AGC, 0);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_VAD, 0);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_DEREVERB, 0);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_ECHO_SUPPRESS, echoSuppress);
      wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_ECHO_SUPPRESS_ACTIVE, echoSuppressActive);
      const echoBindStatus = typeof wasm.xdsp_preprocess_set_echo === 'function'
        ? wasm.xdsp_preprocess_set_echo(ppHandle, echoHandle)
        : wasm.xdsp_preprocess_ctl_int(ppHandle, SPEEX_PREPROCESS_SET_ECHO_STATE, echoHandle);
      if (echoBindStatus !== 0) {
        wasm.xdsp_preprocess_free(ppHandle);
        ppHandle = 0;
      }
    }

    if (needsResample) {
      micResampler = wasm.xdsp_resampler_create(1, inputRate, TARGET_SPEEX_RATE, resamplerQuality);
      refResampler = wasm.xdsp_resampler_create(1, inputRate, TARGET_SPEEX_RATE, resamplerQuality);
      if (!micResampler || !refResampler) {
        throw new Error('SpeexDSP resampler creation failed');
      }
      inMicPtr = wasm.malloc(inCap * Int16Array.BYTES_PER_ELEMENT);
      inRefPtr = wasm.malloc(inCap * Int16Array.BYTES_PER_ELEMENT);
      if (!inMicPtr || !inRefPtr) throw new Error('SpeexDSP resampler buffer allocation failed');
    }

    micPtr = wasm.malloc(frameSize * Int16Array.BYTES_PER_ELEMENT);
    refPtr = wasm.malloc(frameSize * Int16Array.BYTES_PER_ELEMENT);
    ppBufPtr = wasm.malloc(frameSize * Int16Array.BYTES_PER_ELEMENT);
    countPtr = wasm.malloc(Int32Array.BYTES_PER_ELEMENT);
    if (!micPtr || !refPtr || !ppBufPtr || !countPtr) {
      throw new Error('SpeexDSP 16 kHz buffer allocation failed');
    }
    const outPtr = wasm.xdsp_echo_output(echoHandle, countPtr);
    if (!outPtr) throw new Error('SpeexDSP 16 kHz output buffer unavailable');

    let memory, inMicView, inRefView, micFrame, refFrame, outFrame, ppFrame, outputCount;
    function refreshViews() {
      if (memory === wasm.memory.buffer) return;
      memory = wasm.memory.buffer;
      if (inMicPtr) inMicView = new Int16Array(memory, inMicPtr, inCap);
      if (inRefPtr) inRefView = new Int16Array(memory, inRefPtr, inCap);
      micFrame = new Int16Array(memory, micPtr, frameSize);
      refFrame = new Int16Array(memory, refPtr, frameSize);
      outFrame = new Int16Array(memory, outPtr, frameSize);
      ppFrame = new Int16Array(memory, ppBufPtr, frameSize);
      outputCount = new Int32Array(memory, countPtr, 1);
    }
    refreshViews();

    function ensureInputCapacity(needed) {
      if (needed <= inCap) return;
      const nextCap = Math.max(needed, inCap * 2);
      const nextMic = wasm.malloc(nextCap * Int16Array.BYTES_PER_ELEMENT);
      const nextRef = wasm.malloc(nextCap * Int16Array.BYTES_PER_ELEMENT);
      if (!nextMic || !nextRef) {
        if (nextMic) wasm.free(nextMic);
        if (nextRef) wasm.free(nextRef);
        throw new Error('SpeexDSP resampler buffer growth failed');
      }
      wasm.free(inMicPtr);
      wasm.free(inRefPtr);
      inMicPtr = nextMic;
      inRefPtr = nextRef;
      inCap = nextCap;
      memory = null;
      refreshViews();
    }

    // Pre-allocated JS FIFOs (no per-quantum allocation)
    const QUEUE_CAP = 4096;
    const micQueue = new Int16Array(QUEUE_CAP);
    const refQueue = new Int16Array(QUEUE_CAP);
    let micLen = 0;
    let refLen = 0;
    const outChunk = new Float32Array(chunkSize);
    let outPos = 0;
    let divergeStreak = 0;
    let divergenceClamps = 0;
    let divergenceResets = 0;

    function pushQueue(queue, currentLen, ptr, count) {
      if (!count) return currentLen;
      const src = new Int16Array(wasm.memory.buffer, ptr, count);
      const end = Math.min(QUEUE_CAP, currentLen + count);
      const copyCount = end - currentLen;
      for (let i = 0; i < copyCount; i++) queue[currentLen + i] = src[i];
      return end;
    }

    return {
      outputSampleRate: TARGET_SPEEX_RATE,
      resEnabled: Boolean(ppHandle),
      latencySamples: frameSize,
      process(mic, reference, onChunk) {
        if (!echoHandle) throw new Error('SpeexDSP 16 kHz canceller is closed');
        if (!mic || !mic.length) return;
        const n = mic.length;

        if (needsResample) {
          ensureInputCapacity(n);
          refreshViews();
          for (let i = 0; i < n; i++) {
            inMicView[i] = toPcm16(mic[i]);
            // Always feed zeros to refResampler when reference is absent so both
            // resamplers stay phase-locked across silent-reference transitions.
            inRefView[i] = reference ? toPcm16(reference[i]) : 0;
          }
          const stMic = wasm.xdsp_resampler_process_interleaved(micResampler, inMicPtr, n);
          const stRef = wasm.xdsp_resampler_process_interleaved(refResampler, inRefPtr, n);
          if (stMic !== 0 || stRef !== 0) throw new Error('SpeexDSP resampler failed');
          const rMicPtr = wasm.xdsp_resampler_output(micResampler, countPtr);
          refreshViews();
          const rMicLen = outputCount[0];
          micLen = pushQueue(micQueue, micLen, rMicPtr, rMicLen);

          const rRefPtr = wasm.xdsp_resampler_output(refResampler, countPtr);
          refreshViews();
          const rRefLen = outputCount[0];
          refLen = pushQueue(refQueue, refLen, rRefPtr, rRefLen);
        } else {
          for (let i = 0; i < n && micLen < QUEUE_CAP; i++) {
            micQueue[micLen++] = toPcm16(mic[i]);
            refQueue[refLen++] = reference ? toPcm16(reference[i]) : 0;
          }
        }

        while (micLen >= frameSize && refLen >= frameSize) {
          refreshViews();
          let inE = 0, refE = 0;
          for (let i = 0; i < frameSize; i++) {
            const mv = micQueue[i];
            const rv = refQueue[i];
            micFrame[i] = mv;
            refFrame[i] = rv;
            inE += mv * mv;
            refE += rv * rv;
          }
          micQueue.copyWithin(0, frameSize, micLen);
          micLen -= frameSize;
          refQueue.copyWithin(0, frameSize, refLen);
          refLen -= frameSize;

          const status = wasm.xdsp_echo_cancellation(echoHandle, micPtr, frameSize, refPtr, frameSize);
          if (status !== 0 || wasm.xdsp_echo_output(echoHandle, countPtr) !== outPtr) {
            throw new Error('SpeexDSP 16 kHz echo cancellation failed');
          }
          refreshViews();
          if (outputCount[0] !== frameSize) throw new Error('SpeexDSP 16 kHz returned an incomplete frame');

          let outE = 0;
          for (let i = 0; i < frameSize; i++) {
            const ov = outFrame[i];
            outE += ov * ov;
          }

          // MDF divergence guard: if canceller output exceeds mic input by >25% while
          // reference is active, never leak amplified fake echo to VAD/ASR; pass the clean
          // mic frame instead and reset the adaptive filter after 5 consecutive frames (100ms).
          let srcOut;
          if (refE > frameSize * 4 && outE > inE * 1.25 && outE > frameSize * 100) {
            srcOut = micFrame;
            divergenceClamps++;
            divergeStreak++;
            if (divergeStreak >= 5 && typeof wasm.xdsp_echo_reset === 'function') {
              wasm.xdsp_echo_reset(echoHandle);
              divergeStreak = 0;
              divergenceResets++;
            }
          } else {
            divergeStreak = 0;
            if (ppHandle) {
              ppFrame.set(outFrame);
              wasm.xdsp_preprocess_run(ppHandle, ppBufPtr, frameSize);
              refreshViews();
              srcOut = ppFrame;
            } else {
              srcOut = outFrame;
            }
          }

          for (let i = 0; i < frameSize; i++) {
            outChunk[outPos++] = srcOut[i] / PCM_SCALE;
            if (outPos === chunkSize) {
              onChunk(outChunk);
              outPos = 0;
            }
          }
        }
      },
      getImpulseStats() {
        return readImpulseStats(wasm, echoHandle, countPtr, TARGET_SPEEX_RATE, tailMs);
      },
      getDivergenceStats() {
        const result = { clamps: divergenceClamps, resets: divergenceResets };
        divergenceClamps = 0;
        divergenceResets = 0;
        return result;
      },
      destroy,
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

export function createSpeexCanceller(module, sampleRate) {
  const frameSize = sampleRate / 50; // 20 ms
  if (sampleRate < 8000 || sampleRate > 96000 || !Number.isInteger(frameSize)) {
    throw new Error('Unsupported SpeexDSP sample rate: ' + sampleRate);
  }
  const wasm = instantiateSpeex(module);
  let handle = 0, micPtr = 0, refPtr = 0, countPtr = 0;
  const destroy = () => {
    if (handle) wasm.xdsp_echo_free(handle);
    if (micPtr) wasm.free(micPtr);
    if (refPtr) wasm.free(refPtr);
    if (countPtr) wasm.free(countPtr);
    handle = micPtr = refPtr = countPtr = 0;
  };
  try {
    handle = wasm.xdsp_echo_create(frameSize, frameSize * 12, 1, 1); // 240 ms tail
    if (!handle || wasm.xdsp_echo_ctl_int(handle, SET_SAMPLING_RATE, sampleRate) !== 0) {
      throw new Error('SpeexDSP echo state creation failed');
    }
    micPtr = wasm.malloc(frameSize * Int16Array.BYTES_PER_ELEMENT);
    refPtr = wasm.malloc(frameSize * Int16Array.BYTES_PER_ELEMENT);
    countPtr = wasm.malloc(Int32Array.BYTES_PER_ELEMENT);
    if (!micPtr || !refPtr || !countPtr) throw new Error('SpeexDSP buffer allocation failed');
    const outPtr = wasm.xdsp_echo_output(handle, countPtr);
    if (!outPtr) throw new Error('SpeexDSP output buffer unavailable');

    let memory, micFrame, refFrame, outFrame, outputCount, position = 0;
    function refreshViews() {
      if (memory === wasm.memory.buffer) return;
      memory = wasm.memory.buffer;
      micFrame = new Int16Array(memory, micPtr, frameSize);
      refFrame = new Int16Array(memory, refPtr, frameSize);
      outFrame = new Int16Array(memory, outPtr, frameSize);
      outputCount = new Int32Array(memory, countPtr, 1);
    }
    refreshViews();
    const previousFrame = new Int16Array(frameSize);
    let divergeStreak = 0;
    let divergenceClamps = 0;
    let divergenceResets = 0;
    return {
      latencySamples: frameSize,
      outputSampleRate: sampleRate,
      resEnabled: false,
      cancel(mic, reference, pcm) {
        if (!handle) throw new Error('SpeexDSP canceller is closed');
        for (let i = 0; i < mic.length; i++) {
          // Emit the preceding processed frame as this one is collected. This
          // gives a fixed delay even when render quanta straddle frame boundaries.
          pcm[i] = previousFrame[position] / PCM_SCALE;
          micFrame[position] = toPcm16(mic[i]);
          refFrame[position] = toPcm16(reference?.[i]);
          position++;
          if (position !== frameSize) continue;
          const status = wasm.xdsp_echo_cancellation(handle, micPtr, frameSize, refPtr, frameSize);
          if (status !== 0 || wasm.xdsp_echo_output(handle, countPtr) !== outPtr) {
            throw new Error('SpeexDSP echo cancellation failed');
          }
          refreshViews();
          if (outputCount[0] !== frameSize) throw new Error('SpeexDSP returned an incomplete frame');
          // Divergence guard: never emit MDF-amplified echo beyond mic input.
          let inE = 0, refE = 0, outE = 0;
          for (let j = 0; j < frameSize; j++) {
            const m = micFrame[j], r = refFrame[j], o = outFrame[j];
            inE += m * m;
            refE += r * r;
            outE += o * o;
          }
          if (refE > frameSize * 4 && outE > inE * 1.25 && outE > frameSize * 100) {
            previousFrame.set(micFrame);
            divergenceClamps++;
            divergeStreak++;
            if (divergeStreak >= 5 && typeof wasm.xdsp_echo_reset === 'function') {
              wasm.xdsp_echo_reset(handle);
              divergenceResets++;
              divergeStreak = 0;
            }
          } else {
            previousFrame.set(outFrame);
            divergeStreak = 0;
          }
          position = 0;
        }
      },
      getImpulseStats() {
        return readImpulseStats(wasm, handle, countPtr, sampleRate, 240);
      },
      getDivergenceStats() {
        const result = { clamps: divergenceClamps, resets: divergenceResets };
        divergenceClamps = 0;
        divergenceResets = 0;
        return result;
      },
      destroy,
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
