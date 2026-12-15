/**
 * Pure conversation-cost model for DeepSeek Harness.
 *
 * The fold mirrors the built-in `tokenUsage` projection (same events, same
 * replace/retry semantics) and assigns each usage sample the list price of the
 * route that produced it. Money is stored as integer nano-CNY (1 CNY = 1e9
 * units) so no floating-point drift accumulates over a long conversation.
 *
 * Pricing source (read 2026-12-14):
 * https://api-docs.deepseek.com/zh-cn/quick_start/pricing
 * Official CNY list prices per 1M tokens. Off-peak is half of the peak price;
 * peak is Mon-Fri 09:00-12:00 and 14:00-18:00 Beijing time, excluding Chinese
 * statutory holidays; all other time is off-peak.
 */

export const PRICE_BOOK_AS_OF = '2026-12-14';
export const CURRENCY = 'CNY';

/** Official DeepSeek CNY list prices, per 1M tokens. */
const FLASH_OFF = Object.freeze({ cacheHit: 0.02, cacheMiss: 1, cacheWrite: 1, output: 4 });
const FLASH_PEAK = Object.freeze({ cacheHit: 0.04, cacheMiss: 2, cacheWrite: 2, output: 8 });
const PRO_OFF = Object.freeze({ cacheHit: 0.15, cacheMiss: 4.5, cacheWrite: 4.5, output: 13.5 });
const PRO_PEAK = Object.freeze({ cacheHit: 0.30, cacheMiss: 9, cacheWrite: 9, output: 27 });

const FLASH_MODELS = ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'];
const PRO_MODELS = ['deepseek-v4-pro'];
const OFFICIAL_PROVIDERS = ['deepseek-account', 'deepseek-official'];

/** Built-in DeepSeek price rules keyed by `provider/model`. */
export const BUILTIN_PRICE_RULES = (() => {
  const rules = {};
  for (const provider of OFFICIAL_PROVIDERS) {
    for (const model of FLASH_MODELS) rules[`${provider}/${model}`] = { peak: FLASH_PEAK, offPeak: FLASH_OFF };
    for (const model of PRO_MODELS) rules[`${provider}/${model}`] = { peak: PRO_PEAK, offPeak: PRO_OFF };
  }
  return Object.freeze(rules);
})();

/**
 * Weekday dates covered by China's official 2026 and 2027 holiday schedules
 * (weekends are already off-peak and need no entry). Source: State Council
 * notices 国办发明电〔2025〕7号 and 国办发明电〔2026〕10号.
 */
export const CN_HOLIDAYS = new Set([
  // 2026
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027
  '2027-01-01',
  '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
  '2027-04-05',
  '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
]);

export function zeroTokens() {
  return { cacheMiss: 0, cacheHit: 0, cacheWrite: 0, output: 0 };
}

export function zeroCosts() {
  return { cacheMiss: 0, cacheHit: 0, cacheWrite: 0, output: 0 };
}

function tokensEqual(a, b) {
  return a.cacheMiss === b.cacheMiss && a.cacheHit === b.cacheHit
    && a.cacheWrite === b.cacheWrite && a.output === b.output;
}

function addTokens(a, b) {
  return {
    cacheMiss: a.cacheMiss + b.cacheMiss,
    cacheHit: a.cacheHit + b.cacheHit,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}

function subTokens(a, b) {
  return {
    cacheMiss: a.cacheMiss - b.cacheMiss,
    cacheHit: a.cacheHit - b.cacheHit,
    cacheWrite: a.cacheWrite - b.cacheWrite,
    output: a.output - b.output,
  };
}

/** Build the holiday set used for peak-time classification. */
export function createHolidaySet(extra) {
  const holidays = new Set(CN_HOLIDAYS);
  if (Array.isArray(extra)) {
    for (const value of extra) {
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) holidays.add(value);
    }
  }
  return holidays;
}

function nonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Normalize one flat CNY-per-1M-token rate object. */
export function normalizeRates(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cacheHit = nonNegativeNumber(raw.cacheHit);
  const cacheMiss = nonNegativeNumber(raw.cacheMiss);
  const output = nonNegativeNumber(raw.output);
  if (cacheHit === null || cacheMiss === null || output === null) return null;
  const cacheWrite = raw.cacheWrite === undefined ? cacheMiss : nonNegativeNumber(raw.cacheWrite);
  if (cacheWrite === null) return null;
  return { cacheHit, cacheMiss, cacheWrite, output };
}

