'use client';

/**
 * One portfolio's Bilanciamento: «sono in linea con QUESTO target, e cosa faccio?». Two tiles —
 * Target (every line on its own, with the instruments inside it) and Ordini — and, only when there is
 * something, what is still to classify. No figure is computed here (`portfolioBalance.ts`), no
 * sentence written (`portfolioNarrative.ts`).
 */

import { useId, useState } from 'react';
import { ActionChip } from '@/components/allocation/ActionChip';
import { TargetTick } from '@/components/allocation/TargetTick';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageVerdict } from '@/components/ui/page-verdict';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Tile, TILE_CELL_CLASS, TILE_FOOTER_ACTION_CLASS, TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { useActionColors } from '@/lib/hooks/useActionColors';
import { holdingLabel, resolveRebalanceRule } from '@/lib/utils/allocationUtils';
import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { parseItalianNumber } from '@/lib/utils/portfolioShareInput';
import { buildPortfolioOrders, type BalanceLine, type PortfolioOrder, type PortfolioOrderMode, type PortfolioRow } from '@/lib/utils/portfolioBalance';
import { buildPortfolioVerdict, describeBalanceFooter, describeBalanceReading, describeOrders } from '@/lib/utils/portfolioNarrative';
import { cn } from '@/lib/utils';
import type { CashView } from '@/types/portfolios';
import { CashViewPill } from './CashViewPill';

const MODES: ReadonlyArray<{ value: PortfolioOrderMode; label: string }> = [
  { value: 'rebalance', label: 'Ribilancia' },
  { value: 'contribute', label: 'Versa' },
  { value: 'withdraw', label: 'Preleva' },
];

interface PortfolioBalanceTilesProps {
  row: PortfolioRow;
  onCashViewChange: (view: CashView) => void;
  onClassify: () => void;
  onEdit: () => void;
  /** Where the operation is registered, after «l'app propone». */
  ordersNote: string;
}

interface PortfolioBalanceViewProps extends Omit<PortfolioBalanceTilesProps, 'ordersNote'> {
  onAssign: () => void;
  isDemo: boolean;
}

export function PortfolioBalanceView({ row, onAssign, ...tiles }: PortfolioBalanceViewProps) {
  const { portfolio, balance } = row;
  const isEmpty = balance.instrumentsValue <= 0 && balance.cashValue <= 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="pt-1">
        <PageVerdict verdict={buildPortfolioVerdict(portfolio, balance, resolveRebalanceRule(portfolio).band)} ariaLabel={`Verdetto di ${portfolio.name}`} />
      </div>
      {isEmpty && (
        <div>
          <Button onClick={onAssign} disabled={tiles.isDemo}>
            Assegna operazioni e conti
          </Button>
        </div>
      )}
      <PortfolioBalanceTiles row={row} {...tiles} ordersNote="Registrando l’operazione scegli a quale portafoglio va." />
    </div>
  );
}

