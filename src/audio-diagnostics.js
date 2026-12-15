// Privacy-safe, bounded foreground audio pipeline diagnostics.
// Never retains raw PCM, transcripts, spoken English text, or baby names.

export const AUDIO_TIMELINE_LIMIT = 128;
export const REJECTED_ROUTING_LIMIT = 20;

const round = (value, digits = 4) => {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function charLengthBucket(length) {
  const n = Number(length) || 0;
  if (n <= 0) return '0';
  if (n <= 3) return '1-3';
  if (n <= 8) return '4-8';
  if (n <= 20) return '9-20';
  return '21+';
}

export class AudioClock {
  constructor({ now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
    this.nowFn = now;
    this.context = null;
    this.offsetMs = 0;
    this.anchored = false;
  }

  attach(context) {
    this.context = context || null;
    if (this.context && Number.isFinite(this.context.currentTime)) {
      this.offsetMs = this.context.currentTime * 1000 - this.nowFn();
      this.anchored = true;
    }
  }

  nowMs() {
    if (this.context && this.context.state !== 'closed' && Number.isFinite(this.context.currentTime)) {
      const ctxMs = this.context.currentTime * 1000;
      const wallMs = this.nowFn();
      const observedOffset = ctxMs - wallMs;
      this.offsetMs = this.anchored ? this.offsetMs * 0.9 + observedOffset * 0.1 : observedOffset;
      this.anchored = true;
      return Math.round(ctxMs * 10) / 10;
    }
    const wallMs = this.nowFn();
    return Math.round((this.anchored ? wallMs + this.offsetMs : wallMs) * 10) / 10;
  }
}

export class AudioPipelineDiagnostics {
  constructor({ now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), timelineLimit = AUDIO_TIMELINE_LIMIT } = {}) {
    this.clock = new AudioClock({ now });
    this.timelineLimit = timelineLimit;
    this.reset();
  }

  attachContext(context) {
    this.clock.attach(context);
  }

  nowMs() {
    return this.clock.nowMs();
  }

  reset() {
    this.sessionStartedMs = this.nowMs();
    this.events = [];
    this.aec = {
      engine: 'none',
      active: false,
      sampleRate: null,
      resEnabled: false,
      inRms: null,
      refRms: null,
      outRms: null,
      erleDb: null,
      refActiveFrames: 0,
      estimatedLagMs: null,
      tailSaturationRatio: null,
      divergenceClamps: 0,
      divergenceResets: 0,
      workletAvgMs: null,
      workletMaxMs: null,
      overruns: 0,
    };
    this.vad = {
      mode: 'silero',
      starts: 0,
      cancels: 0,
      utterances: 0,
      sileroPendingMax: 0,
    };
    this.asr = {
      runs: 0,
      emptyCount: 0,
      nonMeaningfulCount: 0,
      lastCharBucket: '0',
      lastHasJa: null,
    };
    this.echoReject = {
      count: 0,
      lastReason: 'none',
      lastScore: null,
    };
    this.reply = {
      interruptedCount: 0,
      lastInterruptReason: 'none',
    };
    this.routing = {
      rejectedCount: 0,
      rejectedTurns: [],
    };
    this.semantic = {
      lastCancelReason: 'none',
    };
  }

  event(kind, detail = null) {
    const entry = { ms: this.nowMs(), kind: String(kind) };
    if (detail && typeof detail === 'object') {
      for (const [key, value] of Object.entries(detail)) {
        if (value === undefined) continue;
        // Strict privacy guard: never allow text/audio fields into timeline.
        if (/transcript|text|english|japanese|name|audio|pcm|url/i.test(key)) continue;
        entry[key] = typeof value === 'number' ? round(value, 4) : value;
      }
    }
    this.events.push(entry);
    if (this.events.length > this.timelineLimit) {
      this.events.splice(0, this.events.length - this.timelineLimit);
    }
  }

  updateAecConfig({ engine, active, sampleRate, resEnabled } = {}) {
    if (engine !== undefined) this.aec.engine = String(engine);
    if (active !== undefined) this.aec.active = Boolean(active);
    if (sampleRate !== undefined) this.aec.sampleRate = Number.isFinite(sampleRate) ? sampleRate : null;
    if (resEnabled !== undefined) this.aec.resEnabled = Boolean(resEnabled);
  }

  recordWorkletStats(stats) {
    if (!stats || typeof stats !== 'object') return;
    if (Number.isFinite(stats.inRms)) this.aec.inRms = round(stats.inRms, 6);
    if (Number.isFinite(stats.refRms)) this.aec.refRms = round(stats.refRms, 6);
    if (Number.isFinite(stats.outRms)) this.aec.outRms = round(stats.outRms, 6);
    if (Number.isFinite(stats.erleDb)) this.aec.erleDb = round(stats.erleDb, 2);
    if (Number.isFinite(stats.refActiveFrames)) this.aec.refActiveFrames += stats.refActiveFrames;
    if (Number.isFinite(stats.estimatedLagMs)) this.aec.estimatedLagMs = round(stats.estimatedLagMs, 2);
    if (Number.isFinite(stats.tailSaturationRatio)) this.aec.tailSaturationRatio = round(stats.tailSaturationRatio, 4);
    if (Number.isFinite(stats.divergenceClamps)) this.aec.divergenceClamps = (this.aec.divergenceClamps || 0) + stats.divergenceClamps;
    if (Number.isFinite(stats.divergenceResets)) this.aec.divergenceResets = (this.aec.divergenceResets || 0) + stats.divergenceResets;
    if (Number.isFinite(stats.workletAvgMs)) this.aec.workletAvgMs = round(stats.workletAvgMs, 3);
    if (Number.isFinite(stats.workletMaxMs)) {
      this.aec.workletMaxMs = this.aec.workletMaxMs === null
        ? round(stats.workletMaxMs, 3)
        : Math.max(this.aec.workletMaxMs, round(stats.workletMaxMs, 3));
    }
    if (Number.isFinite(stats.overruns)) this.aec.overruns += stats.overruns;
  }

  recordVadEvent(kind, pending = null) {
    if (kind === 'speech-start') this.vad.starts++;
    else if (kind === 'speech-cancel') this.vad.cancels++;
    else if (kind === 'utterance') this.vad.utterances++;
    if (Number.isFinite(pending)) this.vad.sileroPendingMax = Math.max(this.vad.sileroPendingMax, pending);
    if (kind === 'speech-start' || kind === 'speech-cancel' || kind === 'utterance') {
      this.event(kind);
    }
  }

  recordAsrResult({ charLength = 0, hasJa = false, meaningful = true } = {}) {
    this.asr.runs++;
    if (charLength <= 0) this.asr.emptyCount++;
    else if (!meaningful) this.asr.nonMeaningfulCount++;
    this.asr.lastCharBucket = charLengthBucket(charLength);
    this.asr.lastHasJa = Boolean(hasJa);
    this.event('asr-end', { bucket: this.asr.lastCharBucket, hasJa: this.asr.lastHasJa, ok: Boolean(meaningful) });
  }

  recordEchoReject({ reason = 'unknown', score = null } = {}) {
    this.echoReject.count++;
    this.echoReject.lastReason = String(reason);
    this.echoReject.lastScore = Number.isFinite(score) ? round(score, 3) : null;
    this.event('echo-reject', { reason: this.echoReject.lastReason, score: this.echoReject.lastScore });
  }

  recordReplyInterrupt(reason = 'unknown') {
    this.reply.interruptedCount++;
    this.reply.lastInterruptReason = String(reason);
    this.event('reply-interrupt', { reason: this.reply.lastInterruptReason });
  }

  recordRejectedRoute({ policy = 'unknown', topicId = null, topicProb = null, topicMargin = null, interactionId = null, interactionProb = null, interactionMargin = null, reason = 'rejected' } = {}) {
    this.routing.rejectedCount++;
    const entry = {
      ms: this.nowMs(),
      policy: String(policy),
      topicId: topicId ?? null,
      topicProb: round(topicProb, 3),
      topicMargin: round(topicMargin, 3),
      interactionId: interactionId ?? null,
      interactionProb: round(interactionProb, 3),
      interactionMargin: round(interactionMargin, 3),
      reason: String(reason),
    };
    this.routing.rejectedTurns.push(entry);
    if (this.routing.rejectedTurns.length > REJECTED_ROUTING_LIMIT) {
      this.routing.rejectedTurns.splice(0, this.routing.rejectedTurns.length - REJECTED_ROUTING_LIMIT);
    }
    this.event('route-reject', { reason: entry.reason, topicId: entry.topicId, interactionId: entry.interactionId });
  }

  recordSemanticCancel(reason = 'unknown') {
    this.semantic.lastCancelReason = String(reason);
    this.event('semantic-cancel', { reason: this.semantic.lastCancelReason });
  }

  snapshot() {
    return {
      sessionStartedMs: this.sessionStartedMs,
      aec: { ...this.aec },
      vad: { ...this.vad },
      asr: { ...this.asr },
      echoReject: { ...this.echoReject },
      reply: { ...this.reply },
      routing: {
        rejectedCount: this.routing.rejectedCount,
        rejectedTurns: this.routing.rejectedTurns.slice(),
      },
      semantic: { ...this.semantic },
      events: this.events.slice(),
    };
  }
}
