import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CN_HOLIDAYS,
  createHolidaySet,
  createPriceBook,
  foldCostEvent,
  foldCostEvents,
  initialCostState,
  isCostState,
  isCostView,
  isPeakTime,
  normalizePriceRule,
  viewOfState,
} from '../cost-model.js';

const beijing = (text) => Date.parse(text + '+08:00');
const usage = (inputTokens, cacheReadTokens, outputTokens, cacheWriteTokens = 0) => ({
  inputTokens, cacheReadTokens, outputTokens, cacheWriteTokens, totalTokens: inputTokens + cacheReadTokens + outputTokens + cacheWriteTokens,
});
const header = (provider, model) => ({
  type: 'request/header', time: 0, data: { header: { config: { provider, model } } },
});
const stepStart = (turn, step, time) => ({ type: 'step/start', time, data: { turn, step } });
const message = (turn, step, time, sample) => ({
  type: 'assistant/message', time, data: { turn, step, usage: sample },
});
const attempt = (turn, step, time, sample) => ({
  type: 'assistant/attempt', time, data: { turn, step, stream: [{ type: 'chunk', chunk: { type: 'usage', usage: sample } }] },
});
const retryStarted = (turn, step, time = 0) => ({ type: 'llm/retry-started', time, data: { turn, step } });
const flash = 'deepseek-account';
const OFF_PEAK = beijing('2026-12-14T21:00:00');
const PEAK = beijing('2026-12-14T10:00:00');

test('peak window: Beijing weekdays, breaks, weekends, official holidays', () => {
  assert.equal(isPeakTime(beijing('2026-12-14T09:00:00'), CN_HOLIDAYS), true);
  assert.equal(isPeakTime(beijing('2026-12-14T11:59:59'), CN_HOLIDAYS), true);
  assert.equal(isPeakTime(beijing('2026-12-14T12:00:00'), CN_HOLIDAYS), false);
  assert.equal(isPeakTime(beijing('2026-12-14T14:00:00'), CN_HOLIDAYS), true);
  assert.equal(isPeakTime(beijing('2026-12-14T17:59:59'), CN_HOLIDAYS), true);
  assert.equal(isPeakTime(beijing('2026-12-14T18:00:00'), CN_HOLIDAYS), false);
  assert.equal(isPeakTime(beijing('2026-12-14T21:00:00'), CN_HOLIDAYS), false);
  assert.equal(isPeakTime(beijing('2026-12-19T10:00:00'), CN_HOLIDAYS), false, 'Saturday');
  assert.equal(isPeakTime(beijing('2026-10-01T10:00:00'), CN_HOLIDAYS), false, 'National Day');
  assert.equal(isPeakTime(beijing('2027-01-01T10:00:00'), CN_HOLIDAYS), false, 'New Year 2027');
  assert.equal(isPeakTime(beijing('2026-12-15T10:00:00'), createHolidaySet(['2026-12-15'])), false);
  assert.equal(isPeakTime(undefined, CN_HOLIDAYS), true, 'unknown time falls back to peak');
});

test('deepseek-flash off-peak and peak prices are exact', () => {
  const offBook = createPriceBook();
  let state = foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, OFF_PEAK),
    message(1, 1, OFF_PEAK + 1000, usage(1000, 9000, 1000)),
  ], offBook, CN_HOLIDAYS);
  const off = viewOfState(state);
  assert.equal(off.costNano, 1_000_000 + 180_000 + 4_000_000);
  assert.equal(off.costByBucket.cacheMiss, 1_000_000);
  assert.equal(off.costByBucket.cacheHit, 180_000);
  assert.equal(off.costByBucket.output, 4_000_000);
  assert.equal(off.costByBucket.cacheWrite, 0);
  assert.equal(off.pricedRequests, 1);
  assert.equal(off.pricedTokens.cacheMiss, 1000);
  assert.equal(off.pricedTokens.cacheHit, 9000);
  assert.deepEqual(off.models.map((m) => [m.provider, m.model, m.priced, m.costNano]), [
    [flash, 'deepseek-flash', true, 5_180_000],
  ]);

  const peak = viewOfState(foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, PEAK),
    message(1, 1, PEAK + 1000, usage(1000, 9000, 1000)),
  ], offBook, CN_HOLIDAYS));
  assert.equal(peak.costNano, off.costNano * 2);

  // The step start, not the settlement time, picks the window.
  const startedOff = viewOfState(foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, beijing('2026-12-14T08:59:59')),
    message(1, 1, beijing('2026-12-14T09:00:05'), usage(1000, 0, 1000)),
  ], offBook, CN_HOLIDAYS));
  assert.equal(startedOff.costNano, 1_000_000 + 4_000_000);
});

