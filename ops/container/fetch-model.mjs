// Build-time only: download the self-hosted search embedder (bge-small-en-v1.5, int8 ONNX) and
// verify every file against a pinned SHA-256, so the image contains exactly the reviewed bytes and
// prod never fetches from Hugging Face at runtime. Usage: node fetch-model.mjs <outDir>
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main/';
const FILES = [
  ['config.json', 'fa73f90bf92c8cace1fbcb709626306f2bdbc9ea3e5b5f94b440df9b6aa56350'],
  ['tokenizer.json', 'd241a60d5e8f04cc1b2b3e9ef7a4921b27bf526d9f6050ab90f9267a1f9e5c66'],
  ['tokenizer_config.json', '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3'],
  ['onnx/model_quantized.onnx', '6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4'],
];

const out = process.argv[2];
if (!out) { console.error('usage: fetch-model.mjs <outDir>'); process.exit(2); }
const root = path.join(out, 'Xenova', 'bge-small-en-v1.5');

for (const [file, sha] of FILES) {
  const res = await fetch(BASE + file, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== sha) throw new Error(`${file}: sha256 mismatch (got ${got})`);
  const dest = path.join(root, file);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`ok ${file} ${buf.length} bytes`);
}
