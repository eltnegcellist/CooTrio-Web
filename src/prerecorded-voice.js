import {APPROVED_FREQUENCY_AUDIO,FREQUENCY_VOICE_PROFILE} from './frequency/approved-bank.js';
import {APPROVED_TEMPERATURE_AUDIO,approvedTemperatureAudioComplete} from './frequency/temperature-english-candidates.js';
import {A3_RECORDING, QWEN_RECORDING} from './emma-voice-selection.js';
import {A3_BANK_ID, A3_MANIFEST} from './a3-voice-release.js?v=4';
import {a3TwoSentenceExcerpt, firstEnglishSentence} from './a3-sentence-excerpts.js?v=1';
export const A3_VOICE_CACHE = 'mitsukotoba-a3-strong-20261127-v1';
export const VOICE_CACHE = 'mitsukotoba-qwen3-voice-1202-v1';
// Offline playback may use only this release's exact manifest. A manifest
// from another recording revision must still fail closed; no stale mapping.
export const OFFLINE_VOICE_MANIFEST=Object.freeze({bytes:1389035,
  sha256:'058d50e240227430d1562bdf6e41b43dcc3decc2da5ec854dd0c4d550e98bf07'});
export const normalizeVoiceText = text => String(text || '').trim().replace(/\s+/g, ' ');

/** Fixed-text voice bank. Every downloaded clip is checked before caching/playback. */
export class PrerecordedVoiceBank {
  constructor({recording = QWEN_RECORDING,
    manifestUrl = new URL(recording === A3_RECORDING
      ? '../assets/voice-a3/manifest.json?v=4' : '../assets/voice-1202/manifest.json', import.meta.url),
    fetcher = (...args) => globalThis.fetch(...args), cacheStorage = globalThis.caches,
    wait = ms => new Promise(resolve => setTimeout(resolve, ms))} = {}) {
    this.manifestUrl = String(manifestUrl);
    this.isA3 = recording === A3_RECORDING;
    this.cacheName = this.isA3 ? A3_VOICE_CACHE : VOICE_CACHE;
    this.manifestIdentity = this.isA3 ? A3_MANIFEST : OFFLINE_VOICE_MANIFEST;
    this.fetcher = fetcher;
    this.cacheStorage = cacheStorage;
    this.wait = wait;
    this.memory = new Map();
    this.memoryBytes=0;
    this.inFlight = new Map();
    this.prefetchPromise = null;
    this.prefetchComplete = false;
    this.prefetchStorageFailed = false;
    this.prefetchLastError = null;
    this.prefetchLastFile = null;
    this.offlineManifest = false;
    this.prefetchVerifiedUrls = new Set();
  }

  async init(onStatus = () => {}) {
    if (this.initializing) return this.initializing;
    this.initializing = this.prepare(onStatus).catch(error => {
      this.initializing = null;
      throw error;
    });
    return this.initializing;
  }

  async prepare(onStatus) {
    this.cache = this.cacheStorage ? await this.cacheStorage.open(this.cacheName).catch(() => null) : null;
    let response;
    try {
      response = await this.fetcher(this.manifestUrl, {cache: 'no-store'});
      if (!response.ok) throw Error('音声一覧を取得できません。');
      if (this.isA3 && !await this.valid(await response.clone().arrayBuffer(), this.manifestIdentity))
        throw Error('標準音声の一覧がこのバージョンと一致しません。');
      await this.cache?.put(this.manifestUrl, response.clone()).catch(error => {
        console.warn('音声一覧のキャッシュ保存をスキップします', error);
      });
    } catch (error) {
      const cached=await this.cache?.match(this.manifestUrl).catch(()=>null);
      if(!cached || !await this.valid(await cached.clone().arrayBuffer(), this.manifestIdentity))
        throw Error('最新版の音声一覧を取得できません。通信を確認して再準備してください。');
      response=cached;
      this.offlineManifest=true;
    }
    const manifest = await response.json();
    const profileMatches = this.isA3
      ? manifest.profileId === A3_BANK_ID && manifest.entries?.length === A3_MANIFEST.entries
      : manifest.generationSeed === 1202 && manifest.entries?.length;
    if (manifest.schemaVersion !== 1 || !profileMatches) {
      throw Error('音声一覧の形式または固定seedが一致しません。');
    }
    this.byText = new Map();
    for (const entry of manifest.entries) {
      const text = normalizeVoiceText(entry.text);
      if (!text || !/^clips\/[a-f0-9]{24}\.m4a$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
        throw Error('音声一覧に不正な項目があります。');
      }
      if (this.byText.has(text)) throw Error('英文の音声対応が重複しています。');
      this.byText.set(text, entry);
    }
    if (!this.isA3) this.applyQwenExtensions(manifest);
    manifest.entries=[...this.byText.values()];
    manifest.totalBytes=manifest.entries.reduce((n,e)=>n+e.bytes,0);
    this.manifest = manifest;
    // Do not make the tutorial wait for the complete bank.
    return manifest;
  }

