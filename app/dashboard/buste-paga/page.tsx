'use client';

/**
 * Buste paga — the payslips the person uploaded, read on the device and checked (doc/buste-paga/README.md § 11).
 *
 * Lives in «Entrate e spese» after Cashflow; its view area is `bustePaga`, off in Essenziale (D-BP11). Two tabs
 * (`?tab=`): Cedolini (the Esploso, Dove va il lordo and the history tiles) and Anno fiscale (the December settlement, BP7).
 * «Carica cedolino» is the page's one filled button and lives in the header's actions slot.
 */
import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageTabs } from '@/components/layout/PageTabs';
import { pageTabPanelId, type TabDef } from '@/components/layout/PageTabBar';
import { TabsContent } from '@/components/ui/tabs';
import { PayslipHeaderActions } from '@/components/payslips/PayslipHeaderActions';
import { PayslipsAnnoFiscale } from '@/components/payslips/PayslipsAnnoFiscale';
import { PayslipsCedolini } from '@/components/payslips/PayslipsCedolini';

type BustePagaTab = 'cedolini' | 'anno';
const TABS: TabDef[] = [
  { value: 'cedolini', label: 'Cedolini' },
  { value: 'anno', label: 'Anno fiscale' },
];
const LAYOUT_ID = 'buste-paga-tab';
const resolveTab = (raw: string | null): BustePagaTab => (raw === 'anno' ? 'anno' : 'cedolini');

export default function BustePagaPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The tab follows `?tab=`: a click sets it at once and replaces the URL; a link moves the URL and the tab follows it.
  const tabParam = searchParams.get('tab');
  const [tab, setTab] = useState<BustePagaTab>(() => resolveTab(tabParam));
  const [seenParam, setSeenParam] = useState(tabParam);
  if (tabParam !== seenParam) {
    setSeenParam(tabParam);
    setTab(resolveTab(tabParam));
  }
  const onTab = (value: string) => {
    const next = resolveTab(value);
    setTab(next);
    router.replace(next === 'cedolini' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
  };

  return (
    <PageContainer>
      <PageHeader title="Buste paga" actions={<PayslipHeaderActions />} />
      <PageTabs tabs={TABS} value={tab} onValueChange={onTab} layoutId={LAYOUT_ID} ariaLabel="Sezioni di Buste paga" renderedPanels={new Set([tab])}>
        {tab === 'cedolini' && (
          <TabsContent value="cedolini" id={pageTabPanelId(LAYOUT_ID, 'cedolini')} aria-label="Cedolini" aria-labelledby={undefined} className="mt-4">
            <PayslipsCedolini />
          </TabsContent>
        )}
        {tab === 'anno' && (
          <TabsContent value="anno" id={pageTabPanelId(LAYOUT_ID, 'anno')} aria-label="Anno fiscale" aria-labelledby={undefined} className="mt-4">
            <PayslipsAnnoFiscale />
          </TabsContent>
        )}
      </PageTabs>
    </PageContainer>
  );
}