test('deepseek-v4-pro prices and legacy Flash aliases', () => {
  const book = createPriceBook();
  for (const model of ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']) {
    const view = viewOfState(foldCostEvents([
      header('deepseek-official', model), stepStart(1, 1, OFF_PEAK),
      message(1, 1, OFF_PEAK + 1, usage(1_000_000, 0, 0)),
    ], book, CN_HOLIDAYS));
    assert.equal(view.costNano, 1_000_000_000, `${model} uses the Flash price`);
  }
  const pro = viewOfState(foldCostEvents([
    header(flash, 'deepseek-v4-pro'), stepStart(1, 1, PEAK),
    message(1, 1, PEAK + 1, usage(1_000_000, 1_000_000, 1_000_000)),
  ], book, CN_HOLIDAYS));
  assert.equal(pro.costNano, 9_000_000_000 + 300_000_000 + 27_000_000_000);
});

test('a later sample in the same step replaces the earlier sample', () => {
  const book = createPriceBook();
  let state = foldCostEvents([header(flash, 'deepseek-flash'), stepStart(1, 1, OFF_PEAK)], book, CN_HOLIDAYS);
  state = foldCostEvent(state, message(1, 1, OFF_PEAK + 1, usage(100, 200, 300)), book, CN_HOLIDAYS);
  const first = viewOfState(state);
  assert.equal(first.pricedRequests, 1);
  state = foldCostEvent(state, message(1, 1, OFF_PEAK + 2, usage(100, 200, 300)), book, CN_HOLIDAYS);
  assert.equal(viewOfState(state).costNano, first.costNano, 'identical replacement is a no-op');
  state = foldCostEvent(state, message(1, 1, OFF_PEAK + 3, usage(100, 400, 300)), book, CN_HOLIDAYS);
  const replaced = viewOfState(state);
  assert.equal(replaced.pricedRequests, 1);
  assert.equal(replaced.pricedTokens.cacheHit, 400);
  assert.equal(replaced.costNano, 100_000 + 400 * 20 + 1_200_000);
  assert.equal(state.models.length, 1);
  assert.equal(state.models[0].requests, 1);
});

test('retry-started closes the replacement slot so a retried attempt adds', () => {
  const book = createPriceBook();
  const a = usage(100, 200, 300);
  const b = usage(400, 500, 600);
  const state = foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, OFF_PEAK),
    attempt(1, 1, OFF_PEAK + 1, a),
    retryStarted(1, 1),
    message(1, 1, OFF_PEAK + 2, b),
  ], book, CN_HOLIDAYS);
  const view = viewOfState(state);
  assert.equal(view.pricedRequests, 2);
  assert.equal(view.pricedTokens.cacheMiss, 500);
  assert.equal(view.pricedTokens.cacheHit, 700);
  assert.equal(view.pricedTokens.output, 900);
  assert.equal(view.costNano, (500 * 1000) + (700 * 20) + (900 * 4000));
  assert.equal(view.models[0].requests, 2);
});

test('a retry uses its retry-started time for peak/off-peak pricing', () => {
  const book = createPriceBook();
  const beforeNine = beijing('2026-12-14T08:59:59');
  const afterNine = beijing('2026-12-14T09:00:00.500');
  const view = viewOfState(foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, beforeNine),
    attempt(1, 1, beforeNine + 100, usage(1000, 0, 0)),
    retryStarted(1, 1, afterNine),
    message(1, 1, afterNine + 500, usage(1000, 0, 0)),
  ], book, CN_HOLIDAYS));
  // First attempt: off-peak ¥1/M. Retry: peak ¥2/M.
  assert.equal(view.costNano, 1_000_000 + 2_000_000);
  assert.equal(view.pricedRequests, 2);
  assert.equal(view.costByBucket.cacheMiss, 3_000_000);
});

test('a model switch keeps a per-model breakdown and a full total', () => {
  const book = createPriceBook();
  const state = foldCostEvents([
    header(flash, 'deepseek-flash'),
    stepStart(1, 1, OFF_PEAK),
    message(1, 1, OFF_PEAK + 1, usage(1000, 0, 1000)),
    stepStart(1, 2, OFF_PEAK),
    message(1, 2, OFF_PEAK + 2, usage(1000, 0, 1000)),
    header(flash, 'deepseek-v4-pro'),
    stepStart(1, 3, OFF_PEAK),
    message(1, 3, OFF_PEAK + 3, usage(1000, 0, 1000)),
  ], book, CN_HOLIDAYS);
  const view = viewOfState(state);
  assert.equal(view.models.length, 2);
  assert.equal(view.models[0].model, 'deepseek-flash');
  assert.equal(view.models[0].requests, 2);
  assert.equal(view.models[0].costNano, 2 * (1_000_000 + 4_000_000));
  assert.equal(view.models[1].model, 'deepseek-v4-pro');
  assert.equal(view.models[1].costNano, 4_500_000 + 13_500_000);
  assert.equal(view.costNano, view.models.reduce((sum, m) => sum + m.costNano, 0));
  assert.equal(view.pricedRequests, 3);
});