  applyQwenExtensions(manifest) {
    // Apply the separately approved extension after checking the historical bank.
    // Each replacement is allowed only against its exact superseded bytes.
    const fullLegacyProfile=manifest.entries.length===FREQUENCY_VOICE_PROFILE.legacyClipCount;
    if(fullLegacyProfile&&(manifest.modelRevision!==FREQUENCY_VOICE_PROFILE.modelRevision||manifest.referenceSha256!==FREQUENCY_VOICE_PROFILE.referenceSha256))throw Error('採用済み音声の固定モデルまたは参照音声が一致しません。');
    for(const entry of APPROVED_FREQUENCY_AUDIO){
      const current=this.byText.get(entry.text);
      if(current && current.sha256!==entry.supersedesSha256 && current.sha256!==entry.sha256)
        throw Error('承認済み音声の置き換え元が一致しません。');
      if(current || fullLegacyProfile)this.byText.set(entry.text,entry);
    }
    // Direction-specific English must never be available to routing unless the
    // complete verified batch is present. 0 entries is the approved neutral fallback.
    if(APPROVED_TEMPERATURE_AUDIO.length && !approvedTemperatureAudioComplete())
      throw Error('温度の新音声が全26件承認されていません。');
    for(const clip of fullLegacyProfile ? APPROVED_TEMPERATURE_AUDIO : []){
      if(this.byText.has(clip.text))throw Error('温度の録音英文が既存の承認済み音声と重複しています。');
      this.byText.set(clip.text,clip);
    }
  }

  // Playback and prefetch share the bytes, but prefetch must independently
  // know whether those bytes actually reached persistent storage.
  async clip(entry, options={}) {
    return (await this.clipResult(entry,options)).blob;
  }

  async clipResult(entry) {
    const url = new URL(entry.file, this.manifestUrl).href;
    if (this.inFlight.has(url)) return this.inFlight.get(url);
    const pending = this.loadClip(entry, url)
      .finally(() => this.inFlight.delete(url));
    this.inFlight.set(url, pending);
    return pending;
  }

  forgetMemory(url){
    const previous=this.memory.get(url);
    if(previous){this.memoryBytes-=previous.byteLength;this.memory.delete(url);}
  }

  rememberMemory(url,bytes){
    this.forgetMemory(url);
    const limit=8*1024*1024;
    if(bytes.byteLength>limit)return;
    this.memory.set(url,bytes);this.memoryBytes+=bytes.byteLength;
    while(this.memory.size>24||this.memoryBytes>limit)this.forgetMemory(this.memory.keys().next().value);
  }

  async loadClip(entry, url) {
    const result=(bytes,persisted,storageError=null)=>({blob:new Blob([bytes],{type:'audio/mp4'}),persisted,storageError});
    // Revalidate persisted bytes. An eviction or corruption discovered by
    // playback also invalidates the earlier prefetch completion claim.
    let cached=null;
    try{
      cached=await this.cache?.match(url);
      if(cached){
        const bytes=await cached.arrayBuffer();
        if(await this.valid(bytes,entry)){this.forgetMemory(url);return result(bytes,true);}
        await this.cache?.delete(url).catch(()=>{});
      }
    }catch{}
    if(this.prefetchVerifiedUrls.delete(url))this.prefetchComplete=false;
    let bytes=this.memory.get(url);
    if(bytes && !await this.valid(bytes,entry)){this.forgetMemory(url);bytes=null;}
    if(!bytes)bytes=await this.fetchVerifiedClip(entry,url);
    if(this.cache){
      try{
        await this.cache.put(url,new Response(bytes,{headers:{'Content-Type':'audio/mp4'}}));
        this.forgetMemory(url);
        return result(bytes,true);
      }catch(error){
        this.rememberMemory(url,bytes);
        console.warn('音声を保存できませんでした。今回の再生は続行します。',error);
        return result(bytes,false,String(error?.message||error));
      }
    }
    this.rememberMemory(url,bytes);
    return result(bytes,false,'CacheStorage unavailable');
  }

