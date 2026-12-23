# Allocazione › Accumulo (PAC)

> **Da RU8 (2026-11-23)** la scheda è il piano e basta: Questo mese (7 colonne con la traiettoria, 12 senza), Classi del
> piano (5), Piani conclusi. Il portafoglio modello e i criteri del modello sono in Allocazione › Strategia
> (doc/guide/allocazione.md § Strategia); dove questa guida li descrive «nella scheda», leggi «in Strategia».

> **Quando aprire questa guida** — chi tocca `components/allocation/AccumuloTab.tsx`, `components/allocation/tiles/{QuestoMese,ClassiDelPiano,AccumuloVuoto,Obiettivi}Tile.tsx`,
> `components/allocation/Accumulation{PlanDialog,CalendarDialog,RecalibrateDialog}.tsx`,
> `components/allocation/ClassDriftChart.tsx`, `lib/utils/accumulationPlan{Utils,Schema,Matching}.ts`,
> `lib/utils/accumulationNarrative.ts` o `lib/services/accumulationPlanService.ts`. La specifica
> chiusa è `doc/pac-ate.md`; questa guida ne è la traduzione operativa, con le decisioni D1–D12 come
> regole e le trappole trovate scrivendo il codice. In `AGENTS.md` resta lo stub con l'essenziale.

> **Refactor in corso (dal 07/10/2026)** — `doc/pac-ottimizzatore/README.md` ridisegna questa feature con la scheda
> «Accumulo» di Allocazione, il portafoglio modello e le decisioni PO1–PO15; i task A0–A3 aggiornano questa guida
> man mano. Dove il dossier e questa guida divergono, per il lavoro nuovo vale il dossier.

## Modello dati

Un `AccumulationPlan` (`types/accumulationPlan.ts`) è UN documento in `accumulationPlans/{planId}`,
`userId` = l'owner dell'account condiviso. Attraversa quattro stati (`draft → active → completed |
cancelled`, D12: **al massimo uno** in `draft`/`active` per account — `selectOpenPlan` lo trova).

