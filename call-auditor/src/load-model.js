// Loads the sentence model once and keeps it in the browser's cache, so later visits start quickly.
import { makeReader } from './meaning.js';
const at = p => new URL(`../model/${p}`, import.meta.url).href;
const CACHE = 'call-auditor-model-1';

async function fetchBytes(name, progress) {
  const url = at(name), cache = await self.caches?.open(CACHE).catch(() => null);
  const kept = await cache?.match(url);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const parts = []; let size = 0;
  for (const body = res.body.getReader(); ;) {
    const { done, value } = await body.read();
    if (done) break;
    parts.push(value); size += value.length; progress(size);
  }
  const bytes = new Uint8Array(size); let i = 0;
  for (const p of parts) { bytes.set(p, i); i += p.length; }
  await cache?.put(url, new Response(bytes)).catch(() => {});
  return bytes;
}

const TOTAL = 38e6; // model plus runtime, in bytes
export async function loadReader(progress) {
  const got = {}, note = name => n => { got[name] = n; progress(Math.min(0.99, Object.values(got).reduce((a, b) => a + b, 0) / TOTAL)); };
  const [ort, model, wasm, vocab] = await Promise.all([
    import(at('ort.wasm.min.mjs')),
    fetchBytes('minilm-int8.onnx', note('model')),
    fetchBytes('ort-wasm-simd-threaded.wasm', note('wasm')),
    fetchBytes('vocab.txt', note('vocab')),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.wasmPaths = { mjs: at('ort-wasm-simd-threaded.mjs') };
  return makeReader(ort, await ort.InferenceSession.create(model), new TextDecoder().decode(vocab));
}