  /** Bounded retries for transient network failures and truncated/corrupted AAC. */
  async fetchVerifiedClip(entry, url) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      // Each clip is small; a stalled network request must not hang the
      // background voice preparation indefinitely.
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
      try {
        const response = await this.fetcher(url, {
          cache: 'no-store', ...(controller ? {signal: controller.signal} : {})
        });
        if (!response.ok) throw Error('HTTP ' + response.status);
        const bytes = await response.arrayBuffer();
        if (!await this.valid(bytes, entry)) throw Error('音声ファイルの検証に失敗しました（容量・SHA-256）');
        return bytes;
      } catch (error) {
        lastError = error;
        // Retry also covers a transient 404 during Pages deployment; keep
        // the failed file out of the verified audio cache.
        if (attempt < 2) await this.wait(300 * (attempt + 1));
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    throw Error('音声を取得できません（' + entry.file + '、' +
      String(lastError?.message || lastError) + '）。接続を確認して再試行してください。');
  }

  /** Background caching starts only after the tutorial becomes visible. */
  async prefetchAll(onStatus = () => {}) {
    await this.init();
    if (this.prefetchComplete) return;
    if (this.prefetchPromise) return this.prefetchPromise;
    if (!this.cache) {
      onStatus({stage: 'paused', message: '保存できない環境のため音声は再生時に取得します。'});
      return;
    }
    this.prefetchStorageFailed = false;
    this.prefetchLastError = null;
    this.prefetchLastFile = null;
    const entries = this.manifest.entries;
    let next = 0, completed = 0, failed = 0, bytes = 0;
    let consecutiveFailures = 0, paused = false;
    onStatus({stage: 'progress', completed, total: entries.length, bytes});
    this.prefetchPromise = Promise.all(
      Array.from({length: Math.min(2, entries.length)}, async () => {
        while (next < entries.length && !paused) {
          const entry = entries[next++];
          const url = new URL(entry.file, this.manifestUrl).href;
          try {
            // Successful files from this worker's prior pass need no repeat
            // fetch or SHA verification just because one other clip failed.
            const outcome=this.prefetchVerifiedUrls.has(url)
              ? {persisted:true} : await this.clipResult(entry);
            if (!outcome.persisted) {
              this.prefetchStorageFailed=true;
              this.prefetchLastError=outcome.storageError;
              this.prefetchLastFile=entry.file;
              failed++;
              paused = true;
            } else {
              completed++;
              bytes += entry.bytes;
              this.prefetchVerifiedUrls.add(url);
              consecutiveFailures = 0;
            }
          } catch (error) {
            failed++;
            consecutiveFailures++;
            this.prefetchLastError = String(error?.message || error);
            this.prefetchLastFile = entry.file;
            if (error?.name === 'QuotaExceededError' ||
                /quota|storage|容量/i.test(String(error?.message || '')) ||
                consecutiveFailures >= 3) paused = true;
          }
          if ((completed + failed) % 20 === 0 || next >= entries.length || paused) {
            onStatus({stage: 'progress', completed, failed, total: entries.length, bytes,
              lastFile:this.prefetchLastFile,reason:this.prefetchLastError});
          }
        }
      })
    ).then(() => {
      this.prefetchComplete = !paused && failed === 0;
      onStatus({stage: paused ? 'paused' : failed ? 'partial' : 'complete',
        completed, failed, total: entries.length, bytes,
        lastFile:this.prefetchLastFile,reason:this.prefetchLastError,
        message:this.prefetchStorageFailed
          ? '音声の保存に失敗しました。保存容量やプライベートモードの制限をご確認ください。'
          : failed ? '一部の音声が未取得です。次回の準備で取得済みデータを再利用し、再試行します。' : ''});
    }).finally(() => { this.prefetchPromise = null; });
    return this.prefetchPromise;
  }

  async valid(bytes, entry) {
    if (bytes.byteLength !== entry.bytes) return false;
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('') === entry.sha256;
  }

  async audioForExcerpt(text, excerptText) {
    await this.init();
    const fullText = normalizeVoiceText(text);
    const excerpt = normalizeVoiceText(excerptText);
    const full = this.byText.get(fullText);
    if (this.isA3 && full) {
      const second = a3TwoSentenceExcerpt(fullText);
      const playbackDurationMs = second?.text === excerpt ? second.durationMs
        : firstEnglishSentence(fullText) === excerpt ? full.firstSentenceEndMs : undefined;
      if (Number.isInteger(playbackDurationMs) && playbackDurationMs > 0) {
        return {blob: await this.clip(full), playbackDurationMs};
      }
    }
    return {blob: await this.audioFor(excerpt)};
  }

  async audioFor(text) {
    await this.init();
    const entry = this.byText.get(normalizeVoiceText(text));
    return entry ? this.clip(entry) : null;
  }
}
