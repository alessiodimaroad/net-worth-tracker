'use client';

/** The way in, at the bottom of Strategia, for an account with one target: nothing else changes until it is used. */

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tile } from '@/components/ui/tile';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import type { Asset, AssetAllocationTarget } from '@/types/assets';
import { PortfolioEditorDialog } from './PortfolioEditorDialog';

interface PortfoliosEntryTileProps {
  ownerId: string;
  assets: Asset[];
  currentTargets: AssetAllocationTarget | null;
  onCreated: (portfolioId: string, inNetWorth: boolean) => void;
}

export function PortfoliosEntryTile({ ownerId, assets, currentTargets, onCreated }: PortfoliosEntryTileProps) {
  const isDemo = useDemoMode();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <Tile
        eyebrow="Portafogli separati"
        reading={[{ text: 'Hai strategie con orizzonti diversi? Dividi il patrimonio in più portafogli, ognuno con il suo target e i suoi ordini. Il totale resta visibile, senza giudizi. Puoi anche seguirne uno per un’altra persona, fuori dal tuo patrimonio.' }]}
      >
        <div className="mt-3">
          <Button size="sm" variant="outline" className="h-11 desktop:h-8" onClick={() => setOpen(true)} disabled={isDemo}>
            Crea un portafoglio
          </Button>
        </div>
      </Tile>
      {open && (
        <PortfolioEditorDialog
          onClose={() => setOpen(false)}
          ownerId={ownerId}
          portfolios={[]}
          assets={assets}
          currentTargets={currentTargets}
          canChooseWealth
          onSaved={(portfolioId, _isNew, inNetWorth) => {
            setOpen(false);
            onCreated(portfolioId, inNetWorth);
          }}
        />
      )}
    </div>
  );
}