test('unknown models are reported as unpriced until an override exists', () => {
  const route = 'example-provider';
  const model = 'Some-Other-Model';
  const events = [
    header(route, model),
    stepStart(1, 1, OFF_PEAK),
    message(1, 1, OFF_PEAK + 1, usage(1000, 2000, 3000)),
  ];
  const unpriced = viewOfState(foldCostEvents(events, createPriceBook(), CN_HOLIDAYS));
  assert.equal(unpriced.costNano, 0);
  assert.equal(unpriced.pricedRequests, 0);
  assert.equal(unpriced.unpricedRequests, 1);
  assert.equal(unpriced.unpricedTokens.cacheMiss, 1000);
  assert.equal(unpriced.models[0].priced, false);

  const override = normalizePriceRule({ cacheHit: 0.024, cacheMiss: 1.2, output: 4.8 });
  assert.deepEqual(override.offPeak, { cacheHit: 0.024, cacheMiss: 1.2, cacheWrite: 1.2, output: 4.8 });
  const book = createPriceBook({ [`${route}/${model}`]: { cacheHit: 0.024, cacheMiss: 1.2, output: 4.8 } });
  const priced = viewOfState(foldCostEvents(events, book, CN_HOLIDAYS));
  assert.equal(priced.costNano, Math.round(1000 * 1.2 * 1000 + 2000 * 0.024 * 1000 + 3000 * 4.8 * 1000));
  assert.equal(priced.unpricedRequests, 0);
  assert.equal(priced.models[0].priced, true);

  const splitBook = createPriceBook({
    [model]: { peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 }, offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 } },
  });
  const peakState = foldCostEvents([
    header(route, model), stepStart(1, 1, PEAK), message(1, 1, PEAK + 1, usage(1000, 0, 1000)),
  ], splitBook, CN_HOLIDAYS);
  assert.equal(viewOfState(peakState).costNano, 2_000_000 + 8_000_000);
});

test('state and view validators accept folded values and reject corruption', () => {
  const state = foldCostEvents([
    header(flash, 'deepseek-flash'), stepStart(1, 1, OFF_PEAK),
    message(1, 1, OFF_PEAK + 1, usage(1000, 2000, 3000)),
  ], createPriceBook(), CN_HOLIDAYS);
  const view = viewOfState(state);
  assert.equal(isCostState(state), true);
  assert.equal(isCostView(view), true);
  assert.equal(isCostState({ ...state, models: [{ ...state.models[0], costNano: -1 }] }), false);
  assert.equal(isCostView({ ...view, costByBucket: { ...view.costByBucket, output: 1.5 } }), false);
  assert.equal(isCostView({ ...view, pricedTokens: null }), false);
  const jsonRoundTrip = JSON.parse(JSON.stringify(state));
  assert.equal(isCostState(jsonRoundTrip), true);
  assert.deepEqual(viewOfState(jsonRoundTrip), view);
});

test('cache writes are priced like cache misses by default', () => {
  const book = createPriceBook({ 'custom/model': { cacheHit: 0.02, cacheMiss: 1, output: 4 } });
  const view = viewOfState(foldCostEvents([
    header('custom', 'model'), stepStart(1, 1, OFF_PEAK),
    message(1, 1, OFF_PEAK + 1, usage(0, 0, 0, 1000)),
  ], book, CN_HOLIDAYS));
  assert.equal(view.costNano, 1_000_000);
  assert.equal(view.costByBucket.cacheWrite, 1_000_000);
});

test('a zero sample replaces the earlier sample in the same attempt', () => {
  const book = createPriceBook();
  const state = foldCostEvents([
    header(flash, 'deepseek-flash'), stepStart(1, 1, OFF_PEAK),
    attempt(1, 1, OFF_PEAK + 1, usage(100, 200, 300)),
    message(1, 1, OFF_PEAK + 2, usage(0, 0, 0)),
  ], book, CN_HOLIDAYS);
  const view = viewOfState(state);
  assert.equal(view.costNano, 0);
  assert.deepEqual(view.pricedTokens, { cacheMiss: 0, cacheHit: 0, cacheWrite: 0, output: 0 });
  assert.equal(view.pricedRequests, 1);
});

test('initial state has an empty, valid view', () => {
  const state = initialCostState();
  assert.equal(isCostState(state), true);
  const view = viewOfState(state);
  assert.equal(isCostView(view), true);
  assert.equal(view.costNano, 0);
  assert.deepEqual(view.models, []);
  assert.equal(view.pricedRequests + view.unpricedRequests, 0);
});
