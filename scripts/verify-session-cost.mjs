// Offline cross-check: fold a real compressed DSH session log through the cost model
// and compare its token totals with an independent tokenUsage-style fold.
// usage: node scripts/verify-session-cost.mjs [path-to-session.v4.jsonl.zstd | workspace-dir | session-id]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import {
  CN_HOLIDAYS, createPriceBook, foldCostEvents, viewOfState,
  tokensFromUsage, usageOfEvent,
} from '../cost-model.js';

function decodeSession(file) {
  const raw = fs.readFileSync(file);
  if (raw.readUInt32LE(0) !== 0xFD2FB528) return raw.toString('utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
  const chunks = [];
  let offset = 0;
  while (offset < raw.length) {
    const start = offset;
    offset += 4;
    const descriptor = raw[offset]; offset += 1;
    const contentSizeFlag = descriptor >>> 6;
    const singleSegment = (descriptor & 0x20) !== 0;
    const checksum = (descriptor & 0x04) !== 0;
    const dictionaryFlag = descriptor & 0x03;
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag;
    const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag;
    offset += (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes;
    for (;;) {
      const blockHeader = raw.readUIntLE(offset, 3); offset += 3;
      const lastBlock = (blockHeader & 1) !== 0;
      const blockType = (blockHeader >>> 1) & 3;
      const blockSize = blockHeader >>> 3;
      offset += blockType === 1 ? 1 : blockSize;
      if (lastBlock) break;
    }
    if (checksum) offset += 4;
    chunks.push(zlib.zstdDecompressSync(raw.subarray(start, offset)));
  }
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse);
}

function latestSession() {
  const root = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'sessions');
  let best = null;
  for (const workspace of fs.readdirSync(root)) {
    const dir = path.join(root, workspace);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const session of fs.readdirSync(dir)) {
      const file = path.join(dir, session, 'session.v4.jsonl.zstd');
      if (!fs.existsSync(file)) continue;
      const mtime = fs.statSync(file).mtimeMs;
      if (best === null || mtime > best.mtime) best = { file, mtime };
    }
  }
  return best?.file;
}

function resolveInput(input) {
  if (input && fs.existsSync(input) && fs.statSync(input).isFile()) return input;
  if (input && fs.existsSync(input) && fs.statSync(input).isDirectory()) {
    const candidates = [];
    const visit = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(full);
        else if (entry.name === 'session.v4.jsonl.zstd') candidates.push(full);
      }
    };
    visit(input);
    candidates.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (candidates[0]) return candidates[0];
  }
  if (input) {
    const root = path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'sessions');
    for (const workspace of fs.readdirSync(root)) {
      const candidate = path.join(root, workspace, input, 'session.v4.jsonl.zstd');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return latestSession();
}

function independentTokenFold(events) {
  const zero = () => ({ uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  let totals = zero();
  let last = null;
  const add = (a, b, sign = 1) => ({
    uncachedInputTokens: a.uncachedInputTokens + sign * b.uncachedInputTokens,
    outputTokens: a.outputTokens + sign * b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + sign * b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + sign * b.cacheWriteTokens,
  });
  const same = (a, b) => a && a.uncachedInputTokens === b.uncachedInputTokens && a.outputTokens === b.outputTokens
    && a.cacheReadTokens === b.cacheReadTokens && a.cacheWriteTokens === b.cacheWriteTokens;
  for (const event of events) {
    if (event.type === 'llm/retry-started') {
      if (last && last.turn === event.data.turn && last.step === event.data.step) last = null;
      continue;
    }
    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') continue;
    const usage = usageOfEvent(event);
    if (!usage) continue;
    const tokens = tokensFromUsage(usage);
    const buckets = {
      uncachedInputTokens: tokens.cacheMiss, outputTokens: tokens.output,
      cacheReadTokens: tokens.cacheHit, cacheWriteTokens: tokens.cacheWrite,
    };
    const previous = last && last.turn === event.data.turn && last.step === event.data.step ? last.buckets : null;
    if (previous && same(previous, buckets)) continue;
    if (previous) totals = add(totals, previous, -1);
    totals = add(totals, buckets);
    last = { turn: event.data.turn, step: event.data.step, buckets };
  }
  return totals;
}

const input = process.argv[2];
const file = resolveInput(input);
if (!file) throw new Error('no session log found');
const events = decodeSession(file);
const view = viewOfState(foldCostEvents(events, createPriceBook(), CN_HOLIDAYS));
const tokenFold = independentTokenFold(events);
const buckets = view.pricedTokens;
const visible = {
  uncachedInputTokens: buckets.cacheMiss + view.unpricedTokens.cacheMiss,
  outputTokens: buckets.output + view.unpricedTokens.output,
  cacheReadTokens: buckets.cacheHit + view.unpricedTokens.cacheHit,
  cacheWriteTokens: buckets.cacheWrite + view.unpricedTokens.cacheWrite,
};
console.log('session:', file);
console.log('events:', events.length);
console.log('tokenUsage totals (independent fold):', tokenFold);
console.log('cost-model token totals:', visible);
console.log('totals match:', JSON.stringify(tokenFold) === JSON.stringify(visible));
console.log('priced requests:', view.pricedRequests, 'unpriced requests:', view.unpricedRequests);
console.log('cost CNY:', (view.costNano / 1e9).toFixed(6), 'nano:', view.costNano);
console.log('cost by bucket (CNY):', Object.fromEntries(Object.entries(view.costByBucket).map(([k, v]) => [k, (v / 1e9).toFixed(6)])));
console.log('models:', JSON.stringify(view.models, null, 2));
if (process.argv.includes('--json')) console.log(JSON.stringify(view));
if (JSON.stringify(tokenFold) !== JSON.stringify(visible)) process.exitCode = 1;