/** Normalize one override that may carry flat rates or explicit peak/offPeak rates. */
export function normalizePriceRule(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const flat = normalizeRates(raw);
  const peak = raw.peak === undefined ? flat : normalizeRates(raw.peak);
  const offPeak = raw.offPeak === undefined ? flat : normalizeRates(raw.offPeak);
  if (peak === null || offPeak === null) return null;
  return { peak, offPeak };
}

/**
 * Build the active price book. Keys may be `provider/model` or a bare model
 * id. Overrides win over built-in DeepSeek list prices.
 */
export function createPriceBook(overrides) {
  const book = { ...BUILTIN_PRICE_RULES };
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
    for (const [key, raw] of Object.entries(overrides)) {
      if (typeof key !== 'string' || key.length === 0) continue;
      const rule = normalizePriceRule(raw);
      if (rule !== null) book[key] = rule;
    }
  }
  return book;
}

/** Resolve the price rule for a route: route-specific override first, then bare model, then built-in. */
export function findPriceRule(book, provider, model) {
  if (typeof model !== 'string' || model.length === 0) return null;
  if (typeof provider === 'string' && provider.length > 0) {
    const specific = book[`${provider}/${model}`];
    if (specific !== undefined) return specific;
  }
  return book[model] ?? null;
}

/**
 * Whether a request started at `time` (epoch ms) is in DeepSeek's peak window.
 * Unknown times fall back to peak pricing rather than silently underestimating.
 */
export function isPeakTime(time, holidays = CN_HOLIDAYS) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return true;
  const beijing = new Date(time + 8 * 60 * 60 * 1000);
  const weekday = beijing.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const date = beijing.toISOString().slice(0, 10);
  if (holidays.has(date)) return false;
  const hour = beijing.getUTCHours();
  return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
}

/** CNY per token × 1e9 (nano-CNY per token) for a rate given per 1M tokens. */
function nanoPerToken(ratePerMillion) {
  return ratePerMillion * 1000;
}

/** Per-bucket cost in integer nano-CNY for one usage sample under one flat rate. */
export function costBreakdownForTokens(tokens, rates) {
  return {
    cacheMiss: Math.round(tokens.cacheMiss * nanoPerToken(rates.cacheMiss)),
    cacheHit: Math.round(tokens.cacheHit * nanoPerToken(rates.cacheHit)),
    cacheWrite: Math.round(tokens.cacheWrite * nanoPerToken(rates.cacheWrite ?? rates.cacheMiss)),
    output: Math.round(tokens.output * nanoPerToken(rates.output)),
  };
}

function sumCosts(costs) {
  return costs.cacheMiss + costs.cacheHit + costs.cacheWrite + costs.output;
}

/** Cost in integer nano-CNY for one usage sample under one flat rate. */
export function costForTokens(tokens, rates) {
  return sumCosts(costBreakdownForTokens(tokens, rates));
}

/** Convert one provider usage object into disjoint token buckets. */
export function tokensFromUsage(usage) {
  const count = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
  return {
    cacheMiss: count(usage.inputTokens),
    cacheHit: count(usage.cacheReadTokens),
    cacheWrite: count(usage.cacheWriteTokens),
    output: count(usage.outputTokens),
  };
}

function lastStreamUsage(stream) {
  if (!Array.isArray(stream)) return null;
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const record = stream[index];
    if (record && record.type === 'chunk' && record.chunk && record.chunk.type === 'usage') {
      const usage = record.chunk.usage;
      if (usage && typeof usage === 'object') return usage;
    }
  }
  return null;
}

/**
 * Provider-reported usage of one usage-bearing event. This mirrors the
 * built-in tokenUsage projection: assistant/message prefers data.usage and
 * falls back to the durable stream; assistant/attempt reads the stream only.
 */
