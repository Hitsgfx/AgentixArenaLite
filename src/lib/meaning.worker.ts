/// <reference lib="webworker" />
// Turns short texts into meaning vectors with a small model that runs on this computer. Nothing is sent out.
import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
let model: Promise<any> | null = null;
onmessage = async (e: MessageEvent<{ id: number; texts: string[] }>) => {
  const { id, texts } = e.data;
  try {
    const f = await (model ??= pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8', device: 'wasm' }) as Promise<any>);
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 32) out.push(...(await f(texts.slice(i, i + 32), { pooling: 'mean', normalize: true })).tolist());
    postMessage({ id, vectors: out });
  } catch (err: any) { model = null; postMessage({ id, error: String(err?.message ?? err) }); }
};
