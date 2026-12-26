// Matches a line to example lines by meaning, with a small sentence model (all-MiniLM-L6-v2) that runs on this computer.
import { sentences } from './text.js';
import { GREETINGS } from './engine.js';

export function makeTokenizer(vocabText) {
  const vocab = new Map(vocabText.split('\n').map((w, i) => [w.trim(), i]));
  const unk = vocab.get('[UNK]'), cls = vocab.get('[CLS]'), sep = vocab.get('[SEP]');
  return (text, max = 64) => {
    const ids = [cls];
    for (const word of text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+|[^\sa-z0-9]/g) || []) {
      const parts = []; let start = 0;
      while (start < word.length) {
        let end = word.length, id;
        while (end > start && (id = vocab.get((start ? '##' : '') + word.slice(start, end))) === undefined) end--;
        if (end === start) { parts.length = 0; parts.push(unk); break; }
        parts.push(id); start = end;
      }
      ids.push(...parts);
      if (ids.length >= max - 1) break;
    }
    return [...ids.slice(0, max - 1), sep];
  };
}

// `ort` is onnxruntime (web in the app, node in tests); `session` is the loaded model.
export function makeReader(ort, session, vocabText) {
  const tokenize = makeTokenizer(vocabText), vectors = new Map();
  async function embed(texts) {
    const rows = texts.map(t => tokenize(t)), n = rows.length, len = Math.max(...rows.map(r => r.length));
    const ids = new BigInt64Array(n * len), mask = new BigInt64Array(n * len), kinds = new BigInt64Array(n * len);
    rows.forEach((r, i) => r.forEach((id, j) => { ids[i * len + j] = BigInt(id); mask[i * len + j] = 1n; }));
    const tensor = d => new ort.Tensor('int64', d, [n, len]);
    const { last_hidden_state: h } = await session.run({ input_ids: tensor(ids), attention_mask: tensor(mask), token_type_ids: tensor(kinds) });
    const size = h.dims[2];
    return rows.map((r, i) => {
      const v = new Float32Array(size);
      for (let j = 0; j < r.length; j++) for (let k = 0; k < size; k++) v[k] += h.data[(i * len + j) * size + k];
      const norm = Math.hypot(...v) || 1;
      return v.map(x => x / norm);
    });
  }
  const reader = {
    // Reads every sentence and example once. After this, `score` is instant.
    async prepare(calls, rules, progress = () => {}) {
      const want = new Set();
      for (const c of calls) for (const t of c.turns) for (const s of sentences(t.text)) want.add(s);
      for (const r of rules) for (const list of [r.like, r.unlike, r.whenLike, r.whenUnlike, r.givenLike]) for (const e of list || []) for (const s of sentences(e)) want.add(s);
      for (const g of GREETINGS) for (const s of sentences(g)) want.add(s);
      // Sorting by length keeps short lines from being padded out to long ones.
      const todo = [...want].filter(s => !vectors.has(s)).sort((a, b) => a.length - b.length);
      for (let i = 0; i < todo.length; i += 24) {
        const batch = todo.slice(i, i + 24), out = await embed(batch);
        batch.forEach((s, j) => vectors.set(s, out[j]));
        progress(Math.min(1, (i + 24) / todo.length));
        await new Promise(r => setTimeout(r));
      }
    },
    // Closest example to a sentence: 1 is the same meaning, near 0 is unrelated.
    score(sentence, examples) {
      const a = vectors.get(sentence); let best = 0;
      if (a) for (const e of examples || []) for (const s of sentences(e)) {
        const b = vectors.get(s); if (!b) continue;
        let dot = 0; for (let k = 0; k < a.length; k++) dot += a[k] * b[k];
        if (dot > best) best = dot;
      }
      return best;
    },
  };
  return reader;
}