export function usageOfEvent(event) {
  if (!event || typeof event !== 'object') return null;
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return null;
  const data = event.data;
  if (!data || typeof data !== 'object') return null;
  if (event.type === 'assistant/message' && data.usage && typeof data.usage === 'object') return data.usage;
  return lastStreamUsage(data.stream);
}

/** The provider/model route a header or context event declares, if any. */
export function routeOfEvent(event) {
  if (!event || typeof event !== 'object') return null;
  let config = null;
  if (event.type === 'request/header') config = event.data?.header?.config;
  else if (event.type === 'request/context') config = event.data;
  if (!config || typeof config !== 'object') return null;
  if (typeof config.provider !== 'string' || typeof config.model !== 'string') return null;
  if (config.provider.length === 0 || config.model.length === 0) return null;
  return { provider: config.provider, model: config.model };
}

export function initialCostState() {
  return {
    route: null,
    stepStart: null,
    attemptStart: null,
    last: null,
    models: [],
  };
}

function findModelIndex(models, provider, model) {
  return models.findIndex((entry) => entry.provider === provider && entry.model === model);
}

function addContribution(entry, priced, costNano, bucketCosts, tokens) {
  return {
    ...entry,
    costNano: entry.costNano + (priced ? costNano : 0),
    costByBucket: {
      cacheMiss: entry.costByBucket.cacheMiss + (priced ? bucketCosts.cacheMiss : 0),
      cacheHit: entry.costByBucket.cacheHit + (priced ? bucketCosts.cacheHit : 0),
      cacheWrite: entry.costByBucket.cacheWrite + (priced ? bucketCosts.cacheWrite : 0),
      output: entry.costByBucket.output + (priced ? bucketCosts.output : 0),
    },
    tokens: addTokens(entry.tokens, tokens),
    requests: entry.requests + 1,
  };
}

function subtractContribution(entry, contribution) {
  return {
    ...entry,
    costNano: entry.costNano - (contribution.priced ? contribution.costNano : 0),
    costByBucket: {
      cacheMiss: entry.costByBucket.cacheMiss - (contribution.priced ? contribution.costByBucket.cacheMiss : 0),
      cacheHit: entry.costByBucket.cacheHit - (contribution.priced ? contribution.costByBucket.cacheHit : 0),
      cacheWrite: entry.costByBucket.cacheWrite - (contribution.priced ? contribution.costByBucket.cacheWrite : 0),
      output: entry.costByBucket.output - (contribution.priced ? contribution.costByBucket.output : 0),
    },
    tokens: subTokens(entry.tokens, contribution.tokens),
    requests: entry.requests - 1,
  };
}

/**
 * Pure transition of the conversation-cost projection.
 * @param {object} state - previous state.
 * @param {object} event - committed session event.
 * @param {object} book - active price book.
 * @param {Set<string>} holidays - Beijing-date holiday set.
 * @returns {object} the next state (the same reference when nothing changed).
 */
