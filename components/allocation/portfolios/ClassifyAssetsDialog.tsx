'use client';

/**
 * ClassifyAssetsDialog — «Classifica i tuoi strumenti»: every instrument that needs a line, each with
 * its menu, saved together (doc/portafogli/README.md § Classificare). The sub-category belongs to the
 * instrument, not to the portfolio. A name can suggest one; it is written only when the reader takes it.
 */

import { useState } from 'react';
import { toast } from 'sonner';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TILE_FOOTER_ACTION_CLASS } from '@/components/ui/tile';
import { useSaveSubCategories } from '@/lib/hooks/usePortfolios';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { ASSET_CLASS_LABELS } from '@/lib/utils/allocationUtils';
import { getAssetDisplayTicker } from '@/lib/utils/assetDisplay';
import { describeModalStatus, describeWriteError, type ModalStatus } from '@/lib/utils/dialogNarrative';
import { piecesToClassify, sameSubCategory, subCategoryOptions, suggestSubCategory, type ClassifiablePiece } from '@/lib/utils/portfolioTargets';
import { runGuarded } from '@/lib/utils/runGuarded';
import type { Asset } from '@/types/assets';
import type { Portfolio } from '@/types/portfolios';

interface ClassifyAssetsDialogProps {
  onClose: () => void;
  ownerId: string;
  /** The account's own documents, never cut to a portfolio's quota. */
  assets: readonly Asset[];
  portfolios: readonly Portfolio[];
}

const pieceKey = (piece: ClassifiablePiece): string => `${piece.asset.id}:${piece.legIndex ?? 'whole'}`;

export function ClassifyAssetsDialog({ onClose, ownerId, assets, portfolios }: ClassifyAssetsDialogProps) {
  const isDemo = useDemoMode();
  const save = useSaveSubCategories(ownerId);
  const [status, setStatus] = useState<ModalStatus>({ phase: 'idle' });
  const [picked, setPicked] = useState<Record<string, string>>({});
  const pieces = piecesToClassify(assets, portfolios);
  const changes = pieces.filter((piece) => {
    const next = picked[pieceKey(piece)];
    return next !== undefined && next !== piece.subCategory;
  });

  const handleSave = async () => {
    setStatus({ phase: 'submitting' });
    await runGuarded(
      async () => {
        await save.mutateAsync(changes.map((piece) => ({ asset: piece.asset, legIndex: piece.legIndex, subCategory: picked[pieceKey(piece)] })));
        toast.success(changes.length === 1 ? 'Strumento classificato' : `${changes.length} strumenti classificati`);
        onClose();
      },
      (error) => setStatus({ phase: 'error', message: describeWriteError(error) })
    );
  };

  return (
    <ResponsiveModal
      open
      onClose={onClose}
      width="lg"
      eyebrow="Portafogli"
      title="Classifica i tuoi strumenti"
      reading={describeModalStatus(status, {
        idle: [{ text: 'Scegli la voce del target di ogni strumento. Vale per lo strumento, in tutti i portafogli.' }],
        submitting: 'Sto salvando la classificazione.',
      })}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Annulla
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={changes.length === 0 || isDemo || save.isPending}>
            {save.isPending ? 'Salvataggio...' : 'Salva'}
          </Button>
        </>
      }
    >
      {pieces.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nessuno strumento da classificare: il target prende le classi per intero.</p>
      ) : (
        <ul className="divide-y divide-border">
          {pieces.map((piece) => {
            const key = pieceKey(piece);
            const value = picked[key] ?? piece.subCategory ?? '';
            const options = subCategoryOptions(piece.assetClass, portfolios, piece.subCategory ? [piece.subCategory] : []);
            const current = options.find((option) => sameSubCategory(option, value)) ?? '';
            const suggestion = current ? null : suggestSubCategory(piece.assetClass, `${piece.asset.name} ${piece.asset.ticker}`, options);
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 basis-[220px]">
                  <p className="line-clamp-2 break-words text-[13px] font-medium">{piece.asset.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {[piece.asset.ticker ? getAssetDisplayTicker(piece.asset) : null, ASSET_CLASS_LABELS[piece.assetClass], piece.legIndex !== null ? `parte ${piece.legIndex + 1}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {suggestion && (
                    <p className="text-[11px] text-muted-foreground">
                      Dal nome sembra «{suggestion}»{' '}
                      <button type="button" className={TILE_FOOTER_ACTION_CLASS} aria-label={`Usa ${suggestion} per ${piece.asset.name}`} onClick={() => setPicked({ ...picked, [key]: suggestion })}>
                        Usa
                      </button>
                    </p>
                  )}
                </div>
                <Select value={current} onValueChange={(next) => setPicked({ ...picked, [key]: next })} disabled={isDemo}>
                  <SelectTrigger aria-label={`Voce di ${piece.asset.name}`} className="w-full max-desktop:h-11 sm:w-[220px]">
                    <SelectValue placeholder="Da classificare" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            );
          })}
        </ul>
      )}
    </ResponsiveModal>
  );
}
