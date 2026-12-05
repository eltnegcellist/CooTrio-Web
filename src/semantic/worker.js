import {loadFrequencyClassifier,applyFrequencyClassifier} from '../frequency/classifier.js';
import {classifyTemperatureWithEncoder} from '../frequency/temperature-direction.js';
import {selectRuriCAxes, RURI_C_SOURCE} from '../interaction/ruri-routing.js';
let frequencyModel;
import { classifyEmbedding, decodeHead } from './core.js';
import { createRuriTokenizer } from './tokenize.js';
import { downloadSemanticAsset } from './download.js';
let session, tokenizer, ort, heads, config, manifest;
let initPromise;
const manifestURL = new URL('../semantic-assets-manifest.json', import.meta.url);
async function sha(buffer) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), x => x.toString(16).padStart(2, '0')).join(''); }
async function prepare() {
  if (session) return;
  const response = await fetch(manifestURL, { cache: 'no-store' });
  if (!response.ok) throw Error('テスト用のモデルデータが配置されていません。従来Liteで続けます。');
  manifest = await response.json();
  // CacheStorage is an optimization, not an inference prerequisite.
  let cache = null;
  try { cache = await globalThis.caches?.open(`mitsukotoba-semantic-${manifest.modelSha.slice(0, 16)}`); } catch {}
  let loaded = 0;
  const progress = (extra, message) => self.postMessage({ type: 'progress', loaded: loaded + extra, total: manifest.loadBytes, message });
  async function asset(file) {
    const meta = manifest.assets[file], url = new URL(meta.url, manifestURL).href;
    let buffer;
    // Preserve verified, already-downloaded Ruri weights across the move from
    // this app's own Pages origin to the standalone public model repository.
    // The manifest hash is unchanged; no second 68 MiB cache copy is needed.
    const legacyUrl = file === 'model.onnx'
      ? new URL('../semantic-assets/ruri70-int8-bd500193/model.onnx', manifestURL).href
      : null;
    try {
      const cached = await cache?.match(url) || (legacyUrl ? await cache?.match(legacyUrl) : null);
      if (cached) {
        buffer = await cached.arrayBuffer();
        if (buffer.byteLength !== meta.bytes || await sha(buffer) !== meta.sha256) {
          buffer = null;
          try { await cache.delete(url); } catch {}
          if (legacyUrl) { try { await cache.delete(legacyUrl); } catch {} }
        }
      }
    } catch { buffer = null; }
    if (!buffer) {
      buffer = await downloadSemanticAsset(url, meta.bytes, n => progress(n, '意味判定のデータを準備しています…'));
      if (buffer.byteLength !== meta.bytes || await sha(buffer) !== meta.sha256) throw Error('意味判定データを確認できませんでした。もう一度準備してください。');
      try { await cache?.put(url, new Response(buffer, { headers: { 'content-type': file.endsWith('.mjs') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } })); } catch {}
    }
    loaded += meta.bytes; progress(0, '意味判定のデータを準備しています…');
    return buffer;
  }
  // Verify/cache the runtime before importing; the service worker can serve these offline.
  for (const file of manifest.runtimeFiles) await asset(file);
  const runtime = await import(new URL(manifest.assets['runtime.mjs'].url, manifestURL).href);
  ort = runtime.ort;
  ort.env.wasm.wasmPaths = new URL(manifest.runtimeBase, manifestURL).href;
  ort.env.wasm.numThreads = 1;
  const tokenJSON = JSON.parse(new TextDecoder().decode(await asset('tokenizer.json')));
  const tokenConfig = JSON.parse(new TextDecoder().decode(await asset('tokenizer_config.json')));
  // Fast tokenizer.json is authoritative: do not apply slow Llama legacy preprocessing twice.
  tokenizer = createRuriTokenizer(runtime.Tokenizer, tokenJSON, tokenConfig);
  config = JSON.parse(new TextDecoder().decode(await asset('heads-config.json')));
  heads = {};
  for (const [name, head] of Object.entries(config.heads)) heads[name] = decodeHead(await asset(head.filename), head);
  // Experimental optional Interaction head: identical 384D embedding, no second ONNX run.
  const interactionClasses = ['affection','praise','achievement','effort','encouragement','invitation','start','finish','finish_check','care','inquiry','reassurance','repeat','pause','none'];
  heads.interaction = decodeHead(await asset('head-interaction.f32'), {
    name: 'interaction', classes: interactionClasses, filename: 'head-interaction.f32', shape: [15,385],
  });
  const model = await asset('model.onnx');
  progress(0, '意味判定モデルを開始しています…');
  session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}
// Own and dispose every tensor even if creation, run, or reading the output fails.
async function encode(ids) {
  let inputIds, attentionMask, outputs;
  try {
    inputIds = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    attentionMask = new ort.Tensor('int64', BigInt64Array.from(ids, () => 1n), [1, ids.length]);
    outputs = await session.run({input_ids:inputIds, attention_mask:attentionMask});
    return Array.from(outputs.sentence_embedding.data);
  } finally {
    // Independent disposal ensures one faulty tensor cannot prevent releasing the rest.
    for (const tensor of [...Object.values(outputs || {}), inputIds, attentionMask]) {
      try { tensor?.dispose(); } catch {}
    }
  }
}
async function handleMessage({ data }) {
  const { type, requestId } = data;
  try {
    if (type === 'init') {
      initPromise ||= prepare().then(async()=>{frequencyModel=await loadFrequencyClassifier('ruri');}).catch(error => { initPromise = null; throw error; });
      await initPromise;
      self.postMessage({ type: 'result', requestId, result: { provider: 'wasm', model: 'ruri70-int8-rowwise' } });
    } else if (type === 'predict') {
      await initPromise;
      if (!session || !frequencyModel) throw Error('意味判定の準備ができていません。');
      const start = performance.now();
      const ids = tokenizer(data.text);
      if (ids.length > config.max_length) {
        self.postMessage({ type: 'result', requestId, result: { unavailable: true, reason: 'too-long', message: '長い文章は従来Liteで判定しました。' } }); return;
      }
      const embedding = await encode(ids);
      const result = applyFrequencyClassifier(embedding,classifyEmbedding(embedding,heads,config.topic_thresholds),frequencyModel,'ja');
      // Reuse the same verified Ruri ONNX session to embed six cached prototypes
      // only when policy C selects the temperature Topic.
      if(selectRuriCAxes(result.topic,result.interaction).topic==='temperature'){
        const encodePrototype=async text=>{
          const tokenIds=tokenizer(text);
          if(!tokenIds.length||tokenIds.length>config.max_length)throw Error('Temperature prototype length invalid');
          return encode(tokenIds);
        };
        result.temperatureDirection=await classifyTemperatureWithEncoder(embedding,result,'ruri','ja',encodePrototype);
      }
      const diagnostics = data.diagnostics ? { tokenIds: ids, embedding } : {};
      self.postMessage({ type: 'result', requestId, result: { ...result, source: RURI_C_SOURCE, elapsedMs: performance.now() - start, ...diagnostics } });
    }
  } catch (error) { self.postMessage({ type: 'error', requestId, message: error.message || '意味判定でエラーが発生しました。' }); }
}
// The shared WASM session must not run two inferences concurrently. A rejected
// handler must not poison the next request; each request retains its own ID.
let queue = Promise.resolve();
self.onmessage = event => {
  queue = queue.then(() => handleMessage(event)).catch(() => {});
  return queue;
};