export function foldCostEvent(state, event, book, holidays) {
  if (!event || typeof event !== 'object') return state;
  const type = event.type;

  if (type === 'request/header' || type === 'request/context') {
    const route = routeOfEvent(event);
    if (route === null) return state;
    if (state.route !== null && state.route.provider === route.provider && state.route.model === route.model) return state;
    return { ...state, route };
  }

  if (type === 'step/start') {
    const data = event.data;
    if (!data || typeof data.turn !== 'number' || typeof data.step !== 'number') return state;
    const time = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null;
    const prev = state.stepStart;
    const started = { turn: data.turn, step: data.step, time };
    if (prev !== null && prev.turn === data.turn && prev.step === data.step && prev.time === time
      && state.attemptStart !== null && state.attemptStart.turn === data.turn
      && state.attemptStart.step === data.step && state.attemptStart.time === time) return state;
    return { ...state, stepStart: started, attemptStart: started };
  }

  if (type === 'llm/retry-started') {
    const data = event.data;
    if (!data || typeof data.turn !== 'number' || typeof data.step !== 'number') return state;
    let next = state;
    const time = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null;
    const inStep = state.stepStart !== null && state.stepStart.turn === data.turn && state.stepStart.step === data.step;
    if (time !== null && inStep && (state.attemptStart === null
      || state.attemptStart.turn !== data.turn || state.attemptStart.step !== data.step
      || state.attemptStart.time !== time)) {
      // A retry is a new request attempt; use its recorded start time for the
      // peak/off-peak choice instead of the original step's start time.
      next = { ...next, attemptStart: { turn: data.turn, step: data.step, time } };
    }
    if (state.last !== null && state.last.turn === data.turn && state.last.step === data.step) {
      next = { ...next, last: null };
    }
    return next;
  }

  const usage = usageOfEvent(event);
  if (usage === null) return state;

  const data = event.data;
  if (typeof data.turn !== 'number' || typeof data.step !== 'number') return state;
  const { turn, step } = data;
  const route = state.route;
  const provider = route === null ? '(unknown)' : route.provider;
  const model = route === null ? '(unknown)' : route.model;

  const tokens = tokensFromUsage(usage);

  const rule = route === null ? null : findPriceRule(book, provider, model);
  const priced = rule !== null;
  let bucketCosts = zeroCosts();
  if (rule !== null) {
    const startedAt = state.attemptStart !== null && state.attemptStart.turn === turn && state.attemptStart.step === step
      ? state.attemptStart.time
      : state.stepStart !== null && state.stepStart.turn === turn && state.stepStart.step === step
        ? state.stepStart.time
        : event.time;
    const rates = isPeakTime(startedAt, holidays) ? rule.peak : rule.offPeak;
    bucketCosts = costBreakdownForTokens(tokens, rates);
  }
  const costNano = sumCosts(bucketCosts);

  const previous = state.last;
  const sameAttempt = previous !== null && previous.turn === turn && previous.step === step;
  const existingIndex = findModelIndex(state.models, provider, model);
  const modelIndex = existingIndex === -1 ? state.models.length : existingIndex;
  if (sameAttempt && previous.modelIndex === modelIndex && previous.priced === priced
    && previous.costNano === costNano && tokensEqual(previous.tokens, tokens)
    && previous.costByBucket.cacheMiss === bucketCosts.cacheMiss
    && previous.costByBucket.cacheHit === bucketCosts.cacheHit
    && previous.costByBucket.cacheWrite === bucketCosts.cacheWrite
    && previous.costByBucket.output === bucketCosts.output) {
    return state;
  }

  let models = state.models;
  if (existingIndex === -1) {
    models = [...models, {
      provider, model, priced, costNano: 0, costByBucket: zeroCosts(), tokens: zeroTokens(), requests: 0,
    }];
  } else {
    models = models.slice();
    models[existingIndex] = { ...models[existingIndex] };
  }

  if (sameAttempt) {
    if (previous.modelIndex !== modelIndex) models[previous.modelIndex] = { ...models[previous.modelIndex] };
    models[previous.modelIndex] = subtractContribution(models[previous.modelIndex], previous);
  }
  models[modelIndex] = addContribution(models[modelIndex], priced, costNano, bucketCosts, tokens);

  return {
    ...state,
    models,
    last: { turn, step, modelIndex, priced, costNano, costByBucket: bucketCosts, tokens },
  };
}

/** Fold a whole event list; convenience for tests and offline estimation. */
export function foldCostEvents(events, book = BUILTIN_PRICE_RULES, holidays = CN_HOLIDAYS) {
  let state = initialCostState();
  for (const event of events) state = foldCostEvent(state, event, book, holidays);
  return state;
}

/**
 * Client-facing whole value of the projection. It carries priced totals, the
 * unpriced remainder, and a per-model breakdown for the details dialog.
 */
