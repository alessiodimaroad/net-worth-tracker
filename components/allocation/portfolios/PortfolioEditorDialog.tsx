'use client';

/**
 * PortfolioEditorDialog — the whole creation (or change) of a portfolio: name, horizon, template,
 * percentages, liquidity (doc/portafogli/README.md § Target). Opened from Allocazione and from inside
 * an operation; there `onSaved` hands back the new id and the operation goes on where it was.
 *
 * Mounted only while open, so the state starts from its props. The percentages are of the whole
 * portfolio, never of a class; the save waits for 100% and says what is missing.
 */

import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TILE_SUB_EYEBROW_CLASS } from '@/components/ui/tile';
import { PORTFOLIO_MODELS } from '@/lib/constants/portfolioModels';
import { useMovePortfolio, useSaveExternalPortfolio } from '@/lib/hooks/useExternalPortfolios';
import { useSavePortfolio } from '@/lib/hooks/usePortfolios';
import { Switch } from '@/components/ui/switch';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { ASSET_CLASS_LABELS, ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { formatPercentageIt } from '@/lib/utils/formatters';
import { HORIZON_LABELS } from '@/lib/utils/portfolioNarrative';
import { parseItalianNumber, toItalianInput } from '@/lib/utils/portfolioShareInput';
import {
  accountGoldName,
  findLinesProblem,
  findModel,
  lineKey,
  lineLabel,
  linesFromTargets,
  modelDrift,
  resolveModelLines,
  subCategoryOptions,
  sumLines,
} from '@/lib/utils/portfolioTargets';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { Asset, AssetAllocationTarget, AssetClass } from '@/types/assets';
import type { Portfolio, PortfolioHorizon, PortfolioInput, PortfolioTargetLine } from '@/types/portfolios';

interface PortfolioEditorDialogProps {
  onClose: () => void;
  ownerId: string;
  /** Absent = a new one. */
  portfolio?: Portfolio;
  portfolios: readonly Portfolio[];
  assets: readonly Asset[];
  /** The account's one target, for «Copia il target di oggi». */
  currentTargets?: AssetAllocationTarget | null;
  onSaved: (portfolioId: string, isNew: boolean, inNetWorth: boolean) => void;
  /** The one being changed is outside the wealth. */
  isExternal?: boolean;
  /**
   * Offer «Fa parte del mio patrimonio»: at creation, and on one still empty. Not from inside an
   * operation: a purchase of one's own only goes to a portfolio of the wealth.
   */
  canChooseWealth?: boolean;
}

const FROM_SCRATCH = 'scratch';
const COPY_TODAY = 'today';

interface LineDraft extends Pick<PortfolioTargetLine, 'assetClass' | 'subCategory'> {
  text: string;
}

const toDraft = (lines: readonly PortfolioTargetLine[]): LineDraft[] =>
  lines.map(({ assetClass, subCategory, percent }) => ({ assetClass, ...(subCategory ? { subCategory } : {}), text: toItalianInput(percent, 2) }));

/** NaN on purpose for an unreadable text: `findLinesProblem` names it. */
const toLine = ({ text, ...line }: LineDraft): PortfolioTargetLine => ({ ...line, percent: parseItalianNumber(text) ?? NaN });

export function PortfolioEditorDialog({ onClose, ownerId, portfolio, portfolios, assets, currentTargets, onSaved, isExternal = false, canChooseWealth = false }: PortfolioEditorDialogProps) {
  const id = useId();
  const isDemo = useDemoMode();
  const saveInside = useSavePortfolio(ownerId);
  const saveOutside = useSaveExternalPortfolio(ownerId);
  const move = useMovePortfolio(ownerId);
  const isSaving = saveInside.isPending || saveOutside.isPending || move.isPending;
  const [inNetWorth, setInNetWorth] = useState(!isExternal);
  const goldName = accountGoldName(assets);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [name, setName] = useState(portfolio?.name ?? '');
  const [horizon, setHorizon] = useState<PortfolioHorizon>(portfolio?.horizon ?? 'medium');
  const [start, setStart] = useState<string>(portfolio ? (portfolio.modelId ?? FROM_SCRATCH) : 'golden-butterfly');
  const [lines, setLines] = useState<LineDraft[]>(() => toDraft(portfolio?.lines ?? resolveModelLines(findModel('golden-butterfly')!, goldName)));
  const [cashText, setCashText] = useState(portfolio?.cashTargetPct !== undefined ? toItalianInput(portfolio.cashTargetPct, 2) : '');
  const [newClass, setNewClass] = useState<AssetClass>('equity');
  const [newSub, setNewSub] = useState('');

  const model = findModel(start);
  const modelLines = model ? resolveModelLines(model, goldName) : null;
  const parsed = lines.map(toLine);
  const total = sumLines(parsed);
  const cash = parseItalianNumber(cashText);
  const problem =
    findLinesProblem(parsed) ?? (cash === null || cash >= 100 ? 'Il target della liquidità deve stare sotto il 100%.' : null) ?? (name.trim() ? null : 'Manca il nome.');

  const pickStart = (next: string) => {
    setStart(next);
    const picked = findModel(next);
    if (picked) {
      setLines(toDraft(resolveModelLines(picked, goldName)));
    } else if (next === COPY_TODAY && currentTargets) {
      const copied = linesFromTargets(currentTargets);
      setLines(toDraft(copied.lines));
      setCashText(copied.cashTargetPct !== undefined ? toItalianInput(copied.cashTargetPct, 2) : '');
    } else {
      setLines([]);
    }
  };

  const candidate: LineDraft = { assetClass: newClass, ...(newSub.trim() ? { subCategory: newSub.trim() } : {}), text: '' };
  const canAdd = !lines.some((line) => lineKey(line) === lineKey(candidate));
  const addLine = () => {
    if (!canAdd) return;
    setLines([...lines, candidate]);
    setNewSub('');
  };

  const handleSave = async () => {
    if (problem || isDemo) return;
    const input: PortfolioInput = {
      name: name.trim(),
      horizon,
      ...(model ? { modelId: model.id } : {}),
      lines: parsed,
      ...(portfolio?.rebalanceRule ? { rebalanceRule: portfolio.rebalanceRule } : {}),
      ...(cash ? { cashTargetPct: cash } : {}),
    };
    // A saved one is written where it is, and moved after.
    const save = (portfolio ? isExternal : !inNetWorth) ? saveOutside : saveInside;
    const mustMove = !!portfolio && inNetWorth === isExternal;
    setStatus({ phase: 'submitting' });
    await runGuarded(
      async () => {
        const saved = await save.mutateAsync({ id: portfolio?.id ?? null, input });
        if (mustMove) await move.mutateAsync({ portfolioId: saved.id, inNetWorth });
        toast.success(portfolio ? 'Portafoglio aggiornato' : 'Portafoglio creato');
        onSaved(saved.id, !portfolio, inNetWorth);
      },
      (error) => setStatus({ phase: 'error', message: describeWriteError(error) })
    );
  };

  const options = subCategoryOptions(newClass, portfolios);

  return (
    <ResponsiveModal
      open
      onClose={onClose}
      width="md"
      eyebrow="Portafogli"
      title={portfolio ? 'Modifica portafoglio' : 'Nuovo portafoglio'}
      reading={describeModalStatus(status, {
        idle: [{ text: 'Scegli da dove partire, poi cambia le percentuali: sono sul totale del portafoglio e devono fare 100%.' }],
        submitting: 'Sto salvando il portafoglio.',
      })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={!!problem || isDemo || isSaving}>
            {isSaving ? 'Salvataggio...' : portfolio ? 'Salva modifiche' : 'Crea portafoglio'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>Nome</Label>
          <Input id={`${id}-name`} value={name} maxLength={40} placeholder="es. Medio termine" onChange={(event) => setName(event.target.value)} />
        </div>

        {canChooseWealth && (
          <div className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor={`${id}-wealth`}>Fa parte del mio patrimonio</Label>
              <p id={`${id}-wealth-hint`} className="mt-1 text-xs leading-[1.45] text-muted-foreground">
                {inNetWorth
                  ? 'Spegnilo per un piano che segui per un’altra persona.'
                  : 'Non conterà mai in patrimonio, allocazione totale, rendimenti e FIRE. Si alimenta dalle spese. Potrai cambiare idea solo finché è vuoto.'}
              </p>
            </div>
            <Switch id={`${id}-wealth`} aria-describedby={`${id}-wealth-hint`} checked={inNetWorth} onCheckedChange={setInNetWorth} disabled={isDemo} />
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">Orizzonte</p>
          <SegmentedPill<PortfolioHorizon>
            size="sm"
            semantics="radio"
            layoutId="portfolio-horizon"
            ariaLabel="Orizzonte"
            options={[
              { value: 'short', label: HORIZON_LABELS.short },
              { value: 'medium', label: HORIZON_LABELS.medium },
              { value: 'long', label: HORIZON_LABELS.long },
            ]}
            value={horizon}
            onChange={setHorizon}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${id}-model`}>Parti da</Label>
          <Select value={start} onValueChange={pickStart}>
            <SelectTrigger id={`${id}-model`} aria-label="Parti da" className="max-desktop:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PORTFOLIO_MODELS.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
              {currentTargets && <SelectItem value={COPY_TODAY}>Copia il target di oggi</SelectItem>}
              <SelectItem value={FROM_SCRATCH}>Da zero</SelectItem>
            </SelectContent>
          </Select>
          {model && <p className="text-xs text-muted-foreground">{model.description}</p>}
        </div>

        <div>
          <p className={TILE_SUB_EYEBROW_CLASS}>Target</p>
          <ul className="mt-1 divide-y divide-border">
            {lines.map((line, index) => {
              const label = lineLabel(line);
              const percent = parsed[index].percent;
              const drift = modelLines && Number.isFinite(percent) ? modelDrift(parsed[index], modelLines) : 0;
              return (
                <li key={lineKey(line)} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px]">{label}</p>
                    {drift !== 0 && (
                      <p className="text-[11px] text-muted-foreground">
                        <span className="font-mono tabular-nums">
                          {drift > 0 ? '+' : '−'}
                          {toItalianInput(Math.abs(drift), 2)}
                        </span>{' '}
                        punti dal modello
                      </p>
                    )}
                  </div>
                  <Input
                    type="text"
                    inputMode="decimal"
                    aria-label={`${label}, percentuale`}
                    value={line.text}
                    onChange={(event) => setLines(lines.map((other, i) => (i === index ? { ...other, text: event.target.value } : other)))}
                    className="h-11 w-20 text-right font-mono tabular-nums desktop:h-8"
                  />
                  <span className="text-[11px] text-muted-foreground">%</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 desktop:size-8"
                    aria-label={`Togli ${label}`}
                    onClick={() => setLines(lines.filter((_, i) => i !== index))}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
          <p role="status" aria-live="polite" className="mt-2 text-[13px] text-muted-foreground">
            Totale <span className="font-mono tabular-nums text-foreground">{Number.isFinite(total) ? formatPercentageIt(total, 2) : '—'}</span>
            {problem && <span className="text-warning-foreground"> · {problem}</span>}
          </p>
        </div>

        <div className="space-y-2">
          <p className={TILE_SUB_EYEBROW_CLASS}>Aggiungi una voce</p>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={newClass} onValueChange={(value) => setNewClass(value as AssetClass)}>
              <SelectTrigger aria-label="Classe della nuova voce" className="w-[150px] max-desktop:h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ASSET_CLASS_SEQUENCE.filter((assetClass) => assetClass !== 'cash').map((assetClass) => (
                  <SelectItem key={assetClass} value={assetClass}>
                    {ASSET_CLASS_LABELS[assetClass]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              list={`${id}-subs`}
              aria-label="Sottocategoria della nuova voce"
              placeholder="es. Mid cap, facoltativa"
              value={newSub}
              maxLength={60}
              onChange={(event) => setNewSub(event.target.value)}
              className="min-w-[160px] flex-1"
            />
            <datalist id={`${id}-subs`}>
              {options.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
            <Button type="button" variant="outline" onClick={addLine} disabled={!canAdd}>
              Aggiungi
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor={`${id}-cash`}>
            Target della liquidità (%) <span className="font-normal text-muted-foreground">(opzionale)</span>
          </Label>
          <Input
            id={`${id}-cash`}
            type="text"
            inputMode="decimal"
            placeholder="nessuno"
            value={cashText}
            onChange={(event) => setCashText(event.target.value)}
            className="w-28 font-mono tabular-nums"
          />
          <p className="text-xs leading-[1.45] text-muted-foreground">
            Vuoto: la liquidità si vede ma non conta negli ordini. Con un numero, è la parte di strumenti più liquidità che vuoi tenere ferma.
          </p>
        </div>
      </div>
    </ResponsiveModal>
  );
}