/** Target and Ordini alone: the page of a portfolio outside the wealth draws them under its own verdict. */
export function PortfolioBalanceTiles({ row, onCashViewChange, onClassify, onEdit, ordersNote }: PortfolioBalanceTilesProps) {
  const { portfolio, balance } = row;
  const rule = resolveRebalanceRule(portfolio);
  const colors = useActionColors();
  const amountId = useId();
  const [modeChoice, setModeChoice] = useState<PortfolioOrderMode | null>(null);
  const mode = modeChoice ?? (rule.method === 'contributionsOnly' ? 'contribute' : 'rebalance');
  const [amountText, setAmountText] = useState('1000');
  const amount = parseItalianNumber(amountText) ?? 0;
  const orders = buildPortfolioOrders(balance, mode, amount);

  return (
    <div className="grid grid-cols-1 gap-3 desktop:grid-cols-12">
      <div className={cn(TILE_CELL_CLASS, 'desktop:col-span-7 desktop:self-start')}>
        <Tile eyebrow="Target" aside={<CashViewPill value={balance.cashView} onChange={onCashViewChange} />} reading={describeBalanceReading(balance, portfolio.cashTargetPct)}>
          <ul className="mt-2 divide-y divide-border" aria-label="Voci del target">
            {balance.lines.filter((line) => line.kind !== 'cash').map((line) => (
              <LineRow key={line.key} line={line} color={colors[line.action]} suspended={!balance.canOrder} />
            ))}
            <CashRow balance={row.balance} color={colors} />
          </ul>
          <p className="mt-3 border-t border-border pt-3.5 text-[11px] leading-[1.5] text-muted-foreground">
            {describeBalanceFooter(balance)}{' '}
            <button type="button" className={TILE_FOOTER_ACTION_CLASS} onClick={onEdit}>
              Modifica target
            </button>
          </p>
        </Tile>
      </div>

      <div className="flex flex-col gap-3 desktop:col-span-5">
        {balance.unclassified.holdings.length > 0 && (
          <Tile eyebrow="Da classificare" reading={[{ text: 'Non sono contati in nessuna voce: ' }, { text: cachedFormatCurrencyEUR(balance.unclassified.value, true), mono: true }, { text: '.' }]}>
            <ul className="mt-2 divide-y divide-border">
              {balance.unclassified.holdings.map((holding) => (
                <li key={holding.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <span className="min-w-0 truncate">{holdingLabel(holding)}</span>
                  <span className="shrink-0 font-mono tabular-nums">{cachedFormatCurrencyEUR(holding.value, true)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <Button size="sm" className="h-11 desktop:h-8" onClick={onClassify}>
                Classifica gli strumenti
              </Button>
            </div>
          </Tile>
        )}
        <Tile
          eyebrow="Ordini"
          aside={<SegmentedPill size="sm" semantics="radio" layoutId="portfolio-order-mode" ariaLabel="Tipo di ordini" options={MODES} value={mode} onChange={setModeChoice} />}
          reading={describeOrders(orders, mode, balance.canOrder, amount, balance.cashValue)}
        >
          {mode !== 'rebalance' && (
            <div className="mt-3">
              <label htmlFor={amountId} className={`${TILE_SUB_EYEBROW_CLASS} block`}>
                {mode === 'contribute' ? 'Quanto vuoi investire?' : 'Quanto vuoi prelevare?'}
                <span className="sr-only"> in euro</span>
              </label>
              <Input
                id={amountId}
                type="text"
                inputMode="decimal"
                value={amountText}
                onChange={(event) => setAmountText(event.target.value)}
                className="mt-1.5 h-11 max-w-[200px] font-mono tabular-nums desktop:h-9"
              />
            </div>
          )}
          {orders.orders.length > 0 && (
            <ul className="mt-2 divide-y divide-border" aria-label="Ordini proposti">
              {orders.orders.map((order) => (
                <OrderRow key={order.key} order={order} color={colors[order.action]} />
              ))}
            </ul>
          )}
          <p className="mt-3 border-t border-border pt-3.5 text-[11px] leading-[1.5] text-muted-foreground">
            Stime sui prezzi di oggi: l’app propone, non compra né vende. {ordersNote}
          </p>
        </Tile>
      </div>
    </div>
  );
}

function LineRow({ line, color, suspended }: { line: BalanceLine; color: string; suspended: boolean }) {
  const held = line.holdings.filter((holding) => Math.abs(holding.value) >= 0.5);
  return (
    <li className="py-2.5" data-line={line.key}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
          <span className="min-w-0 break-words">{line.label}</span>
          {!suspended && line.action !== 'OK' && <ActionChip action={line.action} color={color} />}
        </span>
        <span className="shrink-0 font-mono text-[13px] tabular-nums">
          {formatPercentageIt(line.currentPct, 1)}
          <span className="text-muted-foreground"> / {formatPercentageIt(line.targetPct, 1)}</span>
        </span>
      </div>
      <TargetTick
        className="mt-1"
        currentPercentage={line.currentPct}
        targetPercentage={line.targetPct}
        ariaLabel={`${line.label}: ${formatPercentageIt(line.currentPct, 1)}, target ${formatPercentageIt(line.targetPct, 1)}`}
      />
      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[11px] text-muted-foreground">
        <span className="min-w-0 truncate">
          {line.kind === 'untargeted' ? 'Senza un target · ' : ''}
          {held.length > 0 ? held.map((holding) => holdingLabel(holding)).join(' · ') : 'Nessuno strumento'}
        </span>
        <span className="shrink-0 font-mono tabular-nums">{cachedFormatCurrencyEUR(line.value, true)}</span>
      </div>
    </li>
  );
}

function CashRow({ balance, color }: { balance: PortfolioRow['balance']; color: Record<BalanceLine['action'], string> }) {
  const target = balance.lines.find((line) => line.kind === 'cash');
  if (!target && Math.abs(balance.cashValue) < 0.5) return null;
  const included = balance.cashView === 'included';
  const pct = target ? target.currentPct : balance.baseValue > 0 ? (balance.cashValue / balance.baseValue) * 100 : 0;
  return (
    <li className="py-2.5" data-line="cash">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="flex items-center gap-2 font-medium">
          Liquidità
          {target && balance.canOrder && target.action !== 'OK' && <span style={{ color: color[target.action] }} className="text-[11px]">{target.differenceValue > 0 ? 'più del target' : 'meno del target'}</span>}
        </span>
        <span className="shrink-0 font-mono tabular-nums">
          {(included || target) && formatPercentageIt(pct, 1)}
          {target && <span className="text-muted-foreground"> / {formatPercentageIt(target.targetPct, 1)}</span>}
          {!included && !target && cachedFormatCurrencyEUR(balance.cashValue, true)}
        </span>
      </div>
      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[11px] text-muted-foreground">
        <span>{target ? 'Su strumenti più liquidità' : included ? 'Nelle percentuali, senza un target' : 'Fuori dalle percentuali'}</span>
        {(included || target) && <span className="shrink-0 font-mono tabular-nums">{cachedFormatCurrencyEUR(balance.cashValue, true)}</span>}
      </div>
    </li>
  );
}

function OrderRow({ order, color }: { order: PortfolioOrder; color: string }) {
  return (
    <li className="py-2.5" data-order={order.key}>
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
          <ActionChip action={order.action} color={color} />
          <span className="min-w-0 break-words">{order.label}</span>
        </span>
        <span className="shrink-0 font-mono text-[15px] font-semibold tabular-nums" style={{ color }}>
          {order.action === 'COMPRA' ? '+' : '−'}
          {cachedFormatCurrencyEUR(order.amount, true)}
        </span>
      </div>
      <ul className="mt-1 space-y-0.5 text-[12px] text-muted-foreground">
        {order.legs.map((leg) => (
          <li key={leg.key} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{leg.label}</span>
            <span className="shrink-0 font-mono tabular-nums">{cachedFormatCurrencyEUR(leg.amount, true)}</span>
          </li>
        ))}
        {order.action === 'COMPRA' && order.legs.length === 0 && <li>Non hai ancora uno strumento per questa voce.</li>}
        {order.limited && <li>Una parte sta in strumenti che non puoi vendere.</li>}
      </ul>
    </li>
  );
}