export function viewOfState(state) {
  let costNano = 0;
  let pricedRequests = 0;
  let unpricedRequests = 0;
  let pricedTokens = zeroTokens();
  let unpricedTokens = zeroTokens();
  let costByBucket = zeroCosts();
  const models = [];
  for (const entry of state.models) {
    if (entry.requests <= 0 && entry.costNano === 0 && tokensEqual(entry.tokens, zeroTokens())) continue;
    const tokens = { ...entry.tokens };
    models.push({
      provider: entry.provider,
      model: entry.model,
      priced: entry.priced === true,
      costNano: entry.priced === true ? entry.costNano : 0,
      tokens,
      requests: entry.requests,
    });
    if (entry.priced === true) {
      costNano += entry.costNano;
      pricedRequests += entry.requests;
      pricedTokens = addTokens(pricedTokens, tokens);
      costByBucket = {
        cacheMiss: costByBucket.cacheMiss + entry.costByBucket.cacheMiss,
        cacheHit: costByBucket.cacheHit + entry.costByBucket.cacheHit,
        cacheWrite: costByBucket.cacheWrite + entry.costByBucket.cacheWrite,
        output: costByBucket.output + entry.costByBucket.output,
      };
    } else {
      unpricedRequests += entry.requests;
      unpricedTokens = addTokens(unpricedTokens, tokens);
    }
  }
  return {
    currency: CURRENCY,
    priceAsOf: PRICE_BOOK_AS_OF,
    costNano,
    costByBucket,
    pricedTokens,
    pricedRequests,
    unpricedTokens,
    unpricedRequests,
    models,
  };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTokenBuckets(value) {
  return isRecord(value)
    && isNonNegativeInteger(value.cacheMiss)
    && isNonNegativeInteger(value.cacheHit)
    && isNonNegativeInteger(value.cacheWrite)
    && isNonNegativeInteger(value.output);
}

function isCostBuckets(value) {
  return isRecord(value)
    && isNonNegativeInteger(value.cacheMiss)
    && isNonNegativeInteger(value.cacheHit)
    && isNonNegativeInteger(value.cacheWrite)
    && isNonNegativeInteger(value.output);
}

/** Structural validation used as the projection state schema. */
export function isCostState(value) {
  if (!isRecord(value)) return false;
  const route = value.route;
  if (route !== null && !(isRecord(route) && typeof route.provider === 'string' && typeof route.model === 'string')) return false;
  const stepStart = value.stepStart;
  if (stepStart !== null && !(isRecord(stepStart) && typeof stepStart.turn === 'number'
    && typeof stepStart.step === 'number' && (stepStart.time === null || isNonNegativeNumber(stepStart.time)))) return false;
  const attemptStart = value.attemptStart;
  if (attemptStart !== null && !(isRecord(attemptStart) && typeof attemptStart.turn === 'number'
    && typeof attemptStart.step === 'number'
    && (attemptStart.time === null || isNonNegativeNumber(attemptStart.time)))) return false;
  const last = value.last;
  if (last !== null && !(isRecord(last) && typeof last.turn === 'number' && typeof last.step === 'number'
    && isNonNegativeInteger(last.modelIndex) && typeof last.priced === 'boolean'
    && isNonNegativeInteger(last.costNano) && isCostBuckets(last.costByBucket)
    && isTokenBuckets(last.tokens))) return false;
  if (!Array.isArray(value.models)) return false;
  for (const model of value.models) {
    if (!isRecord(model) || typeof model.provider !== 'string' || typeof model.model !== 'string'
      || typeof model.priced !== 'boolean' || !isNonNegativeInteger(model.costNano)
      || !isCostBuckets(model.costByBucket)
      || !isNonNegativeInteger(model.requests) || !isTokenBuckets(model.tokens)) return false;
  }
  if (last !== null && last.modelIndex >= value.models.length) return false;
  return true;
}

/** Structural validation used as the client-view schema. */
export function isCostView(value) {
  if (!isRecord(value)) return false;
  if (value.currency !== CURRENCY || typeof value.priceAsOf !== 'string') return false;
  if (!isNonNegativeInteger(value.costNano) || !isNonNegativeInteger(value.pricedRequests)
    || !isNonNegativeInteger(value.unpricedRequests)
    || !isCostBuckets(value.costByBucket)
    || !isTokenBuckets(value.pricedTokens) || !isTokenBuckets(value.unpricedTokens)) return false;
  if (!Array.isArray(value.models)) return false;
  for (const model of value.models) {
    if (!isRecord(model) || typeof model.provider !== 'string' || typeof model.model !== 'string'
      || typeof model.priced !== 'boolean' || !isNonNegativeInteger(model.costNano)
      || !isNonNegativeInteger(model.requests) || !isTokenBuckets(model.tokens)) return false;
  }
  return true;
}
