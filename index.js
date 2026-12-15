/**
 * Host half of the conversation-cost bundle.
 *
 * Registers one whole-session projection. It mirrors the built-in tokenUsage
 * accounting (assistant/message and assistant/attempt samples, with the same
 * retry and in-step replacement rules) and prices each sample by the route
 * that was active when the request started.
 */

import {
  CN_HOLIDAYS,
  createHolidaySet,
  createPriceBook,
  foldCostEvent,
  initialCostState,
  isCostState,
  isCostView,
  viewOfState,
} from './cost-model.js';

export const name = 'dsh-conversation-cost';
export const inject = ['sessionProjections'];

const stateSchema = {
  parse(value) {
    if (!isCostState(value)) throw new Error('dsh-conversation-cost: invalid persisted state');
    return value;
  },
};

const viewSchema = {
  parse(value) {
    if (!isCostView(value)) throw new Error('dsh-conversation-cost: invalid client view');
    return value;
  },
};

export async function apply(ctx, config) {
  const options = config !== null && typeof config === 'object' ? config : {};
  const book = createPriceBook(options.priceOverrides);
  const holidays = createHolidaySet(options.holidayDates);

  await ctx.sessionProjections.register({
    key: 'conversationCost',
    stateVersion: 2,
    stateSchema,
    init: () => initialCostState(),
    apply: (state, event) => foldCostEvent(state, event, book, holidays),
    wire: {
      viewSchema,
      view: viewOfState,
      // Cost is an opened-conversation reading; keep it out of session-list summaries.
      summary: false,
    },
  });
}

export { CN_HOLIDAYS };