- `positions: PlanPosition[]` — un peso target per **posizione**, non per asset: `memberAssetIds`
  (1 = strumento singolo, ≥2 = gruppo proxy, D6) e `buyAssetId` (l'UNICO membro che riceve acquisti).
- `disposals: PlanDisposal[]` — gli strumenti tenuti ma lasciati fuori dal piano, venduti al mese 1 (D5).
- `liquidity: PlanLiquidity` — conti sorgente, riserva intoccabile, entrata mensile stimata (D4).
- `installments: Installment[]` — il calendario S1 (D8): quote intere per posizione, mai frazionate (D9).
- `baseline`/`installment.measurement` — la misura mese per mese (D11): notional € per classe contro il
  target EFFETTIVO della pagina, salvata al momento della chiusura, mai ricalcolata all'indietro.

Il motore puro (`accumulationPlanUtils.ts`) e lo schema (`accumulationPlanSchema.ts`) non importano
Firebase: ogni dipendenza dal portafoglio vivo è iniettata (`PlanDeps.valueOf`/`priceOf`,
`AllocationCompare`). Lo stesso vale per il matching (`accumulationPlanMatching.ts`, sotto).

## Le 12 decisioni (D1–D12)

| # | Regola | Dove vive |
| --- | --- | --- |
| D1 | Feature autonoma: tile separato da Piano, fuori da `PlanMode`/`buildPlanView`/dal verdetto della pagina. | il tile (oggi `QuestoMeseTile.tsx`, dentro la scheda Accumulo) montato accanto, non dentro, `PianoTile` |
| D2 | Target del piano PER STRUMENTO, indipendenti dai target di Impostazioni. | `PlanPosition.targetPercentage` |
| D3 | La liquidità è sempre `excluded`: B = valore posizioni + L. | `computeTotalPurchases` |
| D4 | L = max(0, Σconti−riserva) + vendite fuori piano (da fare, al controvalore di oggi: D-A9) + E×N; la riserva non si tocca mai. | `computeUsableLiquidity` |
| D5 | Fuori piano → venduti al mese 1, ricavo in L; sovrappesate → mai vendute. | `PlanDisposal`, `computeTotalPurchases` (una posizione sopra target riceve 0 in fase deficit) |
| D6 | Gruppi proxy: un peso, un solo `buyAssetId` compra. | `resolvePositionStates` |
| D7 | Nuovo strumento = asset reale a quantità 0, senza operazione d'apertura. | `AssetDialog` con `createEmpty` (§8, S3) |
| D8 | Calendario S1 salvato all'attivazione; ricalibrazione S3 proposta, mai imposta. | `scheduleInstallments` / `recalibrateInstallment` |
| D9 | Solo quote intere, arrotondate per difetto; il resto va alla rata successiva della STESSA posizione. | `scheduleInstallments`'s `carry` |
| D10 | Il sistema propone gli abbinamenti col ledger; l'utente conferma, corregge o segna a mano. | `accumulationPlanMatching.ts` (§9, sotto) |
| D11 | Traiettoria mese per mese contro i target EFFETTIVI e la banda della pagina; per i mesi chiusi si salva la misura, lo scostamento si ricalcola sempre contro i target correnti. | `projectClassTrajectory`, `buildClassMeasurement` |
| D12 | Al massimo un piano `draft`/`active` per account. | `createDraftPlan` (pre-check) + `selectOpenPlan` |

## Le correzioni di §2 (perché il codice non è quello di una prima lettura ingenua)

- **La banda non è un'impostazione**: è stato di `app/dashboard/allocation/page.tsx`
  (`useState<RebalanceBand>`), passato come prop al tile — la stessa banda che governa Bilanciamento e
  Per classe, mai una seconda banda per l'Accumulo.
- **I target sono quelli EFFETTIVI della pagina** (`targets` di `page.tsx`, che include i target
  derivati dagli Obiettivi), mai `settings.targets` grezzi — altrimenti la traiettoria di D11
  confronterebbe contro un piano che l'utente non vede più.
- **`compareAllocations` è iniettato** (`AllocationCompare`), mai importato dal motore puro: vive in
  `lib/services/assetAllocationService.ts`, che porta Firebase. Il tile passa la funzione reale; i test
  mockano Firebase una volta sola (`__tests__/compareAllocations.test.ts`) e importano quella vera.
- **`exposurePerEuro` non chiama `expandAssetExposure`**: calcola il notional per classe direttamente da
  `composition`/`leverageRatio`, senza toccare `assetExposureUtils.ts` (che importa `calculateAssetValue`
  da un service Firebase). La coerenza fra i due è un test esplicito (`accumulationPlanUtils.test.ts`),
  non un'importazione condivisa.
- **`calculateAssetValue`/`unitPriceEur` sono iniettati** via `PlanDeps`, come fa `buildHoldings` per il
  resto della pagina — mai importati direttamente nel motore puro.
- **Il target di un punto della traiettoria viene da QUEL punto, mai dalla baseline** (PR #4,
  rilievo 1, chiuso 2026-09-19): un punto misurato risolve il target con `resolveTargetPct`
  passandogli la SUA `marketBaseEur`, un punto proiettato lo legge direttamente dal risultato del
  `compare()` di quel punto — mai un target risolto una volta sola all'inizio della funzione.
  Motivo: con un target cash a importo fisso, `compareAllocations` scala il target di OGNI classe
  (non solo cash) sulla base di mercato corrente; congelare il target alla base della baseline lo
  sbagliava non appena la base cambiava (acquisti, entrate stimate, vendite). doc/pac-ate.md §5.9.
- **La proiezione muove anche la cassa del piano** (PR #4, rilievo 2, chiuso 2026-09-19):
  `buildProjectedAssets` non si limita più ad aggiungere le quote pianificate all'asset
  d'acquisto — sottrae anche gli acquisti non eseguiti dai conti sorgente, aggiunge l'entrata
  mensile stimata mese per mese e i ricavi delle vendite non eseguite, pro quota sui saldi live di
  `sourceCashAssetIds`. Prima, la cassa restava ferma mentre il lato acquisti faceva crescere la
  base di mercato dal nulla. doc/pac-ate.md §5.9.
- **Un conto `cash` non è mai una posizione del passo 2** (PR #4, rilievo 6, chiuso 2026-09-19):
  `resolveAllocationRole` legge `tradable` per un conto corrente per default, quindi senza
  l'esclusione `assetClass !== 'cash'` — nel seeder e nei candidati di `AccumulationPlanDialog.tsx`,
  e nel `unassigned_tradable` di `accumulationPlanSchema.ts` — un conto corrente finiva fra le righe
  a peso 0%, e se scelto anche come sorgente del passo 1 il suo valore entrava due volte in B.
- **`unassigned_tradable` segue lo STESSO predicato di valore del seeder/candidati** (PR #4, rilievo
  7, chiuso 2026-09-19): `calculateAssetValue(asset) > 0` nel componente (import Firebase, lecito
  lì), `asset.quantity * unitPriceEur(asset) > 0` nello schema (Firebase-free, §5.0). Prima lo
  schema usava `asset.quantity <= 0`, un predicato diverso — un asset con quantità tracciata ma
  senza prezzo mai recuperato era preteso dal validatore e offerto da nessuna riga: vicolo cieco,
  «Avanti» permanentemente disabilitato.
- **Il toggle «Nel piano / Da vendere» del passo 2 sta ORA nella colonna che lo promette** (trovato
  dal proprietario in un giro guidato, chiuso 2026-09-19): la cella della colonna renderizzava solo
  il testo `ACCUMULO_STEP2_TOGGLE_IN_PLAN`, senza `onClick` — il controllo vero viveva in un
  paragrafo separato SOTTO la tabella, in caratteri piccoli, per le sole righe non raggruppate: da
  UI sembrava semplicemente che non ci fosse modo di marcare uno strumento come «Da vendere».
  `AccumulationPlanDialog.tsx`: la cella del toggle per una riga NON raggruppata (`!grouped`) è ora
  un bottone che chiama `moveAssetToDisposal(asset)`; per un membro di un gruppo proxy resta testo
  semplice (non si vende un solo membro senza prima «Separare», invariato). Il paragrafo duplicato è
  stato rimosso.
- **La striscia classi (D11) ora stampa il peso vero, non solo il suo scostamento** (decisione del
  proprietario, 2026-09-20): la riga primaria (prominente, mono) è "Azioni 105,4% · target 102,0%"
  — i valori assoluti — mentre lo scostamento in pp ("+3,4 pp oggi → +1,3 pp a fine piano") scende
  a riga secondaria, più piccola e sempre muted. Prima era il contrario: l'UNICA cifra stampata
  era il delta, il peso reale della classe non compariva mai nel tile. `describeClassStripItem`
  ritorna `{ label, primary, secondary, note?, outOfBandNow }` invece del vecchio `{ text, note?,
  outOfBandNow }`; `ClassiDelPianoTile.tsx` (ex `AccumuloTile.tsx`) legge `item.label` per il calcolo di `furthestDrift` (prima
  lo estraeva spezzando la stringa `text` — fragile). doc/pac-ate.md §10.2 punto 5.
- **La tabella «Classi mese per mese» del passo 3 (anteprima) segue la stessa regola** (decisione
  del proprietario, 2026-09-20): prima ogni cella portava solo lo scostamento in pp, senza
  nemmeno un'intestazione che dicesse quale colonna fosse quale classe. Ora ogni cella ha due
  righe — il peso assoluto (`currentPct`, primario, warning se fuori banda) sopra la pp
  (`driftPp`, secondario, muted) — e la tabella ha un'intestazione per classe
  (`ASSET_CLASS_LABELS`), nello stesso stile della tabella Calendario appena sopra
  (`text-[9px] uppercase`, scroll orizzontale nel proprio contenitore). `classKeys` (i nomi delle
  classi, stabili lungo tutta la traiettoria perché derivano tutti dagli stessi `targets`) si
  legge UNA volta da `preview.trajectory[0]?.byClass` e guida sia l'intestazione sia l'ordine
  delle colonne di ogni riga. **L'intestazione è colorata col colore della classe** (richiesto dal
  proprietario subito dopo): `classColor(assetClass)` legge lo stesso `ASSET_CLASS_CHART_INDEX` →
  `useChartColors()`/`CHART_COLORS` già usato dalla barra di esposizione appena sopra e da
  `ClassDriftChart`, così una colonna si riconosce per colore contro il grafico, non solo per
  posizione. doc/pac-ate.md §10.3.

## Il tile attivo — forma (2026-09-25, passo 2 della roadmap del fork)

- **Due colonne quando il TILE è largo almeno 720px** (container query `@[720px]:`, non `desktop:`: a
  1440 il tile sta nella pila sinistra di Allocazione, 470px, e su un tablet è a tutta larghezza): a
  sinistra le righe della rata e le vendite fuori piano, cioè cosa FARE questo mese; a destra «Classi
  del piano», dove il piano porta ogni classe. Più stretto, la striscia segue le righe.
- **Una riga di rata è il nome sopra, ticker · quote · importo sotto** (mono, 11px), il nome mai
  tagliato (`line-clamp-2`); lo stato e le azioni stanno a destra, impilati sul telefono e in linea da
  `desktop:`. Un `flex-wrap` sulla riga mandava «Scollega» su una riga sua a 390 (tile da 1179 a
  1598px, misurato sul mirror).
- **Bersagli**: ogni pulsante del tile è `h-11 desktop:h-8` (`TILE_ACTION_CLASS`, `ROW_ACTION_CLASS`);
  erano 28 e 32px anche sul telefono. **«Scollega» e «Segna da rifare» sono ghost** in grigio
  (`ROW_UNDO_CLASS`): annullano una riga chiusa e non chiedono niente, sette pulsanti bordati uno
  sotto l'altro leggevano come sette inviti; restano bordati quelli che chiedono una decisione
  (Conferma, Ignora, Segna eseguita, Salta, Rivedi).
- **La striscia delle classi** (`selectClassStripRows` in `accumulationPlanUtils.ts`): una riga per
  classe — nome, peso di oggi, target — sopra la `TargetTick` di Per classe con un TERZO segno,
  l'anello di fine piano (`projectedPercentage`): pieno = oggi, tacca = target, anello = fine piano,
  detto dalla legenda sotto il titolo. Lo scostamento in pp è la seconda cifra, grigia; **l'ambra
  segna solo una classe fuori banda ORA**, sulla sua riga di scostamento e sul mese di rientro, mai
  l'intera riga. **Una classe DORMIENTE sparisce** (quota nulla oggi, target nullo e nulla a fine
  piano: stessa regola di `isDormantClass` in Per classe) — sul conto del proprietario erano tre
  righe su otto a «0,0% · target 0,0%». Il «Sei a +5,3 pp … su Obbligazioni» della lettura legge
  le STESSE righe: prima le prendeva per posizione da `byClass`, e togliere le dormienti le avrebbe
  sfasate.
- **La barra dei mesi**: un mese chiuso è `--progress-fill` (il foreground di default, ardesia media in
  Lime Frost), non `bg-foreground` — nessuna barra quasi nera (fork-scelte-ui.md § 2).

## §9 — Abbinamento col ledger (`accumulationPlanMatching.ts`)

`matchPlanExecutions(plan, transactions, today)` non scrive nulla: propone. Una riga (installment o
disposal) resta quella che l'utente ha confermato finché non arriva un'azione dalla UI.

- **Candidati rata**: `type === 'buy'`, non baseline, stesso asset della riga, stesso mese
  (`toMonthKey`, fuso Italia — un acquisto alle 23:30 del 31 in orario italiano appartiene comunque a
  quel mese, mai al successivo per un confronto UTC ingenuo). `linkedCashAssetId` in uno dei conti
  sorgente → confidenza `high`; assente → `medium`; presente ma ESTRANEO ai conti sorgente → **non è
  candidato affatto** (non basso, proprio escluso).
- **Candidati vendita** (disposals): `type === 'sell'`, stesso asset, data ≥ `activatedAt` — **nessun
  vincolo di mese**, perché D5 dice «venduti al mese 1» come stima contabile, non come termine ultimo
  reale: la vendita può arrivare più tardi.
- Un id già presente in `transactionIds` di QUALUNQUE riga del piano (anche la riga stessa, se una
  patch lo ha scritto) non è mai più candidato — questo è ciò che rende `Conferma` irreversibile senza
  passare da `Scollega`.
- Più candidati sulla stessa riga si sommano in un solo `LineMatch` (quantità e importo Σ); la
  confidenza combinata è `high` solo se OGNI candidato lo è.
- Stati (`LineUiState`): `executed`/`lostLink` derivano dallo stato salvato (un id sparito dal ledger è
  `lostLink`, mai silenzioso); `skipped` è terminale; un `planned` con un match diventa `toConfirm`; un
  `planned` senza match E prima del mese corrente è `late`; altrimenti `todo`. Per una disposal, «mese
  corrente» è sempre il mese 1 del piano (D5): `late` significa «il piano è oltre il primo mese e la
  vendita non risulta ancora».
- **Il quarto parametro `transactionsLoading`** (PR #4 review, rilievo 5, chiuso 2026-09-19): finché
  `useAssetTransactions` è in volo, `transactions` arriva `[]` — indistinguibile da un ledger
  genuinamente vuoto — e senza questo parametro OGNI riga già `executed` con `transactionIds`
  leggeva `lostLink` per un frame (il bottone «Rivedi» lampeggiava a caso). Il chiamante passa
  `transactionsQuery.isLoading`; di default è `false`, quindi ogni altro chiamante (i test) resta
  invariato.

**Il tile (§10.2 punto 4)** usa questi stati per decidere le azioni, non il proprio `InstallmentLineStatus`
grezzo:

| Stato | Azioni |
| --- | --- |
| `todo` | nessuna — il tile non anticipa una conferma prima che il ledger la proponga |
| `toConfirm` | Conferma (scrive `transactionIds`/quantità/importo dal match) · Ignora |
| `executed` (con `transactionIds`) | Scollega (torna `planned`, pulisce i campi collegati) |
| `executed` (manuale, senza `transactionIds`) | Segna da rifare |
| `late` | Segna eseguita a mano · Salta |
| `skipped` | nessuna |
| `lostLink` | Rivedi (apre il Calendario sulla rata) per una installment line; Scollega per una disposal — il Calendario non ha una vista disposals |

**«Ignora» non scrive nulla** (2026-09-18, S5): nessun campo dello schema registra un match rifiutato,
quindi la scelta vive in uno `Set` locale del tile e sparisce a un reload — a quel punto il candidato
viene riproposto. È una scelta deliberata (niente schema in più per un caso che l'utente può ririfiutare
in un secondo), non un difetto.

**Le vendite fuori piano hanno una loro sezione nel tile** («Vendite fuori piano», sotto le righe della
rata): senza di essa un piano con almeno una disposal non avrebbe mai un modo, da UI, di farla
transitare da `planned` a `executed`/`skipped` — e `isPlanDone` richiede `disposalsClosed`, quindi il
piano non avrebbe mai potuto chiudersi. Stessa vocabolario di stati, `setDisposal` invece di
`setInstallmentLine`; il form manuale ha solo l'importo (una disposal non ha una quantità pianificata,
solo un ricavo stimato).

## Passo 2 — Manuale / Ottimizzato (doc/weight-optimizer-ate.md §9)

Un `SegmentedPill` sopra la tabella dei pesi (`Manuale` di default). **Ottimizzato SOSTITUISCE
l'intero corpo del passo** — tabella, righe di vendita e i controlli di raggruppamento inclusi —
con `OptimizerPanel`; tornando su Manuale il corpo riappare identico, coi valori correnti della
bozza (nessuno stato perso: il selettore cambia solo COSA si vede, mai il `draft`). La riga
"Totale" e la sua nota restano visibili in entrambe le viste, perché contano sempre sul
`draft.positions` corrente qualunque sia stata la via per arrivarci.

`OptimizerPanel` (`components/allocation/OptimizerPanel.tsx`) è spento con una sola riga e un link
a Impostazioni quando `idealAllocation` non è attiva; acceso, mostra il riepilogo degli obiettivi
(la STESSA `describeIdealAllocation` del tile di Impostazioni — un solo posto dove si legge un
`IdealAllocationSettings`), il selettore Raggiungibile/Ideale, e — dopo **Calcola** — la tabella dei
pesi proposti più il rapporto per obiettivo, i conflitti e gli avvisi (`lib/utils/{weightOptimizer,
weightOptimizerNarrative}.ts`, doc/guide/ottimizzatore.md). I candidati sono le posizioni della
bozza (le righe "Da vendere" non esistono in `draft.positions`, quindi sono escluse per
costruzione, non da un filtro esplicito); la base B somma i loro valori correnti (`resolvePosition
States`) più la liquidità L del passo 1. "Usa questi pesi" scrive `targetPercentage` di ogni
posizione e torna su Manuale; in modalità Ideale con un peso proposto sotto il posseduto, chiede
prima una conferma INLINE (mai una modale annidata: DESIGN.md → The Modal-Is-A-Tile Rule) — il PAC
non vende, quindi quella posizione riceve zero acquisti fino al prossimo passo.

**Lo snapshot** (`AccumulationPlan.optimizerSnapshot` / `AccumulationPlanDraft.optimizerSnapshot`)
si scrive SOLO da "Usa questi pesi" — mai da un salvataggio della bozza in sé — e resta anche se
l'utente poi ritocca un peso a mano: documenta da dove si è partiti, non lo stato attuale. Il passo
3 lo mostra come una riga quando presente (`describeOptimizerSnapshot`, confronta i pesi dello
snapshot con `draft.positions` corrente e aggiunge «, poi modificati a mano» solo se differiscono
di oltre 0,01 punti).

**Una bozza può nascere già seminata dallo strumento a sé di Allocazione** (§4,
doc/guide/ottimizzatore.md, `ComposizioneIdealeTile` → `IdealCompositionDialog`, "Crea un PAC con
questi pesi"): `AccumulationPlanDialog` accetta una prop opzionale `seedDraft` (`{ positions,
optimizerSnapshot }`), usata SOLO quando si apre su una bozza NUOVA (`plan === null`) — al posto di
`seedPositionsFromAssets(allAssets)` — e mai quando si modifica un piano esistente. Senza la prop il
comportamento è identico a prima: nessun chiamante diverso da `ComposizioneIdealeTile` la passa.

## Deploy della regola Firestore

(Dall'A2 anche `modelPortfolios`, doc/guide/ottimizzatore.md.) `firestore.rules` porta il blocco `accumulationPlans` da S2 (`match /accumulationPlans/{planId}`,
stesso schema di `pensionContributions`: lettura/scrittura per chi accede all'account, `userId`
immutabile in update). **Il deploy delle regole NON avviene con Vercel**: va fatto a mano dalla console
Firebase (Firestore → Regole → incolla il contenuto di `firestore.rules` → Pubblica) prima di poter
creare un piano in produzione — nessuna pipeline di questo repo lo fa per conto dell'utente.

## La scheda «Accumulo» (A1, doc/pac-ottimizzatore/README.md § RV1–RV6)

- **Dov'è.** `app/dashboard/allocation/page.tsx` ha due schede (`PageTabs`, `?tab=`): «Bilanciamento» (predefinita) e
  «Accumulo» (`AccumuloTab`). Il vecchio `AccumuloTile` è diviso in `QuestoMeseTile` (bozza · rate · concluso, con le
  righe e le vendite fuori piano), `ClassiDelPianoTile` (grafico mese per mese + barre oggi → fine piano) e
  `AccumuloVuotoTile` (stato vuoto, RV4); `AccumuloTab` possiede la lettura del piano (`useOpenAccumuloPlan`), l'abbinamento
  col Registro, la traiettoria e il verdetto, così verdetto e tile non possono contare cose diverse. Gli stati
  loading/failed sono della scheda, non dei tile.
- **Verdetto** (`buildAccumuloVerdict`, `lib/utils/accumuloSummary.ts`; le parole in `accumulationNarrative.ts`): cinque stati
  (nessun piano · bozza · attivo · concluso, più «in ritardo» nel titolo). Importi interi, senza decimali. Con la riga di
  rientro in banda (RV5) in coda alla frase del piano attivo.
- **Clausola del PAC nel verdetto di Bilanciamento (PO3).** `AllocazioneVerdictInput.pac` (da `summarizePacMonth`): con un
  piano ATTIVO e non concluso, al posto della frase di Versa: «il piano di accumulo compra questo mese 3134 € in 4
  strumenti» / «la rata di ottobre del piano di accumulo è chiusa». Senza piano la frase è identica a prima. Il Piano ›
  Versa non cambia. Una bozza non propone niente: non entra nel verdetto.
- **Traiettoria (PO15).** `ClassDriftChart` prende `selectedIndex` + `onSelect`: cursore con puntatore e frecce
  (`stepTrajectoryCursor`, un solo Tab per il grafico), riga di lettura sotto, legenda. Senza quei due prop è il grafico di
  prima (Calendario, passo Anteprima). `describeBandReentry` dice quando ogni classe rientra in banda **a prezzi di oggi**:
  «dal mese N» nelle bozze, il mese in lettere nel piano attivo.
- **Stato vuoto (RV4).** L'anteprima parte dai pesi del **portafoglio modello** se c'è (A2), altrimenti da quelli di oggi
  (`buildAccumuloPreview`, `weightsFrom: 'model' | 'today'`; strumenti acquistabili, riserva 10.000 €, 12 rate, nessuna
  entrata). «Apri il portafoglio modello» porta ad Allocazione › Strategia (`STRATEGIA_MODEL_HREF`, `#portafoglio-modello`; prima di RU8 scorreva fino al tile nella scheda). Il
  verdetto «senza piano» dice «verso il portafoglio modello» solo se il modello esiste (`hasModel`).
- **Obiettivi (RV6, D-A6).** Si modificano in `ObiettiviDialog` (aperto dal tile o da `?obiettivi=1`, che da RU8 legge e toglie `StrategiaTab`:
  il tile Criteri del modello è in Strategia): la bozza è locale, «Prova» gira `runOptimizer` in modo Ideale e non scrive, «Salva gli obiettivi» scrive
  `{ idealAllocation }` con `setSettings` **senza `targets`**, cioè con la catena a merge: nient'altro del documento
  cambia (`settingsRoundTrip.test.ts`). Il modulo è `IdealAllocationTile` in modalità `bare`; i suoi dati di contorno (classi
  con sottocategorie, lacune del secondo livello, strumenti acquistabili) vengono dai target SALVATI
  (`lib/utils/idealAllocationEditor.ts`), non più dal modulo dei target di Impostazioni. Con un portafoglio modello salvato
  il tile mostra le barre target → raggiunto (`ObjectiveBars`) e la prima frase dei conflitti, lette dallo snapshot del
  modello (A2); senza snapshot, l'elenco a parole di prima. «Prova» considera anche gli strumenti da valutare del modello.

## Il portafoglio modello (A2, doc/pac-ottimizzatore/README.md § RM1–RM4)

Un solo set di pesi di mercato per strumento, salvato in `modelPortfolios/{ownerId}` (D-A1), da cui un PAC parte (RP1, A3: sotto,
§ Il PAC dal modello; «Crea un PAC con questi pesi» del modale di «Ricalcola» resta come seconda entrata). Tutto — tipi, regola, tile, «Ricalcola», «Modifica a mano», strumenti da valutare, barre —
è in doc/guide/ottimizzatore.md § Il portafoglio modello. **La regola Firestore va pubblicata a mano** (sezione sopra: la
stessa console, ora con anche `match /modelPortfolios/{ownerId}`).

## Il PAC dal modello, rivedere, registrare (A3, doc/pac-ottimizzatore/README.md § RP1–RP8)

- **Da dove parte (RP1).** `AccumulationPlanDialog` riceve `model`: una bozza NUOVA parte dai pesi del modello
  (`applyWeightsToPositions` su `seedPositionsFromAssets`: gli strumenti posseduti fuori dal modello restano a 0%, così
  restano righe da decidere; i candidati a 0 quote entrano solo se hanno peso) e copia il suo `optimizerSnapshot`. Il
  passo Target ha «Parti da»: **Portafoglio modello** (solo se esiste) · **Pesi di oggi** (`marketWeights`, due decimali,
  Σ 100) · **Ricalcola** (il pannello Ottimizzato). I pesi sono una copia modificabile: il modello non si tocca.
- **Vendite parziali (RP2).** `PlanDisposal.quantity?` (intero) e `monthIndex?` (assente = 1). `proceedsOfDisposal` =
  `quantity × prezzo`; una vendita ancora da fare vale SEMPRE il controvalore di oggi (D-A9): `computeUsableLiquidity`,
  la traiettoria e la riga del tile (`displayedProceedsOfDisposal`) non leggono `estimatedProceedsEur`, che «Rivedi il
  piano» riscrive al valore di oggi sulle vendite aperte che tiene; quote già vendute senza collegamento contano 0; `resolvePositionStates(…, disposals)` toglie dal valore della posizione le quote ancora in vendita
  (non eseguite né saltate); `buildProjectedAssets` toglie `quantity` quote dal mese `monthIndex`. Lo schema: vendita
  totale di un membro di una posizione → `disposal_full_on_position`, quantità non intera o ≤ 0 → `disposal_quantity`;
  una vendita PARZIALE di un membro non è un `duplicate_asset`. Nel passo Target «Tieni | Vendi» ha la sua intestazione e,
  sotto «Tieni», «Vendi quote» (vuoto = nessuna vendita). «Con vendite mirate» semina le vendite
  (`seedDisposalsFromSale`: `floor(€ / prezzo)`, mai tutte le quote di una posizione, peso 0 = vendita totale fuori piano).
- **Rivedi il piano (RP4, D-A3).** Solo su un piano `active`: `buildRevisedPlan` riscrive dal **primo mese intatto** `k`
  (nessuna riga `executed`/`skipped` né `transactionIds`); le rate 1..k−1 restano identiche, misure comprese; `baseline` non
  cambia; `months = (k−1) + mesi restanti` (1..60, altrimenti `months_range`); le vendite nuove hanno `monthIndex = k`,
  una per strumento (`duplicate_asset`); `revisions[]` ricorda com'era (`fromIndex`, mesi, entrata, riserva). Lo stesso
  editor in modalità `revise`: passo 1 chiede i «Mesi restanti», la prima rata è fissa, i conti sorgente si cambiano e le
  vendite salvate non ancora eseguite si tolgono o si rimandano (AL11, sotto); il salvataggio è `revisePlan` (in `runTransaction`, rilegge e rivalida). Un mese
  a metà (una riga eseguita) NON si rivede: si riscrive dal successivo.
- **Registra (RP5).** `TransactionDialog` ha `prefill` e `onCreated` (opzionali, ignorati in modifica). La riga della rata
  («Registra», su `todo`/`late`) apre un acquisto già compilato (quote pianificate, primo conto sorgente con saldo
  sufficiente, nota «PAC «nome», rata i di N»); salvato, la riga diventa `executed` con l'id restituito
  (`buildRegisteredLinePatch`: quote × prezzo EUR, commissioni escluse come nell'abbinamento). Stesso per le vendite.
- **Ricalibrazione in riga (RP3).** `shouldProposeRecalibration`: la proposta compare nel tile se la riserva è sotto o una
  riga cambia di almeno una quota, e se le quote suggerite non sono quelle che «Lascia così» ha ricordato
  (`Installment.recalibrationDismissed`). «Applica» = `applyRecalibration` (azzera il ricordo). Il bottone «Ricalibra rata»
  e `AccumulationRecalibrateDialog` non esistono più.
- **Piani conclusi (RP6)** (`PianiConclusiTile`, `summarizeClosedPlan`): nome · periodo · rate chiuse («2 / 3 · interrotto») ·
  investito su `L` all'attivazione · scostamento maggiore all'ultima misura contro i target di oggi, per CLASSE («+0,6 pp su
  Azioni»; «—» senza misure). **«Riattiva» (AL12, D-AL2)**: su un piano `cancelled` con `closedAt` da meno di 30 giorni e
  nessun altro piano aperto (`canReactivatePlan`, `PLAN_REACTIVATION_DAYS`), bottone armato (due click) →
  `reactivatePlan(ownerId, planId, today)`: in `runTransaction` rilegge il piano e ricontrolla le condizioni, `status:
  'active'`, `closedAt` tolto. «Nessun altro piano aperto» si legge subito prima della transazione (il client non fa query
  in transazione). Un piano `completed` non si riattiva; le rate dei mesi passati tornano `late` per l'abbinamento.
- **Entrata suggerita (RP7).** Al passo 1, `suggestMonthlyInflow` (risparmio annuo del Cashflow ÷ 12, per difetto alle decine)
  con «Usa»; mai riempita da sola; nessuna riga con risparmio 0.
- **Una sola «rata» (AL13).** «Rata di ottobre: 4207 €» è la rata del mese (tile, verdetto, pannello del passo Target); la
  media si dice con il primo mese (`describeInstallmentAverage`: «in media 4455 € al mese; la prima, ottobre, 4207 €», nel
  pannello del passo Target e nella sintesi del passo 3). Il passo 1 non ha ancora pesi: L ÷ N si chiama «Liquidità per mese».
- **Parole (RP8).** «Liquidità per mese» (passo 1), «Entrate nei N mesi», «Liquidità da spendere»; colonne Strumento · Tieni o vendi · Oggi ·
  Target · Da comprare · Al mese (euro con le quote sotto, tutto sulla base B del passo); «Raggruppa due strumenti» sotto la
  tabella accende le caselle (non più davanti a ogni nome).

## Difetti chiusi (A0, doc/pac-ottimizzatore/README.md § B1–B5)

- **B1** «Crea un PAC con questi pesi» passa da `toModelWeights` (`lib/utils/modelPortfolio.ts`, RM2): un `frozen`,
  un `excluded` e un conto di liquidità (`type: 'cash'`) restano fuori, i pesi rimasti si riscalano a 100 e il modale
  dice cosa è rimasto fuori e perché.
- **B2** l'avviso di riserva del tile attivo somma i soli conti sorgente del piano (`summarizeReserve`).
- **B3** il Calendario mostra l'errore di scrittura (`describeWriteError`) in una riga `role="alert"` del modale.
- **B4** i bottoni dei modali del PAC e dell'ottimizzatore sono `h-11 desktop:h-8` (44 px a 390).
- **B5** il riquadro della bozza si chiama «Liquidità da spendere» e mostra `availableNowEur`.

## Limiti noti

- **Un asset creato a quantità 0 (D7) è visibile in Patrimonio prima ancora del primo acquisto**: non
  c'è modo di nasconderlo finché il Registro operazioni non registra un `buy` — è lo stesso
  comportamento di un asset "vuoto" creato fuori dall'Accumulo, non una regressione della feature.
- **Un asset `frozen` (allocationRole) resta fuori dalla base del piano** (B = posizioni del piano + L,
  D3): il piano non lo vede né come sorgente né come target, anche se conta nel denominatore della
  pagina Allocazione.
- **Una sola spec Playwright, e solo per lo stato «nessun piano»** (`e2e/allocation.mobile.spec.ts`,
  2026-09-25: «Crea piano» ≥ 44px a 390): nessun fixture semina un piano, quindi le righe della rata, la
  striscia delle classi e le due colonne si verificano sul mirror (`npm run mirror:seed`, che dal
  2026-09-25 copia `accumulationPlans`), non nella suite.
- **`recalibrateInstallment` non scrive**: propone soltanto; `applyRecalibration` (chiamata dal tile)
  sostituisce le righe ancora `planned` della rata, quelle già `executed` restano intatte.
- **L'Ottimizzato tocca solo i pesi**: non aggiunge, rimuove o raggruppa posizioni — quello resta un
  gesto Manuale. Un cambio di struttura fatto DOPO "Usa questi pesi" (un nuovo asset, un
  raggruppamento) non invalida lo snapshot: resta la fotografia di quando è stato calcolato.
- **Il modello di cassa del piano è indipendente dal target cash di Impostazioni**:
  `plan.liquidity.reserveEur` (mai toccata, D4) e il target `cash` a importo fisso di Impostazioni
  (quello che `compareAllocations` scala nella traiettoria di D11) sono due numeri distinti che
  l'app non concilia — un piano può spendere la cassa fino alla SUA riserva anche quando
  l'Allocazione vuole tenerne di più da parte per il target. La traiettoria lo mostra semplicemente
  come una classe cash sotto target (drift negativo) a fine piano, mai come un conflitto esplicito
  fra i due numeri: non è un bug della proiezione (§5.9 la calcola correttamente contro il saldo
  REALE che risulterebbe), è che i due concetti non si parlano.

## A4 «aderenza al render» (2026-10-07)

`doc/pac-ottimizzatore/confronto-spec-implementazione.md` § 1–2 chiuso contro `render-accumulo.html`:

- **Passo Target**: `PlanDraftSidePanel` accanto alla tabella (rata, composizione di `L`, «Pesi a 100,0%», classi a fine piano, leva, grafico con cursore); il ricalcolo parte 300 ms dopo l'ultimo tasto (`settledDraft`). Il raggruppamento non ha caselle: in modalità «Raggruppa» il nome è un bottone `aria-pressed`. La riga in vendita dice il ricavo al mese 1.
- **Portafoglio modello creabile a mano**: «Modifica a mano» è attivo senza modello e parte dai pesi di oggi (`seedModelFromToday`: strumenti acquistabili con valore). «Aggiungi strumento da valutare» resta legato a un modello salvato. La frase sulle vendite mirate è dinamica solo nella prima metà (chi resta sopra il modello): il tetto di tasse e l'importo venduto si calcolano in «Ricalcola», mai nel tile.
- **Anteprima dello stato vuoto** con l'entrata suggerita da RP7 (`monthlyInflowEur`); il verdetto senza piano conta solo i conti di liquidità.
- **Scheda**: due pile indipendenti (Questo mese + Modello · Classi + Obiettivi); testo accanto ai titoli; il rientro in banda sta solo nel verdetto; chip di stato (Registrato · Da confermare · Da fare), Registra e Conferma pieni, ordine Ignora · Conferma; proposta, righe, barra dei mesi; footer Calendario · Rivedi · Interrompi con «riserva intatta»; Piani conclusi in tabella.
- **Obiettivi**: con un piano aperto le barre sono il suo stato a fine piano (`evaluateObjectivesAt`, profili letti dal tile). Gli obiettivi di classe sono UNA riga senza barra («Classi · scarto max X pp»: il resto è nel tile Classi del piano); le altre barre sono piene in `--hero-series` (il colore del patrimonio di Storico) su 4px, con la tacca del target, mai il colore delle classi. Sotto le barre, in un riquadro, il primo conflitto del modello salvato (`describeConflictReading`), anche con un piano aperto.

### Collaudo guidato di A4 (2026-10-07)

- **Editor, passo 1**: «Nome del piano» (bloccato in revisione: la revisione non lo salva), «Seleziona tutti / Nessuno» sui conti; i campi numerici si possono svuotare (`DraftNumberInput`: vuoto = valore di riserva, al blur torna la cifra).
- **Editor, passo 2**: «Parti da» ha sempre una voce attiva e una riga che dice da dove vengono i target. «Piano attuale» (solo su un piano esistente) riporta pesi e vendite di quando l'hai aperto; senza modello né piano si parte dai «Pesi di oggi» applicati davvero. «Oggi» è il peso tra i soli strumenti del piano (Σ 100%, senza la liquidità da investire): con «Pesi di oggi» Target = Oggi. Tieni → Vendi → Tieni ridà la riga col suo peso (`keptPositions`) e la riga non cambia posto (`rowOrder`); Vendi attivo nel colore VENDI, Tieni nel colore COMPRA. «Distribuisci il resto» (`redistributeRemainder`) porta la somma a 100,0% in proporzione ai pesi. Sotto i 640px «Al mese» sparisce.
- **Editor, passo 3**: la lettura del dialogo è la sintesi («N rate da circa X € · copre il Y% · leva Z×»); pesi a fine piano in tabella (oggi → fine · target · scarto, ambra oltre 0,5 pp); calendario coi ticker; classi mese per mese come tabella (solo le classi con peso o target) — il grafico sta già nel pannello del passo 2 e in Classi del piano. I passi 1 e 2 hanno una frase propria al posto del titolo ripetuto.
- **Stato vuoto**: lettura sulla liquidità dei conti, anteprima in un riquadro («Con una riserva di X e Y al mese, N rate da Z porterebbero:», classi su una colonna con il target scritto), «Cosa fa / Cosa non fa» in frasi.
- Restano fuori: M8 (link «vedi Accumulo» in Bilanciamento); il verdino di campi e pulsanti secondari in Lime Frost chiaro è del tema (scheda Todoist a parte).

## AL1 «difetti e parole» (2026-10-16)

`doc/allineamento/README.md` § 9.1, onda 1:

- **La testa di un gruppo è lo strumento che compra** (R1): `orderGroupMembers(position)` (`accumulationPlanUtils.ts`) mette `buyAssetId` per primo; il passo Target disegna la testa su quel membro (oggi %, target, da comprare e quote al SUO prezzo) e l'altro «non riceve acquisti»; `confirmGroup` salva i membri già ordinati. Prima la testa era l'indice 0 della lista, e un gruppo `[vecchio, nuovo]` mostrava le quote sul prezzo del vecchio.
- **Il Calendario scrive le classi per nome** (R2): `ASSET_CLASS_LABELS`, solo le classi con peso o target (`liveClassEntries`, la regola della tabella del passo 3); mai la chiave Firestore. I bottoni di riga sono `h-11 desktop:h-7` (R3).
- **Le parole**: il modale di «Ricalcola» si intitola «Ricalcola il portafoglio modello» (R8); l'intestazione di Allocazione sulla scheda Accumulo dice «pesi dal portafoglio modello» (o «dai pesi del piano» senza modello) e non porta «Modifica target», che scrive i target di Impostazioni che la scheda non legge (R9).

## AL2 «Rivedi il piano completo» (2026-10-16)

`doc/allineamento/README.md` § 9.2, onda 2, D-AL1 (il caso: un gruppo DBMFE + MFEH, compra MFEH, tenendo le 138 quote del vecchio):

- **Raggruppa e Separa anche in revisione** (AL8): le funzioni pure `groupPositions` / `separatePosition` (`accumulationPlanUtils.ts`) servono creazione e revisione. La struttura nuova vale dal primo mese intatto `k` (la regola di `buildRevisedPlan`, che accetta qualsiasi `positions`); le rate 1..k−1 restano com'erano, con i loro `positionId`. Il gruppo prende l'id della posizione dello strumento che compra, e Separa lo restituisce allo strumento che compra: le righe già chiuse restano di quella posizione. Le righe di una posizione che non esiste più si leggono col nome dello strumento (`installmentLineLabel`, usato dal Calendario), mai con l'id.
- **«Sostituisci»** (AL9): su una riga del passo Target (la testa, se è un gruppo) sceglie lo strumento che compra al posto di quello di prima o ne crea uno (`AssetDialog` vuoto). Il selettore è un popover ancorato al bottone della riga (D1, collaudo 2026-10-17: prima si apriva sotto la tabella e al clic non si vedeva nulla); durante «Nuovo asset» resta aperto lo stato, non il popover. `replaceBuyAsset(positions, positionId, newAssetId)`: un singolo diventa il gruppo `[nuovo, vecchio]`, `buyAssetId` = nuovo, stesso peso, `label` = nome del nuovo; su un gruppo cambia il membro che compra (un membro, o uno strumento da fuori che entra nel gruppo). Nulla si vende: il vecchio resta nel gruppo con le sue quote. La posizione prende un id nuovo (le righe chiuse nominano il vecchio strumento). Si annulla con «Separa». Rifiutato se il nuovo strumento è già in un'altra posizione.
- **Strumenti senza valore raggiungibili** (AL10): sotto la tabella del passo Target, «Aggiungi uno strumento» (`listAddableAssets`): `tradable`, non conti, non già nella bozza (posizione o vendita), anche a 0 quote; in testa i mai comprati (il Registro letto con `useAssetTransactions` mentre il passo è aperto; con il Registro non letto nessuno è «mai comprato»), poi gli azzerati, poi i posseduti. Uno strumento creato e abbandonato con la bozza resta un asset a 0 quote: lo si ritrova qui. «Ricalcola» e «Prova» degli obiettivi valutano anche gli strumenti del piano aperto (`planMemberAssetIds`), oltre a quelli del modello. Il seeder non cambia: le righe automatiche restano gli strumenti con valore.
- **Conti e vendite in revisione** (AL11): `PlanRevisionInput` aggiunge `sourceCashAssetIds` (i conti sorgente, modificabili), `removedDisposalAssetIds` (vendite salvate non eseguite tolte) e `movedDisposalMonthIndexes` (spostate a una rata da `k` all'ultima, altrimenti `sale_month_range`). Una vendita è «aperta» se `planned` e senza `transactionIds` (`isOpenSavedDisposal`); una eseguita o collegata resta com'è. `diffRevisionDisposals(plan, draftDisposals)` legge la lista dell'editor: una vendita aperta assente è tolta, con le quote cambiate è tolta e rifatta come nuova (`monthIndex = k`), con un altro `monthIndex` è spostata. Nell'editor la riga «Vendi» di una vendita salvata ha «Vendi a» (il mese) e «Tieni» la toglie; «già in vendita» resta solo per le eseguite. La prima rata resta fissa (è `k`).

## AL4 «Il modello comanda» (2026-10-16)

`doc/allineamento/README.md` § 9.4, onda 3, D-AL3: il portafoglio modello governa i pesi per strumento, il PAC ne è l'esecuzione nel tempo.

- **Dal piano al modello** (AL14): con un piano ATTIVO e nessun modello il tile Portafoglio modello offre «Usa i pesi del piano» (`planPositionsToModelWeights`: una riga per posizione, il peso sul buyer, i gruppi con i loro membri; una posizione a 0 resta fuori; `origin: 'manual'`, lo snapshot del piano se c'è). Il passo 3 dell'editor (attivazione e revisione) ha «Aggiorna anche il portafoglio modello», acceso quando il modello manca o differisce (`comparePlanToModel`), spento in demo; il modello si scrive DOPO il piano: se la scrittura fallisce il piano resta scritto, l'editor resta aperto sulla riga d'errore («Il piano è salvato, ma il portafoglio modello non si è aggiornato: …») e offre solo «Chiudi».
- **Divergenza** (AL15): `comparePlanToModel(positions, model)` conta gli strumenti con uno scarto di peso > 0,5 punti, quelli in uno solo dei due (peso > 0), il gruppo o il buyer diversi; un candidato a 0 nel modello non è una differenza. Con almeno una, il tile Questo mese ha una riga «Il piano differisce dal portafoglio modello su N strumenti.» con «Rivedi dal modello», che apre la revisione con i pesi e i gruppi del modello già applicati (`reviseFromModel`, «Parti da › Portafoglio modello»; «Piano attuale» riporta indietro).
- **Il PAC eredita i gruppi** (AL16): `applyModelToPositions` (usato dal «Parti da › Portafoglio modello» e dalla bozza nuova) fonde in UNA posizione i singoli che il modello raggruppa — il buyer è la testa, la posizione tiene l'id se già era quel gruppo — e poi applica i pesi. Un gruppo il cui membro sta in una posizione che esce dal gruppo non si applica: non spezza ciò che l'utente ha costruito. Versa e Ribilancia non cambiano (D-AL4): la sostituzione la dirà la riga di AL17.


## Composizione mobile (tappa A, 2026-10-18)

`doc/contributi-upstream/composizione-mobile.md` § 3 e § 8, D-CU13–D-CU20. Sotto `desktop:` la scheda è composta come le pagine condivise (verdetto · striscia · LA tessera aperta · «Il resto della pagina»); a 1440 è la griglia di sempre. Il telefono mostra meno, mai altro.

- **Il verdetto si taglia alla prima frase** (`splitVerdict`, la Binding-Clause Rule): con un piano attivo e una banda da rientrare, la frase del rientro («il rientro nella banda») passa dietro «Il perché»; la lettura resta intera. `resolveAccumuloVerdictInput` / `describeAccumuloVerdict` (`accumuloSummary.ts`) separano l'input dal testo; `buildAccumuloVerdict` è il wrapper di prima.
- **La striscia** (`selectAccumuloStrip`, solo con un piano attivo): «Rata di {mese}» (apre Questo mese), «Investito» (apre Classi del piano; manca senza traiettoria) e «{Classe} sopra|sotto» in punti (la classe più lontana dalla banda; «tutte in soglia» se nessuna). **Scarto dallo spec**: la terza cella apre «Il perché» e non Classi del piano, perché `validateStrip` vieta due celle sulla stessa sezione.
- **LA tessera** è Questo mese (o lo stato vuoto, senza piano). Le righe chiuse, in ordine DOM (`resolveAccumuloSections({ hasClasses, hasClosedPlans })`): Classi del piano (solo se c'è la traiettoria), Piani conclusi (solo se ce ne sono). Portafoglio modello e Criteri del modello sono in Allocazione › Strategia da RU8 (2026-11-23, doc/guide/allocazione.md § Strategia); una chiave ricordata di quelle righe si ignora. Id in `ACCUMULO_SECTION_IDS` (`accumulationNarrative.ts`, riesportato da `accumuloSummary.ts` per evitare un ciclo di import). Le risposte della riga chiusa (`describeAccumuloClosedAnswers`, in orizzontale nel tablet): «differisce su N strumenti» / «allineato al piano», «rientro a {mese}», «{n} criteri», «ultimo a {mese}»; l'`aside` è senza cifre. Memoria per dispositivo: `mobile-sections:allocation:accumulo`.
- **A 1440** le due colonne sono posizionate sulla griglia (`desktop:row-start-*`, `desktop:self-start`, `desktop:grid-rows-[auto_1fr]` con un piano) e la colonna destra è una scatola `contents desktop:row-span-2 desktop:flex-col`: stesso precedente di Storico. Tutte le righe sono fratelli di UN indice, quello che serve allo stage in orizzontale.
- **Il grafico Classi del piano non cambia**: è un SVG a viewBox 600, a 390 è già ~125 px; lo spec prevedeva un `min-h`, qui superfluo.
- **Il fixture del censimento** (`scripts/seedCensusE2E.mts`, `seedAccumulo`) ha un portafoglio modello (3 strumenti) e un piano attivo di 12 rate, la terza aperta (rata 606 €); cambia la clausola «pac» del verdetto di Bilanciamento e quindi le voci di Allocazione. Le voci `allocazione-accumulo` e `fire-proiezione` di `perf/mobile-budget.json` (D-CU19) si scrivono dopo la prima misura sul Mac, con `raisedBy` «prima misura»; `__tests__/mobileSurfaces.test.ts` le pretende ai tre viewport.
- **E2E**: `e2e/accumulo.mobile.spec.ts`, `e2e/accumulo.tablet.spec.ts` (fixture `e2e/accumuloFixture.ts`, scritto via REST sull'emulatore), più il test 1440 in `e2e/allocation.spec.ts`.

## Il piano diviso tra i portafogli (2026-12-23)

Decisioni D-PF16–D-PF21 in `doc/portafogli/README.md`. Senza `AccumulationPlan.split` non cambia nulla.

- **Calcolo**: `lib/utils/accumulationPlanSplit.ts` (voci, candidati, unione degli acquisti, lettura del piano);
  `schedulePlan` e `computeTotalPurchases(…, split)` in `accumulationPlanUtils.ts` girano una volta per portafoglio, poi
  `mergePurchases` fa UNA riga per strumento. Le righe di un piano diviso non hanno una posizione: `positionId` è
  `buy:{assetId}` e le posizioni stanno in `portions`. Chi legge le righe per posizione passa da lì.
- **Quote**: `usePlanDeps` dà al motore `fractionOf` (`buildPortfolioSplit`); finché il Registro non è letto la scheda resta
  in caricamento, perché con le frazioni a zero ogni cifra sarebbe falsa.
- **Editor**: `PlanSplitSteps.tsx`. Con la divisione `draft` è derivato: lo stato ricorda solo percentuali e strumenti scelti,
  quindi «Rivedi il piano» prende sempre i target di adesso.
- **Scheda**: `PortafogliDelPianoTile` al posto di Classi del piano; niente grafico delle classi nel Calendario, niente
  confronto col modello, niente scostamento finale in Piani conclusi: il target unico non giudica un piano diviso.
- **Ricalcolo**: `canRecalibrate` lo propone solo finché della rata non è registrato nulla: il calcolo non sa cosa ha già
  comprato quella rata e «Applica» ripeterebbe l'acquisto. In un piano non diviso il difetto resta (da correggere a parte).
- **Tornare a un piano solo**: `split` assente nella revisione toglie il campo salvato (`deleteField`), mai lo conserva.
- **Prove**: `accumulationPlanSplit.test.ts`, `e2e/accumulo.portafogli(.mobile).spec.ts`
  (`npm run e2e:seed:portafogli -- assigned`).

Limiti: uno strumento composto (con più classi) conta per le sue parti ma non si propone come acquisto; la divisione è a quote
intere, quindi con strumenti cari i mesi si scostano dalle percentuali e il resto si recupera nelle rate dopo.
