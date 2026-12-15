// Holds the exact ASR PCM of a turn while reply preparation is speculative.
// The microphone, not text heuristics or a longer silence timer, decides continuations.
export class TurnRevisions {
  constructor({ maxSamples = 16000 * 75 } = {}) {
    this.maxSamples = maxSamples;
    this.version = 0;
    this.reset();
  }
  get hasAudio() { return this.parts.length > 0; }
  get singleShortCandidate() { return this.parts.length===1 && this.parts[0].shortCandidate; }
  get afterPlaybackGate() { return this.hasAudio && this.parts.every(p=>p.afterPlaybackGate); }
  reset() {
    this.version++;
    this.parts = [];
    this.sampleCount = 0;
    this.continuing = false;
  }
  speechStart() {
    if (!this.hasAudio || this.continuing) return false;
    this.continuing = true;
    this.version++;
    return true;
  }
  append(audio, meta = null) {
    if (!(audio instanceof Float32Array) || !audio.length) throw Error('Expected captured PCM');
    if (this.sampleCount + audio.length > this.maxSamples) this.reset();
    this.parts.push({
      audio: audio.slice(),
      captureStartMs: Number.isFinite(meta?.captureStartMs) ? meta.captureStartMs : null,
      captureEndMs: Number.isFinite(meta?.captureEndMs) ? meta.captureEndMs : null,
      voicedEndMs: Number.isFinite(meta?.voicedEndMs) ? meta.voicedEndMs : null,
      shortCandidate: meta?.shortCandidate===true,
      afterPlaybackGate: meta?.afterPlaybackGate===true,
      overlappedPlayback: Boolean(meta?.overlappedPlayback),
      verified: false,
    });
    this.sampleCount += audio.length;
    this.continuing = false;
    return this.mergeCurrent();
  }
  markVerified() {
    for (const part of this.parts) part.verified = true;
  }
  hasUnverifiedOverlap() {
    return this.parts.some(part => part.overlappedPlayback && !part.verified);
  }
  hasOverlappedPart() {
    return this.parts.some(part => part.overlappedPlayback);
  }
  intervals() {
    return this.parts
      .filter(p => Number.isFinite(p.captureStartMs) && Number.isFinite(p.captureEndMs))
      .map(p => ({ captureStartMs: p.captureStartMs, captureEndMs: p.captureEndMs, voicedEndMs: p.voicedEndMs }));
  }
  resumeDiscardedContinuation({force=false}={}) {
    if(!this.hasAudio||(!this.continuing&&!force))return null;
    this.continuing=false;
    return this.mergeCurrent();
  }
  mergeCurrent() {
    const version = ++this.version;
    const merged = new Float32Array(this.sampleCount);
    let offset = 0;
    for (const part of this.parts) { merged.set(part.audio, offset); offset += part.audio.length; }
    return { version, audio: merged };
  }
  isCurrent(version) { return this.hasAudio && !this.continuing && version === this.version; }
}
