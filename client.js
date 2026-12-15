window.__ModuleLoader__.load({
  id: 'dsh-conversation-cost',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const h = React.createElement;

    const NS = 'dsh-conversation-cost';
    const PROJECTION = 'conversationCost';

    const zh = {
      'pill.aria': '对话费用（估算）：{value}。点击查看明细',
      'pill.ariaPartial': '对话费用（估算）：{value}，另有 {count} 次计费请求使用的模型未配置价格，未计入金额。点击查看明细',
      'pill.ariaUnpriced': '对话费用：有请求使用了未配置价格的模型。点击查看明细',
      'pill.title': '对话费用（估算）',
      'pill.hint': '点击查看费用明细',
      'pill.unpriced': '未定价',
      'title': '对话费用（估算）',
      'bucket.cacheMiss': '输入 · 缓存未命中',
      'bucket.cacheHit': '输入 · 缓存命中',
      'bucket.cacheWrite': '输入 · 缓存写入',
      'bucket.output': '输出',
      'requests': '计费请求',
      'requestsValue': '{count} 次',
      'model': '模型',
      'unpricedNote': '另有 {count} 次计费请求（{tokens} tokens）使用了未配置价格的模型，未计入上方金额与 token 明细。',
      'pricingNote': '按 DeepSeek 官方人民币列表价估算（{date}）；按每次请求尝试开始时的北京时间区分高峰与闲时价格。',
      'disclaimer': '仅为估算，实际扣费以 DeepSeek 账单为准。',
    };

    const en = {
      'pill.aria': 'Conversation cost (estimated): {value}. Click for details',
      'pill.ariaPartial': 'Conversation cost (estimated): {value}; another {count} request(s) used a model without a configured price and are not included in the amount. Click for details',
      'pill.ariaUnpriced': 'Conversation cost: some requests used a model without a configured price. Click for details',
      'pill.title': 'Conversation cost (estimated)',
      'pill.hint': 'Click for cost details',
      'pill.unpriced': 'Unpriced',
      'title': 'Conversation cost (estimated)',
      'bucket.cacheMiss': 'Input · cache miss',
      'bucket.cacheHit': 'Input · cache hit',
      'bucket.cacheWrite': 'Input · cache write',
      'bucket.output': 'Output',
      'requests': 'Billed calls',
      'requestsValue': '{count}',
      'model': 'Model',
      'unpricedNote': '{count} more request(s) ({tokens} tokens) used a model without a configured price and are not included in the amount or token breakdown above.',
      'pricingNote': 'Estimated from DeepSeek official CNY list prices ({date}); each request attempt uses its Beijing-time start for peak or off-peak rates.',
      'disclaimer': 'Estimate only; actual billing may differ.',
    };

    const STYLES = `
.dsh-cost-anchor {
  display: inline-flex;
  min-width: 0;
  /* Keep the amount readable; the built-in pills can ellipsize around it. */
  flex: none;
  /* The context meter is the last direct child of the dock with order 0.
     A positive order puts this pill to its right while keeping it in the
     composer.dock slot. */
  order: 1;
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
}
.dsh-cost-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  max-width: 100%;
  padding: 1px 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-variant-numeric: tabular-nums;
  line-height: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-cost-pill svg {
  width: 14px;
  height: 14px;
  flex: none;
}
.dsh-cost-pill[aria-expanded='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
}
@media (hover: hover) {
  .dsh-cost-pill:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-secondary);
  }
}
.dsh-cost-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-cost-panel {
  position: fixed;
  z-index: 1100;
  box-sizing: border-box;
  width: max-content;
  min-width: min(300px, calc(100vw - 24px));
  max-width: min(440px, calc(100vw - 24px));
  padding: 16px;
  border: 0;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-specific-menu);
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  box-shadow: var(--dsw-elevation-prominent);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  cursor: default;
  max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px)));
  overflow-x: hidden;
  overflow-y: auto;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: calc(anchor(top) + 8px);
  left: anchor(left);
  right: 12px;
  position-try-fallbacks: --dsh-cost-window, --dsh-cost-opposite, --dsh-cost-wide-opposite, --dsh-cost-tall, --dsh-cost-viewport;
  align-self: end;
  justify-self: start;
  height: fit-content;
  min-height: 0;
  margin: 0;
}
.dsh-cost-panel:focus {
  outline: none;
}
.dsh-cost-title {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 8px;
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}
.dsh-cost-title-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dsh-cost-title-label svg {
  width: 14px;
  height: 14px;
  flex: none;
}
.dsh-cost-title-value {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-cost-rule {
  margin-bottom: 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-cost-rows {
  display: grid;
  grid-template-columns: minmax(76px, auto) minmax(0, 1fr);
  gap: 6px 16px;
  margin: 0;
  color: var(--dsw-alias-label-tertiary);
}
.dsh-cost-rows dt,
.dsh-cost-rows dd {
  min-width: 0;
  margin: 0;
}
.dsh-cost-rows dd {
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.dsh-cost-rows .dsh-cost-route {
  overflow-wrap: anywhere;
}
.dsh-cost-note {
  margin: 10px 0 0;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 16px;
}
@position-try --dsh-cost-window {
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: calc(anchor(top) + 8px);
  left: 12px;
  right: 12px;
  margin: 0;
  align-self: safe end;
  justify-self: safe end;
}
@position-try --dsh-cost-opposite {
  top: calc(anchor(bottom) + 8px);
  bottom: 12px;
  align-self: start;
}
@position-try --dsh-cost-wide-opposite {
  top: calc(anchor(bottom) + 8px);
  bottom: 12px;
  left: 12px;
  right: 12px;
  align-self: start;
  justify-self: safe end;
}
@position-try --dsh-cost-tall {
  position-area: none;
  top: max(12px, var(--dsh-frame-overlay-top, 12px));
  bottom: 12px;
  left: anchor(left);
  right: 12px;
  margin: 0;
  align-self: safe start;
  justify-self: start;
}
@position-try --dsh-cost-viewport {
  position-area: none;
  inset: max(12px, var(--dsh-frame-overlay-top, 12px)) 12px 12px;
  margin: 0;
  align-self: safe start;
  justify-self: safe end;
}
`;

    function CostIcon() {
      return h(
        'svg',
        {
          viewBox: '0 0 16 16',
          width: 14,
          height: 14,
          'aria-hidden': true,
          focusable: false,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.35,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        h('circle', { cx: 8, cy: 8, r: 6.25 }),
        h('path', { d: 'M5.1 4.8 8 8.1l2.9-3.3M8 8.1v4M5.6 8.9h4.8M5.6 10.7h4.8' }),
      );
    }

    function groupThousands(integerText) {
      return integerText.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    /** Format an integer nano-CNY amount as a compact CNY reading. */
    function formatCny(nano) {
      const yuan = nano / 1e9;
      if (!(yuan > 0)) return '¥0';
      if (yuan < 0.0000005) return '< ¥0.000001';
      let decimals;
      if (yuan >= 1) decimals = 2;
      else if (yuan >= 0.01) decimals = 3;
      else if (yuan >= 0.0001) decimals = 4;
      else decimals = 6;
      const fixed = yuan.toFixed(decimals);
      const [whole, fraction] = fixed.split('.');
      return `¥${groupThousands(whole)}${fraction === undefined ? '' : `.${fraction}`}`;
    }

    /** Compact token count in the same 517 / 12.2K / 517K / 1.2M style as the host pills. */
    function formatTokens(value) {
      const scaled = (candidate) => (candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10));
      if (value < 1_000) return String(value);
      if (value < 1_000_000) return `${scaled(value / 1_000)}K`;
      if (value < 1_000_000_000) return `${scaled(value / 1_000_000)}M`;
      return `${scaled(value / 1_000_000_000)}B`;
    }

    function countTokens(tokens) {
      return tokens.cacheMiss + tokens.cacheHit + tokens.cacheWrite + tokens.output;
    }

    function useCostPanel() {
      const [open, setOpen] = React.useState(false);
      const rootRef = React.useRef(null);
      const triggerRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const reactId = React.useId();
      const safeId = reactId.replace(/[^\w-]/g, '');
      const anchorName = `--dsh-cost-${safeId}`;
      const panelId = `dsh-cost-${safeId}-panel`;

      React.useEffect(() => {
        if (!open) return undefined;
        if (panelRef.current !== null) panelRef.current.focus({ preventScroll: true });
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            setOpen(false);
            if (triggerRef.current !== null) triggerRef.current.focus({ preventScroll: true });
          }
        };
        const isOutside = (target) => {
          if (!(target instanceof Node)) return false;
          if (rootRef.current !== null && rootRef.current.contains(target)) return false;
          if (panelRef.current !== null && panelRef.current.contains(target)) return false;
          return true;
        };
        const onPointerDown = (event) => {
          if (isOutside(event.target)) setOpen(false);
        };
        const onClick = (event) => {
          if (isOutside(event.target)) setOpen(false);
        };
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('click', onClick, true);
        return () => {
          document.removeEventListener('keydown', onKeyDown);
          document.removeEventListener('pointerdown', onPointerDown, true);
          document.removeEventListener('click', onClick, true);
        };
      }, [open]);

      return { open, setOpen, rootRef, triggerRef, panelRef, anchorName, panelId };
    }

    const BUCKETS = [
      ['cacheMiss', 'bucket.cacheMiss'],
      ['cacheHit', 'bucket.cacheHit'],
      ['cacheWrite', 'bucket.cacheWrite'],
      ['output', 'bucket.output'],
    ];

    function CostPanel({ view, t, panelRef, anchorName, panelId }) {
      const priced = view.pricedRequests > 0;
      const display = priced
        ? `≈ ${formatCny(view.costNano)}${view.unpricedRequests > 0 ? '+' : ''}`
        : t('pill.unpriced');
      const totalRequests = view.pricedRequests + view.unpricedRequests;
      const rows = [];
      for (const [key, label] of BUCKETS) {
        const tokens = view.pricedTokens[key];
        if (tokens === 0) continue;
        rows.push(h('dt', { key: `${key}-label` }, t(label)));
        rows.push(h('dd', { key: `${key}-value` }, `${formatTokens(tokens)} tok · ${formatCny(view.costByBucket[key])}`));
      }
      rows.push(h('dt', { key: 'requests-label' }, t('requests')));
      rows.push(h('dd', { key: 'requests-value' }, t('requestsValue', { count: String(totalRequests) })));

      if (view.models.length === 1) {
        const model = view.models[0];
        rows.push(h('dt', { key: 'model-label' }, t('model')));
        rows.push(h('dd', { key: 'model-value', className: 'dsh-cost-route' }, `${model.provider} / ${model.model}`));
      } else if (view.models.length > 1) {
        view.models.forEach((model, index) => {
          const amount = model.priced ? formatCny(model.costNano) : t('pill.unpriced');
          rows.push(
            h('dt', { key: `model-${index}-label`, className: 'dsh-cost-route' }, `${model.provider} / ${model.model}`),
          );
          rows.push(
            h('dd', { key: `model-${index}-value` }, `${amount} · ${t('requestsValue', { count: String(model.requests) })}`),
          );
        });
      }

      return h(
        'div',
        {
          ref: panelRef,
          id: panelId,
          tabIndex: -1,
          className: 'dsh-cost-panel',
          role: 'dialog',
          'aria-label': t('title'),
          'data-conversation-cost-panel': '',
          style: { positionAnchor: anchorName },
        },
        h(
          'div',
          { className: 'dsh-cost-title' },
          h('span', { className: 'dsh-cost-title-label' }, h(CostIcon), t('title')),
          h('span', { className: 'dsh-cost-title-value' }, display),
        ),
        h('div', { className: 'dsh-cost-rule', 'aria-hidden': true }),
        h('dl', { className: 'dsh-cost-rows' }, rows),
        view.unpricedRequests > 0
          ? h(
            'p',
            { className: 'dsh-cost-note' },
            t('unpricedNote', {
              count: String(view.unpricedRequests),
              tokens: formatTokens(countTokens(view.unpricedTokens)),
            }),
          )
          : null,
        h('p', { className: 'dsh-cost-note' }, t('pricingNote', { date: view.priceAsOf })),
        h('p', { className: 'dsh-cost-note' }, t('disclaimer')),
      );
    }

    function ConversationCostPill({ useProjection, t }) {
      const view = useProjection(PROJECTION);
      const panel = useCostPanel();
      if (view === null || view === undefined) return null;
      const totalRequests = view.pricedRequests + view.unpricedRequests;
      if (totalRequests === 0) return null;
      if (countTokens(view.pricedTokens) + countTokens(view.unpricedTokens) === 0) return null;

      const priced = view.pricedRequests > 0;
      const unpriced = view.unpricedRequests > 0;
      const reading = priced
        ? `≈ ${formatCny(view.costNano)}${unpriced ? '+' : ''}`
        : t('pill.unpriced');
      const ariaLabel = priced
        ? unpriced
          ? t('pill.ariaPartial', { value: reading, count: String(view.unpricedRequests) })
          : t('pill.aria', { value: reading })
        : t('pill.ariaUnpriced');

      return h(
        React.Fragment,
        null,
        h(
          'span',
          {
            ref: panel.rootRef,
            className: 'dsh-cost-anchor',
            style: { anchorName: panel.anchorName },
            'data-conversation-cost': '',
          },
          h(
            'button',
            {
              type: 'button',
              ref: panel.triggerRef,
              className: 'dsh-cost-pill',
              'aria-label': ariaLabel,
              'aria-haspopup': 'dialog',
              'aria-expanded': panel.open,
              'aria-controls': panel.open ? panel.panelId : undefined,
              title: t('pill.hint'),
              onClick: () => panel.setOpen(!panel.open),
            },
            h(CostIcon),
            h('span', { className: 'dsh-cost-label' }, reading),
          ),
        ),
        panel.open
          ? createPortal(
            h(CostPanel, {
              view,
              t,
              panelRef: panel.panelRef,
              anchorName: panel.anchorName,
              panelId: panel.panelId,
            }),
            document.body,
          )
          : null,
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style');
          style.setAttribute('data-dsh-conversation-cost', 'styles');
          style.textContent = STYLES;
          document.head.appendChild(style);
          return () => style.remove();
        }, 'dsh-conversation-cost: styles');
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-conversation-cost: dictionaries');
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'conversation-cost',
          order: 2,
          locale: NS,
        }, ConversationCostPill));
      },
    };
  },
});
