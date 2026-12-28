# Revisione di Cashflow (dossier)

> Card Todoist «review Cashflow» (Backlog → Spec pronta il 2026-12-15). Ricerca e schizzi in tre thread del
> 14–15 dicembre 2026 («Ripensare la sezione Cashflow», parti 1–3); decisioni D-CF1–D-CF17 confermate dal
> proprietario il 2026-12-15 alle 20:21; D-CF18–D-CF25 prese nel thread di specifica lo stesso giorno; D-CF26–D-CF32
> (quota dei budget annuali) nel thread «Definire la quota mensile dei budget annuali» lo stesso giorno alle 23:36;
> D-CF33 (P5) dal proprietario nel thread di CF6 il 2026-12-15 alle 23:46; D-CF34 (tetto superato dentro la
> cornice) nello stesso thread il 2026-12-16 alle 09:02; D-CF35 (P1, 1440 senza Andamento) nel thread di CF10 il
> 2026-12-16 alle 12:07. D-CF36–D-CF40 (ritocchi prima del giro Mac) nel thread «Rifinire Andamento e budget dei mesi
> passati» il 2026-12-16 alle 23:09, 23:17 e 23:24, sugli schizzi https://claude.ai/artifact/2SjRzXd6NQWzPPVUK6uVAo.
>
> **Riferimento visivo vincolante** (WORKFLOW.md regola 8): l'implementazione segue da vicino gli schizzi confermati.
> - Pagina delle scelte prese, riquadri 1–6 e disposizione a 1440 e 390:
>   https://claude.ai/artifact/V66D8t9qC26WJKjxV1Zn7J
> - Mosaico con sottocategorie e budget per tipo (D-CF18, D-CF19, entrambe le proposte A):
>   https://claude.ai/artifact/AQBc9uMYyBPPCxHE9jUycN
> - Quota dei budget annuali (D-CF26–D-CF32): la fila, i colori e le scritte
>   https://claude.ai/artifact/J784Ws8wBHESdF1XcH6oDU (colori: combinazione 1, P1 + O1); il telefono e il fumetto con
>   le categorie https://claude.ai/artifact/119B6TrtoMmxQ6Z2t2jgsd (variante M2). I giri prima, con le alternative
>   scartate: SRr1ijdGVu9b9kEfuCxwHv, NEXEfVYjLKPpFLxUZXryoa, L9hNRGtGjYKUdSkkNkgBQj (stesso indirizzo).
>
> I sorgenti degli schizzi (generatori Python, dati di prova `cashflow@example.com` sugli emulatori) sono nella
> cartella del progetto `review-cashflow/lavoro/`, fuori dalla repo. Dove questo testo e uno schizzo sembrano dire
> due cose diverse vale il testo, e la differenza va segnalata al proprietario prima di implementarla.

## 1. In breve

Cashflow › Tracciamento e Cashflow › Budget rispondono oggi in tre posti diversi alla domanda «come sta andando il
mese?», con due verdetti, due stime di fine mese che non coincidono e tre grafici di mesi con finestre diverse. La
revisione fa di Tracciamento l'unica scheda: la scheda Budget sparisce e i suoi contenuti diventano un verdetto
«quanto posso spendere ancora», una zona «oltre il tetto» nell'Andamento e un **mosaico** «Spese e budget per
categoria» in cui il tetto è la cornice che contiene tutto. Si corregge il difetto F1: la stima di fine mese moltiplica
anche l'affitto per i giorni del mese (sui dati di prova ~2.764 € dove la spesa va verso ~1.680 €), e la correzione
vale anche per Panoramica ed email del budget. L'Andamento confronta il mese con i **mesi normali** (i mesi fuori
scala sono esclusi con mediana e MAD). Il selettore mostra tutti i mesi in griglia. Cashflow del periodo e Risparmio
nel tempo diventano un riquadro con due viste, e anche Movimenti ed Entrate per categoria vengono rifiniti.

## 2. Stato di partenza

Letto sul codice di `main` 2fb69fd (2026-12-15).

- **Tracciamento** (`components/cashflow/ExpenseTrackingTab.tsx`, 1437 righe; doc/guide/cashflow-tracciamento.md): a
  1440 Cashflow del periodo (5 colonne, alto due righe, `CashflowPeriodoTile` con il trio `CashflowKpiTrio` e
  `FlowBarsChart`), Andamento (7, solo con un mese) e Risparmio (7) a destra; Entrate e Spese per categoria
  (`CategoryTile`, 5) accanto a Movimenti (7) con la vista Feed, Movimenti a 12 con la Tabella. Il verdetto è
  `buildCashflowVerdict` (`lib/utils/cashflowNarrative.ts`), i numeri nascono in `lib/utils/tracciamentoSummary.ts`.
  La scheda legge la finestra `trackingWindow(period)` (periodo + 12 mesi prima, fino alla fine del mese del
  periodo; `lib/utils/expenseWindows.ts`).
- **Budget** (`components/cashflow/BudgetTab.tsx` + `components/cashflow/budget/*`; doc/guide/cashflow-budget.md):
  nessun asse, sempre il mese in corso; riquadri Tetto del mese (con il grafico «Ultimi 6 mesi»), Categorie a
  rischio, Avvisi, Annuali, Per categoria; la finestra «Tetto e avvisi» (`BudgetImpostazioni`) dalla matita del
  Tetto e `BudgetItemDialog` per creare e modificare un budget. Legge la sua finestra (`budgetWindow`: da gennaio,
  o sei mesi prima, a dicembre) e lo storico del tetto (`useBudgetHistory`, collezione `budgetHistory`, scritta dal
  cron). Configurazione in `budgets/{uid}` (`BudgetConfig`: `items`, `overallMonthlyAmount`, `alertsEnabled`,
  `alertThresholds`; `types/budget.ts`). Un `BudgetItem` può valere per tipo, categoria o sottocategoria, per mese o
  anno, ed essere una spesa o un obiettivo di entrata.
- **La stima di fine mese** (`lib/utils/spendingProjection.ts`): `projectMonthEndWithScheduled(spentToDate,
  scheduled, d, n) = spentToDate / d × n + scheduled`. La leggono Tracciamento («Spese a fine mese»,
  `ExpenseTrackingTab` riga 913), Panoramica (`projectCashflowMonthEnd` in `lib/utils/overviewNarrative.ts`, sul
  payload `expenseStats.currentMonth`), Budget e email settimanale (`buildSpendingForecast` in
  `lib/utils/budgetUtils.ts` per il tetto, con `pace = 'variable'`), il giorno di sforamento
  (`projectCrossingDay`). Solo i budget **per categoria** distinguono già le categorie fisse (`resolveItemPace`); il
  **tetto**, che conta tutte le spese, moltiplica anche l'affitto pagato il 2. **Difetto F1**: sui dati di prova
  (14 dicembre, 1.206 € spesi di cui 893 € fisse, 94 € in calendario) l'app dice ~2.764 € e «rischia di sforare il
  22»; la spesa vera va verso ~1.680 €, dentro il tetto di 1.900 €.
- **Il selettore del periodo** (`components/ui/period-picker.tsx` + `lib/hooks/usePeriodPicker.ts`), condiviso da
  Tracciamento, dal secondo selettore dentro Movimenti (`MobileFiltersDrawer`) e da Divisione
  (`ExpenseSplitTab`): scorciatoie, gli ultimi tre anni e gli ultimi sei mesi; un mese più vecchio si raggiunge solo
  dal calendario. Rendimenti ha il suo (`PerformancePeriodPicker`) e resta fuori.

## 3. Obiettivo e perimetro

**Obiettivo**: una sola scheda che dica, nel mese in corso, quanto si può ancora spendere senza superare il tetto, e
negli altri periodi quanto è entrato, uscito e rimasto; ogni cifra una volta sola, con una sola stima di fine mese
che non moltiplica le spese fisse.

**Incluso**: Cashflow › Tracciamento e Cashflow › Budget (che sparisce); la stima di fine mese ovunque la si legga
(Tracciamento, Panoramica, email settimanale del budget, giorno di sforamento); il selettore del periodo dove è
condiviso (Divisione cambia di riflesso); la **quota dei budget annuali** sotto il mosaico dell'anno (§ 5.5.1).

**Escluso**: Analisi spese, Divisione (salvo il selettore), Centri di costo, Dividendi; l'email mensile (valuta a
mese chiuso, la stima non la tocca); le regole di Firestore e la forma di `budgets/{uid}` (nessun campo nuovo); il
cron `budgetHistory` (resta, D-CF25); l'import CSV.

## 4. Casi d'uso

1. **Metà mese, sotto il tetto** — il 14 dicembre apro Cashflow: «A dicembre puoi spendere ancora 600 €», circa 35 €
   al giorno, fine mese ~1.680 €, e il risparmio stimato con lo stipendio del 27.
2. **Ritmo che porta oltre** — stessa data con 1.520 € spesi: «puoi spendere ancora 286 €, ma al ritmo attuale lo
   superi il 22»; servono 17 € al giorno, oggi ne spendo 45 €.
3. **Tetto già superato** — il verdetto torna su entrate e spese e chiude con «Il tetto di 1.900 € è superato dal 12,
   di 120 €»; il mosaico mostra la cornice con il fondo colorato (D-CF34).
4. **Mese chiuso, anno, periodo libero** — scelgo novembre dalla griglia: verdetto su entrate, spese e risparmio come
   oggi; il mosaico dice solo dove sono andati i soldi.
5. **Mese futuro** — scelgo gennaio 2027: «A gennaio hai già 893 € in calendario», restano 1.007 € sul tetto.
6. **Dove sono andati i soldi, e quanto resta in ogni budget** — guardo il mosaico; tocco Alimentari: i Movimenti si
   filtrano («Alimentari ×») e il mosaico entra nella categoria, con i budget delle sottocategorie.
7. **Sto spendendo più del solito?** — l'Andamento mi confronta con la media dei mesi normali (agosto con le ferie
   resta fuori) e con la fascia dal mese più leggero al più pesante.
8. **Imposto tetto e budget** — dalla matita del mosaico, una finestra sola: tetto, budget del mese, dell'anno, per
   tipo, obiettivi di entrata, avvisi.
9. **Fuori casa, sul telefono** — verdetto con la striscia Restano · Al giorno · Fine mese, Andamento aperto, il resto
   in righe chiuse; i budget come righe, non come mosaico.
10. **Un mese di dodici fa** — dal selettore apro un anno con ‹ › e tocco il mese nella griglia.
11. **Come vanno le spese annuali?** — ho budget annuali su categorie a picchi (Viaggi, Regali, Casa). A metà dicembre
    sotto il mosaico dell'anno leggo «Dicembre: 385 € della quota di 500 €. Da gennaio 5.320 € su 6.000 €.»; la fila dei
    dodici mesi mostra agosto e ottobre sopra la quota, nel colore dell'avviso e non in rosso: mesi di picco attesi.

## 5. Regole di calcolo

Valuta EUR; giorni e mesi nel calendario italiano (`getItalyDate`, `getItalyDateIso`, come oggi); «oggi» = il giorno
italiano di `now`; una riga è «in calendario» se la sua data è dopo oggi (`isScheduledAfterDay`, invariata). Le
spese sono in valore assoluto, come `isSpendingRow` (ogni tipo tranne entrate e trasferimenti, commissioni incluse).

### 5.1 Una sola stima di fine mese (D-CF4, D-CF23; difetto F1)

> **Superato il 2026-12-22 da D-CF41**: la stima di fine mese non esiste più, e con lei «Fine mese», il giorno di
> superamento al ritmo attuale e il risparmio stimato di § 5.4 e § 10.3. Il testo resta come storia.

Per il mese in corso, con `d` = giorno di oggi e `n` = giorni del mese, si dividono le spese del mese in quattro
somme:

| Simbolo | Cosa somma |
|---|---|
| `F` | righe già avvenute di tipo `fixed` o `debt` (`Expense.type`), che contano nel budget |
| `V` | righe già avvenute di ogni altro tipo di spesa (`variable`, commissioni), che contano nel budget |
| `C` | righe in calendario (dopo oggi) che contano nel budget, di qualsiasi tipo |
| `X` | righe «Fuori dal budget» (`excludeFromBudget`), avvenute o in calendario |

«Contano nel budget» = `countsTowardBudget` (`lib/utils/budgetUtils.ts`, invariata).

- **Stima del tetto** `E_tetto = F + V / d × n + C`. La leggono il verdetto sul budget (§ 5.4), la striscia, il giorno
  di sforamento, il tetto nell'email settimanale.
- **Stima di tutte le spese** `E_tutte = E_tetto + X`: le righe fuori dal budget contano **una volta**, come le
  fisse (sono acquisti fatti per altri, rimborsati poi: moltiplicarle per i giorni sarebbe di nuovo F1). La leggono
  la riga del risparmio stimato del verdetto (§ 5.4) e la Panoramica.
- **Il ritmo** = `V / d` (solo le variabili): è il «oggi ne spendi 45 €» del verdetto e il passo di
  `projectCrossingDay`, che da domani aggiunge `V / d` al giorno e ogni riga in calendario nel suo giorno, partendo
  da `F + V` (il fisso c'è già).
- Prima del giorno `MIN_FORECAST_DAYS` (4, invariato) la stima non esiste: nessuna frase sul ritmo, «Fine mese» vuoto
  nella striscia (come oggi).
- I budget **per categoria** mantengono `resolveItemPace` (servono solo alle email, D-CF21).
- **Codice**: `SpendingSplit` (`types/budget.ts`) prende `fixedToDate` accanto a `spentToDate` (che resta il totale
  avvenuto, `F + V`) e `scheduled`; `splitMonthlyTotalExpenses` lo riempie; `projectMonthEndWithScheduled` diventa
  `projectMonthEnd({ fixedToDate, spentToDate, scheduled }, d, n)`, l'unica funzione della stima, e
  `projectWindowEndWithScheduled` resta solo per chi proietta un anno. Il payload della Panoramica
  (`expenseStats.currentMonth`, `lib/services/dashboardOverviewService.ts`) aggiunge `expensesOnceToDate` (`F` più
  le righe fuori dal budget già avvenute) e `DASHBOARD_OVERVIEW_SOURCE_VERSION` passa da 25 a 26; un payload vecchio
  senza il campo si legge con 0 (la stima di prima, mai una cifra inventata).

### 5.2 La media dei mesi normali (D-CF6, D-CF7)

Sostituisce la media di `buildSpendingTrend` (`lib/utils/spendingTrend.ts`; doc/andamento-spese/README.md § 5.4).

1. Si prendono i mesi chiusi della finestra, come oggi: dal primo mese con un movimento, al più 12, nessuno dopo il
   mese di oggi; il totale di ogni mese è la spesa di `isSpendingRow` (le stesse voci dell'Andamento, commissioni e
   «Fuori dal budget» incluse, trasferimenti esclusi).
2. Con **almeno 6 mesi chiusi**: `m` = mediana dei totali; `MAD` = mediana di `|totale − m|`; `MAD*` =
   `max(MAD, 0,05 × m)`; per ogni mese `z = 0,6745 × (totale − m) / MAD*`; il mese è **fuori scala** se `|z| > 3,5`
   (in euro: fuori da `m ± 5,189 × MAD*`). Si escludono i mesi fuori scala in tutte e due le direzioni (anche i mesi
   troppo leggeri). Metodo: NIST/SEMATECH e-Handbook § 1.3.5.17 (z modificato di Iglewicz e Hoaglin, soglia 3,5);
   il pavimento del 5% e il minimo di 6 mesi sono scelte del progetto.
3. Con **2–5 mesi chiusi** nessun mese viene escluso; con meno di 2 la media è spenta, come oggi.
4. Sui mesi tenuti: la **media** (la curva giorno per giorno e il totale, come oggi), il **mese più leggero** e il
   **più pesante** per totale. La pillola dice «Media N mesi» con N = mesi tenuti.
5. **La forbice di oggi** (D-CF36, sostituisce la fascia di D-CF6): per ogni giorno `d` dell'asse, `basso(d)` e
   `alto(d)` sono il minimo e il massimo, tra i mesi tenuti, della spesa cumulata letta in `d` (`readAt`), ciascuno con
   il suo mese; non sono le curve dei due mesi con il totale più piccolo e più grande. A 1440 (da `desktop:`, con un
   mouse) il grafico disegna **una capsula verticale** da `basso(d)` ad `alto(d)` (8 px, estremi arrotondati,
   `--capital-invested` al 50%), con ai due capi nome del mese e cifra («novembre 2.075 €» sopra, «aprile 1.403 €»
   sotto). A riposo la capsula sta sul giorno di oggi (in un mese chiuso sull'ultimo giorno, in un mese futuro non c'è);
   al passaggio del mouse segue il giorno sotto il puntatore e torna su oggi quando il mouse esce. Le etichette non si
   tagliano mai: stanno dentro l'area del grafico (a destra della capsula, a sinistra quando la capsula è nell'ultimo
   terzo del mese), si spostano in verticale se i due capi sono troppo vicini o se escono dall'area, e restano sopra
   le altre serie. Nessuna fascia, nessuna etichetta al bordo destro. **Sotto `desktop:`** nessuna forbice nel
   grafico: solo la curva del mese, la media cumulata e la zona del tetto. La legenda dice «Mesi normali a quel
   giorno» solo dove la capsula c'è.
   La lettura (a ogni larghezza) sostituisce «Un mese normale chiude tra … e …» con la forbice di oggi: «Al 16 i mesi
   normali avevano speso tra 1.403 € (aprile) e 2.075 € (novembre): sei sotto il più leggero.» (o «sei dentro», «sei
   sopra il più pesante»); in un mese chiuso «Un mese normale chiudeva tra … e …» con `basso`/`alto` dell'ultimo
   giorno. La frase sulla chiusura di un mese normale e la sua clausola sul tetto (`trendCapClause`) escono dalla
   lettura del mese in corso: il tetto lo dicono la zona del grafico e il verdetto (come negli schizzi).
6. Sotto il grafico una riga nomina i mesi esclusi: «Fuori dalla media 3 mesi fuori scala: marzo (3.460 €), luglio
   (4.453 €), agosto (4.421 €).» Nessuna riga se non ne è escluso nessuno.
7. Gli altri due confronti (mese scorso, stesso mese un anno prima) restano come sono, anche quando quel mese è fuori
   scala.

### 5.3 Il tetto nell'Andamento (D-CF8)

Con un tetto (`overallMonthlyAmount > 0`) e un mese in corso o futuro, l'area sopra la quota del tetto si colora,
senza linea, nel colore `--chart-3` del tema con opacità più forte dello schizzo (che usava 0,18; si prova a 0,24 e si
decide sul Mac in Lime Frost e Graphite, chiaro e scuro), sfumando verso l'alto, con l'etichetta «oltre il tetto di
1.900 €» **in basso a sinistra della zona, appena sopra la quota del tetto** (D-CF37: è il nome della soglia, dove la
zona comincia). Il dominio dell'asse y comprende sempre il tetto. In un mese chiuso, in un anno e senza tetto, nessuna zona.

### 5.4 Il verdetto (D-CF3, D-CF5)

**Modalità budget**: il periodo è il mese in corso o un mese futuro, c'è un tetto, e il tetto non è superato da
ciò che è già avvenuto (`spentToDate ≤ tetto`, sulle righe che contano nel budget). Altrimenti **modalità generica**:
il verdetto di oggi (`buildCashflowVerdict`, invariato) con, nel mese in corso a tetto superato, la frase finale «Il
tetto di 1.900 € è superato dal 12, di 120 €» (giorno di `findCrossingDay`, eccedenza = `spentToDate − tetto`, sulle
righe che contano nel budget); senza tetto e nel mese in corso, la frase finale «Imposta un tetto per sapere ogni
giorno quanto puoi spendere ancora.»

In modalità budget, con `R` = **restano** = `tetto − spentToDate − C` (D-CF3: su tutte le spese che contano nel
budget; il tetto non è la somma dei budget):

- **Sotto il tetto anche alla stima** (`E_tetto ≤ tetto`): titolo «A dicembre puoi spendere ancora R.» Frase: «Sul
  tetto di T hai speso S e ne hai C già in calendario: restano R, circa R / g al giorno per g giorni. Al ritmo
  attuale chiudi a ~E_tetto, dentro il tetto.» (`g` = giorni rimasti, `n − d`; «al giorno» arrotondato all'euro.)
- **Il ritmo lo supera** (`E_tetto > tetto`): titolo «A dicembre puoi spendere ancora R, ma al ritmo attuale lo superi
  il G.» (`G` = `projectCrossingDay`). Frase: «Sul tetto di T hai speso S e ne hai C in calendario: per restarci
  servono R / g al giorno, oggi ne spendi V / d. Al ritmo attuale chiudi a ~E_tetto.»
- **R ≤ 0 per il solo calendario** (le righe già fissate portano oltre): titolo «A dicembre il calendario supera il
  tetto il G.» (giorno da `findCrossingDay` su avvenute più calendario), frase con S, C e l'eccedenza.
- **Riga finale del risparmio stimato**, quando il mese ha entrate (avvenute o in calendario): «Con lo stipendio del
  27 il mese chiude con un risparmio di circa I − E_tutte.» Se le entrate sono più di una voce, «Con le entrate del
  mese …»; se sono tutte già arrivate, «Il mese chiude con un risparmio di circa …». Un risparmio negativo si dice
  «un disavanzo di circa …».
- **Mese futuro**: titolo «A gennaio hai già C in calendario.» Frase «Sul tetto di T restano R per il resto del
  mese.» Nessuna stima.
- **Prima del 4° giorno**: titolo con R, frase senza ritmo né stima.

Il tono: neutro in modalità budget sotto il tetto; `warning` quando il ritmo lo supera (colore dell'avviso del tema:
ambra in Lime Frost; Graphite non ha ambra e usa la sua regola); `negative` a tetto superato. Il verdetto non colora
la cifra R (D-CF9, regola 8).

**La striscia a 390** (`VerdictStrip`): in modalità budget **Restano · Al giorno · Fine mese** (R, R / g,
~E_tetto); mese futuro **Restano · In calendario**; modalità generica le tre cifre del periodo (**Entrate · Spese ·
Risparmio**, come oggi); senza tetto nel mese in corso **Spese · Entrate · Fine mese** (con `E_tutte`). Le celle
aprono: Restano → «Spese e budget per categoria», Fine mese → Andamento, Entrate/Spese/Risparmio → «Entrate, spese e
risparmio».

### 5.5 Il mosaico «Spese e budget per categoria» (D-CF9, D-CF10, D-CF14, D-CF18, D-CF19)

Risponde a «dove sono andati i soldi del mese, e quanto posso ancora spendere, nel tetto e in ogni budget?». Le
undici regole dello schizzo (pagina V66D… § 3), in termini di calcolo:

1. **Le aree sono in euro.** Ogni categoria che ha spese nel periodo (avvenute + calendario, righe che contano nel
   budget) è un riquadro; una categoria con un budget mensile è un **contenitore** di area `max(budget, usato)`, una
   senza budget ha area = `usato`.
2. **Il tetto è la cornice** di area = tetto; il **vuoto** della cornice = `tetto − Σ aree`, non etichettato. La somma
   dei vuoti (contenitori + cornice) è R del verdetto.
3. **Riempimento**: dal basso lo speso (`--hero-series`/blu del tema, uguale per ogni categoria), sopra il calendario
   a righe nella stessa tinta, sopra il vuoto nel colore della carta (`--card`); la parte oltre il budget di un
   contenitore è rossa (`--destructive`), anche oltre il doppio. Nessun altro colore.
4. **Budget superato**: il contenitore cresce fino all'usato e toglie spazio al vuoto del tetto.
4b. **Vuoti più grandi di quanto il tetto lasci** (D-CF33, ex P5): con il tetto non superato, se `Σ vuoti dei contenitori >
   tetto − usato`, ogni vuoto disegnato è `vuoto × (tetto − usato) ÷ Σ vuoti`; il vuoto della cornice è 0. Le etichette
   restano «100 di 450 €»; la lettura: «Puoi spendere ancora 100 € nel tetto. Nei budget restano 525 € (…), ma il tetto
   ne lascia 100 €.»
5. **Tetto superato** (avvenute + calendario > tetto, D-CF34): la cornice resta della sua misura e contiene tutto
   l'usato; il suo fondo prende la sfumatura della zona «oltre il tetto» dell'Andamento (`--chart-3`, 24% in basso e
   6% in alto), il bordo `--chart-3` e una pastiglia «+145 €» nella testa; le celle restano blu, così nessuna
   categoria sembra la colpevole. Lo stesso, in rosso, per la cornice di un budget superato quando si entra nella
   categoria. Il
   vuoto dei contenitori sparisce (i contenitori si stringono all'usato) e la lettura dice quanto restava.
6. **Scenari**: solo tetto → cornice con le sole categorie; solo budget → niente cornice, vuoto solo nei budget,
   verdetto generico; niente impostato → solo dove vanno i soldi, con l'invito «Imposta un tetto per vedere quanto puoi
   ancora spendere.»; mese chiuso, anno, periodo libero → niente budget, niente cornice. **Eccezione (D-CF40)**: con
   l'anno in corso («2026» o «da inizio anno» del 2026) sotto il mosaico delle categorie (senza cornice) compare il
   blocco «Budget dell'anno» come nel mese: il mosaico degli annuali (regola 9) e la fila delle quote (§ 5.5.1)
   senza un mese acceso. Un budget si mostra finché il suo periodo è aperto: i mensili nel mese in corso o futuro, gli
   annuali nell'anno in corso. Un anno chiuso e un periodo libero: niente. I budget mensili nell'anno non compaiono, né
   moltiplicati per 12 né contati. A 390 la riga chiusa del riquadro apre la sezione «Budget dell'anno» delle righe
   dei budget.
7. **Fuori dal budget** (D-CF10): le righe `excludeFromBudget` non entrano nel mosaico; una riga sotto: «Regalo di
   nozze 250 € (Regali) è fuori dal budget: non conta nel tetto.» (più righe: elenco, «sono fuori dal budget»).
8. **«Altre N»**: una categoria ci finisce solo se non ha budget, non ha righe in calendario ed è sotto il 2% del
   tetto (senza tetto: del totale); con una sola tale categoria resta se stessa. I riquadri troppo piccoli per
   l'etichetta (sotto la soglia di misura dello schizzo: il nome non entra) si elencano nella riga sotto il mosaico
   («Abbonamenti 43 € · Bollette 30 € (in calendario il 20) · Svago 18 €»); nell'app hanno anche un fumetto al tocco.
   > **Dal 2026-12-23 (D-CF44)** ogni riquadro porta la sua etichetta intera, con la pastiglia «+X €» o «−X €».
9. **Budget dell'anno**: sotto, un secondo mosaico più basso, stesse regole, senza cornice, intestato «Budget
   dell'anno · 2026, da gennaio»; ogni contenitore somma l'anno intero (avvenute + calendario fino a dicembre).
10. **Nessuna stima** di fine mese nel mosaico.
10b. **La legenda** sotto il mosaico nomina solo i segni disegnati: «in calendario» se c'è almeno una riga in
   calendario, «oltre il budget» se almeno un contenitore è superato, «oltre il tetto» se la cornice lo è; «speso»
   sempre. In un mese chiuso, un anno o un periodo libero resta il solo «speso» (difetto segnalato dal proprietario il
   2026-12-16: la legenda mostrava i tre segni anche senza budget).
11. **Disposizione**: treemap *squarified* (Bruls, Huizing, van Wijk 2000) in una funzione pura
    `lib/utils/budgetMosaic.ts` (aree e rettangoli, nessun DOM), ordinata per area decrescente con il vuoto ultimo;
    angoli 10 px dei riquadri, cornice arrotondata 16 px con l'intestazione «Tetto · 1.300 di 1.900 €», 4 px tra i
    riquadri (forma della quarta versione, logica della quinta). Il disegno è HTML posizionato (niente recharts).
12. **Quota dei budget annuali** (CF6b): sotto il mosaico dell'anno, la fila delle quote (§ 5.5.1). Non entra nel mosaico
    del mese, non cambia la cornice, il vuoto, R né la lettura del riquadro.

**Il tocco** (D-CF14, D-CF18): il tocco su un riquadro di categoria filtra i Movimenti su quella categoria
(etichetta «Ristoranti ×» nella barra dei Movimenti; un secondo tocco o la × lo toglie). Se la categoria ha
sottocategorie con spese, il mosaico **entra nella categoria**: `DrillBreadcrumb` «‹ Tetto / Alimentari», la cornice
diventa il budget della categoria (o il suo usato senza budget, senza vuoto), dentro le sottocategorie con le stesse
regole (un budget di sottocategoria è un contenitore col suo vuoto; le altre sono piene; il vuoto della cornice è il
budget della categoria non assegnato alle sottocategorie). La lettura diventa quella della categoria («Alimentari: 100
€ di 450 €, restano 350 €. Supermercato ne ha 220 €, Mercato 88 €; per le sottocategorie senza budget 42 €.»). «‹
Tetto» torna indietro e toglie il filtro; il passaggio usa `DrillSlide` come la Scheda di Analisi.

**I budget per tipo** (D-CF19): se esiste almeno un budget mensile per tipo (`scope: 'type'`), nella testa del
riquadro compare una pillola `SegmentedPill size="sm"` «Tutte · Variabili» (una voce per tipo con budget: Fisse,
Variabili, Debiti). Su un tipo la cornice diventa il budget del tipo («Spese variabili · 313 di 900 €») e dentro
restano le sole categorie di quel tipo, con le stesse regole; il verdetto in testa resta sul tetto. La scelta non si
ricorda.

**Lettura** del riquadro (una frase, `describeBudgetMosaic` in un modulo narrativo): «Puoi spendere ancora 600 €: è il
vuoto dentro il tetto. Alimentari ne ha 350 €, Trasporti 100 €, Ristoranti 75 €; fuori dai budget 75 €.» Le varianti
per scenario sono quelle dello schizzo (§ 3, cinque casi). Testa: «1.300 € di 1.900 €» e la matita (D-CF11).

**A 390** (D-CF17) niente mosaico: le **righe dei budget** dentro la riga aperta «Spese e budget per categoria»: il
tetto in testa («Tetto del mese 1.300 di 1.900 €, di cui 94 € in calendario, restano 600 €»), poi i budget per tipo,
poi i budget del mese dal più pieno (rapporto usato/budget), ognuno con la barra (blu speso, rosso oltre) e «restano
75 €» / «oltre di 48 €»; poi «Senza budget · 5 categorie 1.005 €», riga che si apre sull'elenco; poi «Budget
dell'anno». Il tocco su una riga filtra i Movimenti; una riga con sottocategorie si apre sulle righe delle sue
sottocategorie (stesse regole). Da `tablet:` in su c'è il mosaico.

### 5.5.1 La quota dei budget annuali (D-CF26–D-CF32)

Risponde a «le spese annuali di questo mese stanno nella loro media, e l'anno va al passo?». Funzione pura nuova
`lib/utils/annualQuota.ts` (nessun DOM), frasi in `cashflowNarrative.ts` (`describeAnnualQuota`).

**Quota** (D-CF27): `Q = Σ budget annuali ÷ 12`, calcolata senza arrotondare, mostrata all'euro.
- Contano i budget annuali di **categoria**, e quelli di **sottocategoria** solo se la loro categoria non ha un budget
  annuale (niente doppi conteggi).
- I budget annuali **per tipo** («tutte le variabili») restano fuori.
- La configurazione è quella di oggi (`useBudgetConfig`), per tutti i mesi della fila, come il mosaico dell'anno; lo
  storico `budgetHistory` non si legge.
- Nessun budget annuale che conta → niente fila.

**Usato di un mese** `u_m`: somma delle spese del mese `m` nelle categorie e sottocategorie che contano nella quota,
solo righe che contano nel budget (`countsTowardBudget`; le «fuori dal budget» escluse), avvenute più, per il mese in
corso e i futuri, quelle in calendario. È la stessa regola dell'«usato» del mosaico (regola 1).

**Passo dell'anno**: con `k` = numero del mese scelto (gennaio = 1), `U = Σ u_1…u_k` e `E = Q × k` (il mese scelto
conta per intero).

**Quando c'è** (D-CF31): il periodo è il mese in corso o un mese futuro e c'è almeno un budget annuale che conta. Mai
nei mesi chiusi, per un anno, «da inizio anno» o un periodo libero (come i budget del mosaico, regola 6). La fila è
sempre l'anno del mese scelto.

**Cosa non cambia** (D-CF31): tetto, R, verdetto, striscia, Andamento e mosaico del mese. Le categorie con budget
annuale restano, nel mosaico del mese, categorie senza budget mensile.

**La fila a 1440 / da `tablet:`** (D-CF26, D-CF28):
- Intestazione sotto il mosaico dell'anno: «Quota di ogni mese» · a destra «500 € al mese · 6.000 € ÷ 12».
- Dodici contenitori uguali (gennaio–dicembre), larghezza `(L − 11 × 4 px) / 12`, angoli 7 px, cornice tratteggiata
  1,5 px in `--chart-5`. Un contenitore vale `Q`, alto 43 px. L'altezza della fila è 86 px più l'etichetta del mese.
- Riempimento dal basso:
  - mese scelto: speso in `--hero-series`/blu del mosaico, calendario a righe come nel mosaico, etichetta del mese
    in grassetto;
  - mesi prima: `color-mix(--chart-5 38%, --card)`;
  - mesi dopo: contenitore vuoto con la cornice al 40%.
- Sopra la quota il contenitore cresce verso l'alto per `u − Q` in `--warning` con bordo `--warning-border`, fino a un
  massimo di `2Q`. Oltre `2Q` il contenitore si ferma e porta una «↑» in `--warning-foreground`. **Mai rosso, mai
  `--chart-3`** (l'ambra piena resta al tetto superato).
- Legenda: «dicembre» (blu) · «mesi passati» (ardesia) · «sopra la quota» (avviso), nella legenda del riquadro.

**Le frasi** sotto la fila (D-CF29), una sola, scritta in euro (mai «12 quote»):
- Mese dentro la quota: «Dicembre: 385 € della quota di 500 €. Da gennaio 5.320 € su 6.000 €.»
- Mese sopra la quota: «Dicembre: 595 €, 95 € sopra la quota di 500 €. È una media: un mese di picco ci sta. Da
  gennaio 5.530 € su 6.000 €.»
- Passo superato (`U > E`) e `k < 12`, con `A = (12Q − U) ÷ (12 − k)`: «… Da gennaio 4.400 € su 4.000 €: 400 € oltre il
  passo. Per restare nei budget dell'anno: 400 € al mese fino a dicembre.» La cifra di `A` è in `--warning-foreground`.
- Passo superato a dicembre, oppure `12Q − U ≤ 0`: «… Da gennaio 6.300 € su 6.000 €: i budget dell'anno sono
  superati di 300 €.» Non c'è un consiglio.
- Il verdetto della pagina non parla della quota.

**Il fumetto** (D-CF30), al passaggio del mouse o al tocco di un contenitore:
- Titolo: il mese («Agosto»).
- «Speso nelle categorie annuali 1.650 €» · «Quota del mese 500 €» · «Sopra la quota +1.150 €» (oppure «Restano 115 €»).
- Separate da una riga, le categorie che hanno riempito il mese, dalla più grande, con la cifra (solo quelle > 0).
- Un'altra riga, poi il passo: «Da gennaio a fine agosto 3.565 di 4.000 €: 435 € sotto.» Per il mese in corso «Da
  gennaio a oggi».
- Un mese futuro dice solo il calendario: «In calendario 120 € della quota di 500 €.»
- Niente «Apri il mese». Il tocco **non filtra** i Movimenti: il filtro resta delle categorie (D-CF14).
- Accessibilità: ogni contenitore è un pulsante con `aria-label` «Agosto: 1.650 € su una quota di 500 €»; la fila
  è una sola tappa di Tab (`useRovingFocus`), frecce sinistra e destra.

**A 390** (D-CF32): niente fila. In testa alla sezione «Budget dell'anno» delle righe dei budget (§ 5.5, A 390), prima
dei budget annuali, una riga sul fondo grigio della riga del tetto:
- «Quota di dicembre» · «385 di 500 €» e la freccia.
- La barra ha la traccia **tratteggiata** in `--chart-5` (1,5 px, alta 10 px) e il riempimento blu. Sopra la quota
  la barra è blu fino a `Q/u`, poi un taglio nel colore della carta e il resto in `--warning` con il bordo.
- Sotto la barra, a sinistra «3 categorie annuali», a destra «restano 115 €» oppure «sopra la quota di 95 €» in
  `--warning-foreground`. Sopra la quota si aggiunge la riga «È una media: un mese di picco ci sta.».
- **Il tocco** apre la riga sull'elenco delle categorie del mese (nome, cifra) e sulla frase «Da gennaio 5.320 € su
  6.000 €.», come «Senza budget».
- Solo il mese scelto: niente fila a 390.
- La risposta della riga chiusa «Spese e budget per categoria» non cambia.

### 5.6 Entrate, spese e risparmio (D-CF12)

Un riquadro che unisce `CashflowPeriodoTile` e `RisparmioTile`, con `SegmentedPill size="sm"` «Entrate e spese ·
Risparmio» nella testa (scelta ricordata sul dispositivo, chiave `cashflow.periodo.vista`).

- **Finestra** (D-CF38 corregge D-CF12): con un mese, i 12 mesi che finiscono nel **mese di oggi** quando il mese
  scelto è tra quelli (oggi dicembre 2026: novembre o marzo → gen–dic 2026, il mese scelto evidenziato; un clic sulla
  colonna più a destra torna a oggi); i 12 che finiscono nel mese scelto quando è più vecchio (gennaio 2025 → feb
  2024–gen 2025) o futuro (gennaio 2027 → feb 2026–gen 2027). Prima di D-CF38: i 12 mesi che finivano nel mese scelto
  (anche un mese chiuso: novembre → dic 2025–nov 2026); un anno
  = i suoi 12 mesi; «da inizio anno» = da gennaio al mese di oggi; un periodo libero = i suoi mesi soli. Etichetta
  «Ultimi 12 mesi · Gen–Dic 2026» o «Mese per mese · Gen–Dic 2026». Il mese scelto è evidenziato; un anno nessuno.
  Il clic su una colonna apre quel mese come periodo (comportamento di oggi, `onSelectMonth`). Questa finestra
  sostituisce sia `resolveFlowWindow` (6 mesi) sia lo storico del risparmio (12): una sola finestra (F3 della ricerca).
  Con D-CF38 la lettura nomina la finestra, non il mese scelto: «Negli 11 mesi chiusi della finestra (gen–nov) sono
  entrati … e usciti …» (prima diceva «Nei 11 mesi fino a marzo» anche quando la finestra andava oltre); media,
  migliore e mesi in deficit della vista Risparmio sono quelli della finestra e non cambiano al clic su un mese.
- **Vista Entrate e spese**: barre affiancate entrate (verdi, `--flow-in`) e spese (blu); il trio del periodo vive
  qui (Entrate · Spese · Risparmio con le didascalie di oggi: «tutte in calendario, il 27», «↓ 38% vs 1–14 nov», «58%
  delle entrate»). Le cifre del trio contano il calendario (come oggi); le barre dei mesi non ancora iniziati restano
  a opacità ridotta; **nessuna riga a righe** per il calendario.
- **Vista Risparmio**: barre sopra/sotto lo zero; tre cifre: il risparmio del mese scelto in % delle entrate (con «~»
  se contiene calendario), la **media dei mesi chiusi** della finestra (solo cifra, nessuna linea sul grafico), i
  **mesi in deficit** con i loro nomi. Per un anno: il tasso dell'anno, il mese migliore, i mesi in deficit. Il mese
  in corso si disegna ma non entra in media, migliore, peggiore (regola di oggi, `summarizeSavingsHistory`).
- **Escono**: «Spese a fine mese» (la stima unica sta nel verdetto e nella striscia) e il rapporto «per ogni euro
  speso ne entrano 2,38» (la guida diceva di tenerli insieme al risparmio: la decisione D-CF12 lo supera).
- **Letture**: quelle dello schizzo § 4, sei casi (in corso, mese chiuso, anno; due viste).

### 5.7 Movimenti (D-CF13, D-CF14)

- Nel mese in corso e in un mese futuro, un gruppo **«Da qui a fine mese»** con le righe in calendario, sopra le
  avvenute, con il suo totale («−94,40 € · +3.100,00 €»); nessun altro segno (niente bordo a righe; la chip «In
  calendario» delle righe sparisce dentro il gruppo).
- **Feed**: righe raggruppate per giorno con il totale del giorno a destra («Ieri −35,03 €»); icona della categoria
  su un quadratino neutro; la voce (le note, o il nome della categoria) in grande e sotto «categoria · conto» (a 390
  solo la categoria); importi con i centesimi più piccoli; entrate col «+» verde; la matita al passaggio del mouse.
- **Barra**: ricerca arrotondata; Categorie · Conti · Ordine come chip con il loro menu; Feed · Tabella come
  `SegmentedPill`; Esporta CSV come icona con `aria-label`. A 390 resta «Filtri» (`MobileFiltersDrawer`).
- **Tabella**: colonne Data · Voce · Categoria · Conto · Importo (escono Tipo, Sottocategoria, Note e Link come
  colonne; la sottocategoria resta nella cella Categoria come seconda riga se c'è), intestazione ferma
  (`sticky top-0`), i due gruppi come nel feed, il totale delle voci mostrate in fondo.
- **Il filtro dal mosaico o dalle entrate**: un'etichetta «Ristoranti ×» nella barra, che conta come filtro di
  categoria (`selectedCatIds`); la lettura dice «3 voci di Ristoranti a dicembre per 145 €: la più grande è Cena fuori
  del 2 (68 €).». Nessun grafico in Movimenti.

### 5.8 Entrate per categoria (D-CF15)

La lista di oggi (`CategoryTile` con `rankCategories(expenses, 'income')`) rifinita: per riga icona su quadratino
neutro, nome, cifra e quota; sotto la barra verde piena e «N voci», oppure «in calendario il 27» (il giorno della voce
postdatata; più voci: «il 20 e il 27»; se alcune sono arrivate e altre no: «2 voci · il 27», con il numero di tutte le voci della categoria, le stesse che la cifra somma). Le entrate in
calendario contano nella cifra e nella quota. Il tocco su una riga filtra i Movimenti (riga evidenziata con la ×).
Resta «Tutte le categorie in Analisi». Gli obiettivi di entrata non compaiono (D-CF20).

### 5.9 La finestra «Tetto e budget» (D-CF11, D-CF20)

Clonata da `BudgetImpostazioni` (stessa bozza locale, «Annulla · Salva», `useBudgetConfig` come vera scrittura,
`returnFocusTo`), aperta dalla matita del mosaico (e dalla riga a 390). Sezioni, in quest'ordine:

1. **Tetto del mese** — «Su tutte le spese, tranne quelle «fuori dal budget»».
2. **Budget del mese** — una riga per budget (nome, importo, ×); i budget di sottocategoria rientrati sotto la loro
   categoria; i budget per tipo in testa alla sezione («Tutte le variabili»). «+ Aggiungi un budget» apre una riga con
   la scelta (un tipo, una categoria o una sottocategoria) e l'importo, con l'importo suggerito di oggi
   (`budgetSuggestionWindow`, letto all'apertura della riga).
3. **Budget dell'anno** — come sopra, per anno.
4. **Obiettivi di entrata** — le righe `kind: 'income'`; si aggiungono e tolgono qui; la pagina non li mostra.
5. **Avvisi** — interruttore e soglie (`alertThresholds`), come oggi.

Sotto le sezioni la riga di controllo «Restano 1.080 € del tetto per le categorie senza budget» (`tetto −
Σ budget mensili di categoria`, la `validateBudgetAllocation` di oggi); se negativa, «I budget del mese superano il
tetto di X €» e «Salva» spento. Riga in testa: «Valgono da dicembre in poi.» (il mese di oggi). Il × su una riga si
arma come oggi (`useArmedDelete`, «Conferma»). Nessuna scrittura prima di «Salva». Sostituisce `BudgetItemDialog`.

### 5.10 Il selettore a griglia (D-CF2, D-CF22)

Al posto di «Anni» e «Mesi» recenti: le scorciatoie (Questo mese · Mese precedente · Da inizio anno), poi un anno con
le frecce ‹ › e i suoi 12 mesi in griglia 4 × 3 (a 390 6 × 2 o 4 × 3 secondo lo schizzo), poi «Tutto il 2026»; il
calendario a due mesi e «Applica» restano per l'intervallo libero (a 390 dietro «oppure · Intervallo
personalizzato»). Un mese è acceso se cade tra il primo mese con una voce e l'ultimo mese con una voce **o** il mese
di oggi, se più tardi (D-CF22: un mese futuro con righe in calendario si apre); gli anni delle frecce sono quelli di
`availableYears`. Il mese del periodo scelto è evidenziato. Divisione usa lo stesso componente e cambia di riflesso.

### 5.11 La finestra di lettura

`trackingWindow(period)` per un mese del **anno in corso o futuro** si estende fino al **31 dicembre** dell'anno del
periodo, per i budget dell'anno (§ 5.5 regola 9; oggi li legge `budgetWindow`). Per gli altri periodi resta com'è. Il
costo sono le sole righe in calendario dei mesi dopo il periodo. `budgetWindow` e `useBudgetHistory` escono con la
scheda Budget (D-CF25: il cron continua a scrivere lo storico, nessuna superficie lo legge).

## 6. Interfaccia

### 6.1 Pagina a 1440 (D-CF16)

Righe della griglia a 12 colonne, in quest'ordine nel DOM:

1. Verdetto (`PageVerdict`).
2. **Andamento del mese** (6) · **Spese e budget per categoria** (6). L'altezza è quella dello schizzo (mosaico
   ~250 px più il mosaico dell'anno); le due celle hanno la stessa altezza.
3. **Entrate, spese e risparmio** (8) · **Entrate per categoria** (4).
4. **Movimenti** (12), con Feed e Tabella.

Con un periodo che non è un mese (niente Andamento, D-CF35): riga 1 **Entrate, spese e risparmio** (8) · **Entrate
per categoria** (4); riga 2 il mosaico (12); riga 3 Movimenti (12).

L'intestazione di Cashflow perde la scheda Budget: Tracciamento · Divisione · Centri di costo · Dividendi.
`?tab=budget` diventa un alias di Tracciamento (`getInitialTab`), come gli alias di Impostazioni; la riga «Si regola
altrove» di Impostazioni › Cashflow punta a `/dashboard/cashflow` con il testo «Tetto e budget · Cashflow ›
Tracciamento». L'evento `cashflow:add-budget` e il pulsante «Aggiungi budget» dell'intestazione spariscono.

### 6.2 Pagina a 390 (D-CF17)

Verdetto con la striscia (§ 5.4); **Andamento aperto** (il riquadro principale, con un mese; con altri periodi il
riquadro principale è Entrate, spese e risparmio); poi «Il resto della pagina» con le righe chiuse, nell'ordine:
**Spese e budget per categoria** («restano 600 €»), **Entrate, spese e risparmio** («risparmio ~1.800 €»),
**Movimenti** («12 voci»), **Entrate per categoria** («3.100 € in calendario»). Le risposte delle righe chiuse sono
quelle dello schizzo § 7. Memoria `mobile-sections:cashflow:tracking` (le chiavi delle righe nuove; le vecchie non
riconosciute si ignorano); `mobile-sections:cashflow:budget` non si legge più. A 768 e nel tablet orizzontale la
composizione di oggi (`tabletComposition.ts`) con le righe nuove.

### 6.3 Colori

Pochi segni, uno per significato (regola trasversale del proprietario). Blu = speso; righe = in calendario (solo nel
mosaico); carta = vuoto; rosso = oltre il budget; `--chart-3` = oltre il tetto (mosaico e Andamento); verde =
entrate; grigio ardesia (`--chart-5`) = quota dei budget annuali, una media e non un budget (fila a 1440, traccia a
390); `--warning` = sopra la quota (§ 5.5.1). Ogni colore preso dalla palette del tema e provato in Lime Frost e Graphite, chiaro e scuro (giro Mac).

## 7. Piano

Dieci task (più CF11, i ritocchi del 2026-12-16) in quest'ordine, **una PR per task**, impl su Sonnet 5.5 salvo diversa indicazione sulla card. Ogni task
lascia la pagina coerente (la scheda Budget resta viva fino a CF10). Le misure sul Mac (`perf:build` + `perf:budget`,
`mobile:census` + `mobile:budget`, l'e2e sulle spec toccate, il giudizio visivo) si fanno **in un giro unico alla
fine**, dopo CF10, come concordato nel metodo della revisione; ogni PR elenca nella descrizione cosa lascia a quel
giro. Ogni correzione di calcolo porta il suo test con i valori di § 10 (WORKFLOW.md regola 9).

| Task | Contenuto | Decisioni | File principali |
|---|---|---|---|
| **CF1** · Una sola stima | § 5.1: `fixedToDate` nello split, `projectMonthEnd`, `projectCrossingDay` sul ritmo delle variabili, email settimanale, payload Panoramica v26 (`expensesOnceToDate`), Tracciamento «Spese a fine mese» sulla stima nuova. Nessun cambio visivo. | D-CF4, D-CF23 | `spendingProjection.ts`, `budgetUtils.ts`, `types/budget.ts`, `overviewNarrative.ts`, `dashboardOverviewService.ts`, `weeklyBudgetEmailService.ts`, `ExpenseTrackingTab.tsx` |
| **CF2** · Andamento | § 5.2, § 5.3: media dei mesi normali, fascia, riga dei mesi esclusi, zona del tetto (la scheda legge `useBudgetConfig`); nuova lettura. | D-CF6, D-CF7, D-CF8 | `spendingTrend.ts`, `AndamentoTile.tsx`, `AndamentoChart.tsx`, `cashflowNarrative.ts` |
| **CF3** · Selettore | § 5.10. | D-CF2, D-CF22 | `period-picker.tsx`, `usePeriodPicker.ts`, `period.ts` |
| **CF4** · Verdetto e striscia | § 5.4, § 5.11 (la finestra fino a dicembre). | D-CF3, D-CF5 | nuovo `lib/utils/trackingBudget.ts` (cifre) + frasi in `cashflowNarrative.ts`, `ExpenseTrackingTab.tsx`, `expenseWindows.ts` |
| **CF5** · Finestra «Tetto e budget» (fatto, 2026-12-15) | § 5.9; per ora si apre anche dal Tetto della scheda Budget, al posto di «Tetto e avvisi» e `BudgetItemDialog`. | D-CF11, D-CF20 | nuovo `components/cashflow/budget/TettoEBudgetDialog.tsx` |
| **CF6** · Mosaico (fatto, 2026-12-16) | § 5.5: `budgetMosaic.ts` (squarified, scenari, «Altre N», sottocategorie, tipo, P5 → D-CF33) e le frasi in `budgetMosaicNarrative.ts`, il riquadro al posto di «Spese per categoria», il tocco che filtra ed entra nella categoria, le righe dei budget a 390 (`BudgetRowsView` dentro `MosaicoTile.tsx`), la matita su «Tetto e budget» anche da Tracciamento. Il riquadro resta nella cella di oggi fino a CF10. Sotto il mosaico dell'anno il posto per la fila di CF6b. | D-CF9, D-CF10, D-CF14, D-CF17 (righe), D-CF18, D-CF19, D-CF33, D-CF34 | nuovi `lib/utils/budgetMosaic.ts`, `lib/utils/budgetMosaicNarrative.ts`, `components/cashflow/tiles/MosaicoTile.tsx`; `components/ui/tile.tsx` (`beside`) |
| **CF6b** · Quota dei budget annuali (fatto, 2026-12-16) | § 5.5.1: la fila dei dodici contenitori sotto il mosaico dell'anno con il fumetto, la riga a 390 in testa a «Budget dell'anno». Separata da CF6 per scelta del proprietario (2026-12-15). | D-CF26–D-CF32 | nuovi `lib/utils/annualQuota.ts` (`buildAnnualQuota`), `components/cashflow/tiles/QuotaAnnualiRow.tsx` (fila a `tablet:` e riga a 390), le frasi `describeAnnualQuota`/`describeQuotaBubble`/`describeQuotaHead` in `cashflowNarrative.ts`; `MosaicoTile.tsx`, `ExpenseTrackingTab.tsx`. Test `__tests__/annualQuota.test.ts` (criteri 7–15). |
| **CF7** · Entrate, spese e risparmio (fatto, 2026-12-15) | § 5.6. | D-CF12 | `CashflowPeriodoTile.tsx` + `RisparmioTile.tsx` → un riquadro; `tracciamentoSummary.ts` (una finestra) |
| **CF8** · Movimenti (fatto, 2026-12-16) | § 5.7: il gruppo «Da qui a fine mese» col suo totale (`movementGroups.ts`, solo con il periodo «mese»), il totale del giorno nel feed, riga con icona neutra / voce / «categoria · conto» (a 390 la sola categoria) / centesimi piccoli / matita al passaggio del mouse, barra con chip e `SegmentedPill`, CSV come icona, tabella Data · Voce · Categoria · Conto · Importo con intestazione ferma e totale in fondo (di tutte le voci della lista filtrata), lettura «N voci di Ristoranti a dicembre per X €: la più grande è…» (`describeFilteredMovements`). | D-CF13 | `MovimentiTile.tsx`, `TransactionFeed.tsx`, `CompactExpenseRow.tsx`, `components/expenses/ExpenseTable.tsx`, nuovo `lib/utils/movementGroups.ts` |
| **CF9** · Entrate per categoria (fatto, 2026-12-16) | § 5.8, il tocco che filtra: icona su quadratino neutro (`CategoryIconSquare`), seconda riga «N voci» / «in calendario il N» (`describeCategoryRowDetail`, `rankCategories(…, scheduling)`), la riga accesa con la × (`RankedRows` `activeIsFilter`). | D-CF15 | `CategoryTile` (variante entrate) |
| **CF10** · Pagina e via la scheda Budget (fatto, 2026-12-16; P1 → D-CF35) | § 6.1–6.2: la griglia a 1440, la composizione a 390/768/tablet, `?tab=budget` alias, Impostazioni, rimozione di `BudgetTab` e dei moduli rimasti senza lettori (knip), spec e2e Budget riscritte in Tracciamento, voce `cashflow-budget` tolta da `perf/mobile-budget.json`, guide `cashflow-tracciamento.md` e `cashflow-budget.md` riscritte (la seconda ridotta alle regole che restano: config, cron, «Fuori dal budget», email), riga in CLAUDE.md. Poi il giro Mac. | D-CF1, D-CF16, D-CF17, D-CF35 | `app/dashboard/cashflow/page.tsx`, `ExpenseTrackingTab.tsx`, `tabletComposition.ts`, `components/settings/tabs/CashflowTab.tsx`, `e2e/cashflow.*` |

| **CF11** · Ritocchi | § 5.2 punto 5 (forbice di oggi: `basso`/`alto` per giorno in `spendingTrend.ts`, capsula e etichette che non si tagliano in `AndamentoChart.tsx`, nulla sotto `desktop:`, lettura), § 5.3 (etichetta in basso a sinistra), § 5.6 (finestra e lettura, `resolveFlowWindow`), la legenda del mosaico con i soli segni disegnati (§ 5.5), il blocco «Budget dell'anno» con l'anno in corso (§ 5.5 regola 6, D-CF40). Prima del giro Mac. | D-CF36–D-CF40 | `spendingTrend.ts`, `AndamentoChart.tsx`, `AndamentoTile.tsx`, `cashflowNarrative.ts`, `tracciamentoSummary.ts`, `MosaicoTile.tsx` |

**Dopo CF10, prima del giro Mac**: i promemoria delle spese ricorrenti (riquadro «Da controllare» sotto il verdetto,
task PR1–PR3) hanno un dossier a sé, doc/promemoria-ricorrenze/README.md (D-PR9); il giro Mac unico misura anche
quelli.

CF1 va per prima perché corregge un difetto che oggi produce falsi «rischia di sforare» anche nella Panoramica e
nelle email, senza cambiare l'aspetto. CF2–CF9 si possono rivedere una alla volta; CF6 dipende da CF5 (la matita) e
CF4 (la lettura «puoi spendere ancora»); CF6b da CF6.

## 8. Decisioni

D-CF1–D-CF17 confermate dal proprietario il 2026-12-15 alle 20:21 («confermo»), sugli schizzi della pagina
V66D8t9qC26WJKjxV1Zn7J. D-CF18–D-CF25 prese nel thread di specifica lo stesso giorno: D-CF21–D-CF23 e D-CF25 alle 20:30
(risposte 2–5 «A»), D-CF18–D-CF20 e D-CF24 alle 20:35 («ok approvate», le proposte A sugli schizzi
AQBc9uMYyBPPCxHE9jUycN).

| ID | Decisione | Alternative scartate · motivo |
|---|---|---|
| D-CF1 | La scheda Budget sparisce: tutto in Tracciamento. | Tenere due schede: verdetti e cifre doppie (inventario F1–F5). |
| D-CF2 | Selettore del periodo: una griglia con tutti i mesi dell'anno (R1, opzione A). | Lista a scorrimento (B): più lenta per arrivare a un mese lontano. |
| D-CF3 | «Quanto mi rimane» = tetto − speso − spese in calendario fino a fine mese, su tutte le spese (R4). Il tetto non è la somma dei budget. | Somma dei budget: lascia fuori le categorie senza budget. |
| D-CF4 | Una sola stima di fine mese, che non moltiplica le spese fisse (R5, difetto F1); vale anche per Panoramica ed email del budget. | Proiezione lineare di oggi: fa scattare falsi «rischia di sforare». |
| D-CF5 | Verdetto: parla di budget nel mese in corso e in un mese futuro finché il tetto non è superato («A dicembre puoi spendere ancora 600 €»), con la riga finale del risparmio stimato; altrimenti il verdetto generico, che col tetto superato chiude «Il tetto di 1.900 € è superato dal 12, di 120 €». A 390 la striscia Restano · Al giorno · Fine mese. | Verdetto sempre sul budget: non ha senso a mese chiuso, per un anno o senza tetto. |
| D-CF6 | Andamento del mese: tre confronti (media dei mesi normali, mese scorso, stesso mese un anno prima), fascia min–max sempre visibile (la fascia è sostituita dalla forbice di oggi, D-CF36). | Media su 12 mesi con tutto dentro: i mesi eccezionali la spostano. |
| D-CF7 | La media esclude i mesi interi fuori scala: mediana + MAD, \|z\| > 3,5, pavimento 5% della mediana, almeno 6 mesi chiusi; anche i mesi troppo leggeri (R3). | Togliere le singole spese: scelta del proprietario sul mese intero. Tukey IQR: non riconosce marzo nei dati di prova. |
| D-CF8 | Il tetto nell'Andamento è una zona «oltre il tetto» sopra la sua quota, senza linea, nel colore `--chart-3` del tema (un poco più forte dello schizzo). | Linea piena (taglia il grafico), linea puntinata leggera, segno sull'asse. |
| D-CF9 | Spese e budget per categoria: il mosaico. Il tetto è la cornice che contiene tutto; ogni budget è un contenitore col suo vuoto; le categorie senza budget sono piene; blu speso, righe = calendario nella sua categoria, vuoto = carta del tema, rosso solo oltre il budget; tetto superato: vedi D-CF34. Le 11 regole sono nella pagina, § 3 (qui § 5.5). | Lista raggruppata e lista unica (piatte); tetto in una barra, capsule di ritmo, anelli; mosaico con contenitore «Senza budget» (quarta versione). |
| D-CF10 | «Fuori dal budget» (spunta su una spesa) sta in una riga sotto il mosaico, fuori dal tetto. | Dentro il mosaico: falserebbe il tetto. |
| D-CF11 | Tetto, budget del mese e dell'anno e avvisi si modificano in una finestra unica dalla matita, clonata da «Tetto e avvisi». | Scheda «Piano di spesa» (rimette una scheda); blocco chiuso in testa (spazio fisso per una cosa usata di rado). |
| D-CF12 | Entrate, spese e risparmio: un riquadro con due viste (pillola nella testa), le barre di oggi ripulite; il trio del periodo vive qui; nessuna riga a righe per il calendario (lo dicono le cifre); media del risparmio solo come cifra; escono «Spese a fine mese» e «per ogni euro speso…»; finestra di 12 mesi fino al mese scelto, un anno = i suoi 12 mesi, un periodo libero = solo i suoi mesi; il clic su una colonna apre quel mese. | Contenitori per mese (B); risparmio chiesto dal FIRE e entrate straordinarie segnate: non convincenti. |
| D-CF13 | Movimenti: gruppo «Da qui a fine mese» sopra le spese avvenute (senza altri segni); feed con totale del giorno, icona su quadratino neutro, voce + categoria · conto, centesimi piccoli; barra a chip, Feed · Tabella in pillola, CSV come icona; tabella Data · Voce · Categoria · Conto · Importo con intestazione ferma e totale in fondo. Nessun grafico (l'analisi resta in Analisi spese). | Feed e tabella di oggi; bordo a righe per il calendario (basta il titolo). |
| D-CF14 | Il tocco su un riquadro del mosaico o su una riga delle entrate filtra i Movimenti su quella categoria, con l'etichetta «Ristoranti ×». | Nessun legame tra i riquadri. |
| D-CF15 | Entrate per categoria resta un riquadro: la lista di oggi rifinita (icona, nome, cifra, quota, barra verde piena, «N voci» o «in calendario il N» dalla data della voce postdatata). | Righe dentro il riquadro 4; barra unica divisa; barra a righe per il calendario. |
| D-CF16 | Pagina a 1440: verdetto; Andamento e mosaico 6 + 6; Entrate, spese e risparmio (8) + Entrate per categoria (4); Movimenti a tutta larghezza. | 7 + 5 (mosaico stretto); Movimenti 8 + Entrate 4 (colonna destra vuota). |
| D-CF17 | Pagina a 390: verdetto con la striscia, Andamento aperto, poi righe chiuse Spese e budget · Entrate spese e risparmio · Movimenti · Entrate per categoria. Al posto del mosaico, le righe dei budget (tetto in testa, budget dal più pieno, «Senza budget» che si apre, budget dell'anno); tocco = filtro dei Movimenti. | Mosaico a 260 o 380 px: etichette perse, bersagli piccoli, troppa altezza per un'occhiata fuori casa. |
| D-CF18 | Il tocco su una categoria con sottocategorie fa entrare il mosaico nella categoria: la cornice è il budget della categoria, dentro le sottocategorie con le stesse regole (budget = contenitore col suo vuoto); «‹ Tetto» torna indietro e toglie il filtro. Così i budget per sottocategoria continuano a esistere. | Righe delle sottocategorie sotto il mosaico fermo (B): meno continuità con la regola «la cornice contiene tutto». Creare solo budget per categoria: perde una possibilità che l'app ha oggi. |
| D-CF19 | I budget per tipo («tutte le variabili») sono una pillola «Tutte · Variabili» nella testa del mosaico, presente solo se esiste un budget per tipo; sul tipo la cornice è il suo budget e dentro restano le sue categorie. | Una riga con la barra sotto il mosaico (B): un segno in più fuori dalla logica della cornice. |
| D-CF20 | Gli obiettivi di entrata restano salvati e si modificano nella finestra della matita; la pagina non li mostra. | «obiettivo 3.000 €» nella riga di Entrate per categoria: un segno in più per un uso raro. Cancellarli: perde dati. |
| D-CF21 | «Categorie a rischio» e la lista «Avvisi» escono dalla pagina (il mosaico non ha stima per categoria); le email del budget restano come sono. | Tenerne una parte: un riquadro in più per un'informazione che il verdetto e il rosso del mosaico già danno. |
| D-CF22 | Nella griglia del selettore i mesi futuri sono accesi fino all'ultimo mese con una voce in calendario. | Tutti spenti: gennaio 2027 con 893 € in calendario (caso d'uso 5) non si aprirebbe. |
| D-CF23 | Nella stima sono «fisse» le voci di tipo Fissa e Debito, contate una volta; le voci «fuori dal budget» stanno fuori dalla stima del tetto ed entrano, una volta, nel risparmio stimato. | Un'altra regola (per categoria, o per ricorrenza): la categoria ha già il suo tipo, e le ricorrenze future sono già nel calendario. |
| D-CF24 | Dopo la revisione la configurazione dei budget mantiene tutte le forme di oggi (tipo, categoria, sottocategoria, mese, anno, entrata); nessuna migrazione. | Cancellare le forme che il mosaico non mostrava: perde dati e scelte del proprietario. |
| D-CF25 | Il cron dello storico del tetto (`budgetHistory`) resta attivo anche se nessun riquadro lo legge più: costa poco e conserva i dati. | Toglierlo: dati persi per sempre se servissero più avanti. |
| D-CF26 | Quota dei budget annuali: sotto il mosaico dell'anno una fila di 12 contenitori, uno per mese, grandi quanto la quota, riempiti dalle spese delle categorie annuali; il mese scelto in blu. | Un contenitore del solo mese accanto al mosaico: non dice i picchi né il passo. Colonna verticale lungo il mosaico (con le categorie o con i mesi): con uno o due budget il mosaico è basso e a 120 px una quota vale 7 px. Contenitore dentro il tetto: mescola nello stesso disegno il rosso dei budget e il superamento lieve della quota, e non è dove il proprietario la voleva. |
| D-CF27 | La quota è fissa: somma dei budget annuali di categoria (e di sottocategoria senza budget annuale della categoria) ÷ 12; i budget annuali per tipo fuori. | Residuo ÷ mesi rimasti: cambia ogni mese e diventa un secondo budget (il consiglio «X al mese fino a dicembre» resta nella frase quando il passo è superato). Quota stagionale dagli anni scorsi: serve storia e non è più «budget ÷ 12». |
| D-CF28 | Colori: mesi passati in grigio ardesia (`--chart-5`), mese scelto blu, sopra la quota il colore dell'avviso (`--warning`); mai rosso, mai l'ambra del tetto. | Indaco (`--chart-1`): in Graphite è troppo vicino al blu dello speso. Solo contorni: troppo debole. Blu tenue o pieno per i mesi passati: confonde la media con lo speso del mese. Ambra/ocra chiara sopra la quota: si confonde con il tetto superato. |
| D-CF29 | Le frasi dicono il mese e il passo dell'anno in euro («Da gennaio 5.320 € su 6.000 €»). «È una media: un mese di picco ci sta» solo quando il mese supera la quota. Il consiglio «X € al mese fino a dicembre» solo quando il passo è superato. | «su 12 quote»: chiesto di scrivere la cifra. Una frase sempre rassicurante: inutile quando si è dentro la quota. |
| D-CF30 | Fumetto di un mese: speso, quota, scarto, le categorie che l'hanno riempito, il passo fino a quel mese. Niente «Apri il mese». Il tocco non filtra i Movimenti. | Senza le categorie: il proprietario le ha volute di nuovo. «Apri agosto»: in un mese chiuso la fila sparisce, quindi il link porta dove la quota non c'è più. |
| D-CF31 | La fila c'è nel mese in corso e nei mesi futuri, come i budget del mosaico. Tetto, R, verdetto e mosaico del mese non cambiano: la quota è una misura, non un budget. | Anche nei mesi chiusi: contro la regola 6 del mosaico. Contare nel tetto la quota al posto della spesa vera delle categorie annuali (per non sfondare il tetto ad agosto): cambia D-CF3 e il verdetto, rimandato. |
| D-CF32 | A 390: solo la quota del mese scelto, come riga dei budget in testa a «Budget dell'anno», con traccia tratteggiata in ardesia (M2). Il tocco apre le categorie e il passo. | Barra come le altre righe (M1): perde il segno di «media». La fila di 12 a 390: 21 px a mese, troppo fitta per un'occhiata. |
| D-CF33 | P5: quando i vuoti dei budget superano ciò che il tetto lascia (tetto non superato), ogni vuoto è stretto in proporzione, `vuoto × (tetto − usato) ÷ Σ vuoti`: la cornice vale il tetto e la somma dei bianchi è R. La lettura dice «Nei budget restano 525 € (…), ma il tetto ne lascia 100 €.»; le etichette restano «100 di 450 €». | Vuoti interi: la cornice conterrebbe più del tetto e il bianco sembrerebbe più spendibile di quanto dica il verdetto. |
| D-CF34 | Tetto superato: la cornice resta della sua misura e contiene tutto; il suo fondo si colora con la sfumatura della zona «oltre il tetto» dell'Andamento (`--chart-3`, 24% → 6% dal basso, I2), bordo `--chart-3`, pastiglia «+X €» nella testa; le celle restano blu. Sostituisce la «striscia fuori» di D-CF9. | Striscia fuori dalla cornice (dà la colpa alle celle che stanno a destra per caso); fascia in alto sopra le celle (sembra che ogni categoria sia sforata); fondo che si riempie dal basso (si vede solo nelle fessure); tinta fissa al 15%, due gradini 12/24%, intensità continua 8–30%. Schizzi `review-cashflow/cf6/tetto-*.png`. |
| D-CF36 | Andamento: al posto della fascia min–max, la **forbice di oggi** (§ 5.2 punto 5): a 1440 una capsula sul giorno di oggi tra il più basso e il più alto dei mesi normali a quel giorno, con mese e cifra ai capi, sempre leggibili; segue il mouse e torna su oggi. Sotto `desktop:` nessuna forbice nel grafico (curva, media cumulata, tetto). La lettura dice la forbice di oggi. Scelta (T4 a 1440, niente a 390) dal proprietario il 2026-12-16 alle 23:17. | Fascia di oggi (copre il grafico e la zona del tetto); capsula a fine mese (A, primo giro); capsula a oggi e a fine mese (B); solo la frase (C); capsula fissa senza o con etichette (T1, T2); righello fuori dal grafico (T3); fascia 25°–75° percentile; due linee per i mesi estremi. |
| D-CF37 | L'etichetta «oltre il tetto di X» sta in basso a sinistra della zona, sulla quota del tetto. 23:09. | In alto a sinistra (oggi: lontana dalla soglia); a destra (si scontra con la curva e la forbice). |
| D-CF38 | «Entrate, spese e risparmio»: con un mese tra gli ultimi 12 la finestra finisce nel mese di oggi e il mese scelto è solo evidenziato; un mese più vecchio o futuro tiene la finestra che finisce in esso. 23:09. | Finestra che finisce sempre nel mese scelto (D-CF12: per tornare a oggi serve il selettore); pulsante «Torna a oggi» (un comando in più per ciò che la colonna di destra già fa). |
| D-CF39 | I mesi chiusi restano senza budget (regola 6, D-CF31): né zona del tetto, né cornice, né frase. 23:09. | Solo il tetto (zona e frase, dal `budgetHistory`); tetto e budget come a fine mese; il tetto di ogni mese sulle barre delle spese. |
| D-CF40 | Con l'anno in corso il riquadro del mosaico mostra il blocco «Budget dell'anno» (mosaico degli annuali e fila delle quote senza mese acceso); un budget si mostra finché il suo periodo è aperto. Proprietario, 2026-12-16 alle 23:24 («mi hai convinto»). | Budget mensili ×12 nel mosaico dell'anno (cambiano significato: le compensazioni tra mesi nascondono la disciplina del mese; i mensili cambiano nell'anno e ×12 col valore di oggi è falso per i mesi passati; budget veri e sintetici nello stesso disegno). Conteggio dei mesi sopra il budget per categoria (uno storico, vicino a ciò che D-CF39 esclude). Niente budget nell'anno (oggi: l'annuale si vede da dicembre ma non da «2026»). |
| D-CF35 | P1, 1440 senza Andamento (anno, «da inizio anno», periodo libero): riga 1 «Entrate, spese e risparmio» 8 + «Entrate per categoria» 4, riga 2 il mosaico a tutta larghezza, riga 3 Movimenti 12. Scelta dal proprietario il 2026-12-16 alle 12:07 sui render `review-cashflow/cf10/p1-*.png` (opzione B). | A: mosaico in riga 1 a tutta larghezza (l'anno apre sui budget, ma il periodo lungo chiede prima entrate e spese). C: «Entrate, spese e risparmio» al posto dell'Andamento accanto al mosaico, Movimenti 8 + Entrate 4 (il grafico dei 12 mesi stretto a 6 colonne). |
| D-CF41 | Nessuna proiezione delle spese, in nessuna superficie (Panoramica, Tracciamento, scheda di una categoria in Analisi, email): solo speso, in calendario, quanto resta del tetto e quanto al giorno; gli avvisi scattano solo su soglie superate. Supera D-CF4 e D-CF23 e il § 5.1. Proprietario, 2026-12-22. | Tenere la stima solo su alcune categorie; tenerla con un'altra formula: resta una moltiplicazione di ciò che è capitato finora. |
| D-CF42 | Un solo tipo «Spesa»: la categoria dice dove vanno i soldi, una ricorrenza o le rate rendono «fissa» la VOCE. Tipi: Spesa · Debito · Entrata · Trasferimento. Una voce salvata può diventare la prima di una serie. I budget restano di categoria o sottocategoria, più il tetto; quelli per tipo spariscono (la finestra li nomina con la cifra): supera D-CF19 e, per il tipo, D-CF24. I dati salvati non vengono riscritti: `fixed` si legge come `variable`. Proprietario, 2026-12-22. | Tenere fissa e variabile come tipi: la stessa categoria (Casa) contiene affitto e bollette. Riscrivere i dati: non si torna indietro. |
| D-CF43 | Accantonamenti: una spesa futura contata oggi, nella sua categoria, senza toccare i conti. Quando arriva, la spesa sceglie l’accantonamento: dal conto esce tutto, nel mese conta solo la parte scoperta. L’avanzo resta, diventa risparmio o passa a un’altra categoria, nel mese in cui era stato accantonato. Il budget guarda ciò che conta e una nota grigia dice se senza l’accantonamento sarebbe stato superato. `doc/guide/accantonamenti.md`. Proprietario, 2026-12-22. | Un fondo generico o una quota mensile: senza una spesa prevista è risparmio, non una spesa. Mettere l’avanzo nel mese corrente: mostrerebbe un risparmio che non è di quel mese. |
| D-CF44 | Nel mosaico ogni riquadro si legge per intero: nome (anche su più righe), cifra e pastiglia, «+86 €» rossa oltre il budget e «−144 €» verde per quanto resta. Un riquadro troppo piccolo si ingrandisce del minimo che serve e, se non basta, il mosaico cresce in altezza (fino a 520 px): le aree restano in euro finché le etichette ci stanno. La riga sotto resta per «Altre N» e quando nemmeno così ci si sta. Supera la regola 8 di § 5.5 sui riquadri senza etichetta | Proprietario, 2026-12-23 |
| D-CF45 | In «Andamento del mese» i mesi della media si tolgono e si rimettono a mano; la scelta resta sull'account. Niente fascia di minimo e massimo nel grafico giorno per giorno | Proprietario, 2026-12-24 |
| D-CF46 | In cima a Cashflow tre cifre grandi del periodo scelto: Entrate, Uscite, Risparmio | Proprietario, 2026-12-24 |
| D-CF47 | Nel mosaico chi non ha budget dice «senza budget»; toccando una categoria si aprono le sue voci per sottocategoria con i totali: spese, somma dei budget, quanto oltre, quanto senza budget. Movimenti resta filtrato sulla categoria aperta (completa D-CF14) | Proprietario, 2026-12-24 |
| D-CF48 | «Andamento del mese» ha due viste, «Giorno per giorno» e «Mesi a confronto»: un punto per mese con lo speso fino al giorno di oggi, con media, minimo e massimo. I mesi esclusi valgono per tutte e due | Proprietario, 2026-12-24 |
| D-CF49 | Un conto può essere di buoni pasto: si dice quanto vale un buono e, quando cambia, da quale giorno. Cashflow mostra quanti ne restano, divisi per valore; si spendono per primi i più vecchi | Proprietario, 2026-12-24 |
| D-CF50 | Analisi spese torna una scheda di Cashflow (Tracciamento · Analisi spese · Centri di Costo · Divisione); «Entrate e spese» ha solo Cashflow e Buste paga. Il vecchio indirizzo porta alla scheda, con i suoi filtri | Proprietario, 2026-12-25 |
| D-CF51 | Centri di Costo si apre sull'elenco dei centri attivi con spese ed entrate, più «Nuovo centro». Via Totale, Dormienti e il verdetto dell'elenco; gli archiviati restano sotto, chiusi | Proprietario, 2026-12-25 |
| D-CF52 | I due riquadri in cima a Tracciamento si vedono interi all'apertura: il mosaico prende l'altezza che resta nella finestra, con testi un po' più piccoli | Proprietario, 2026-12-25 |
| D-CF53 | «Portafogli» anche in Patrimonio, accanto a Costi, metà e metà | Proprietario, 2026-12-25 |
| D-CF54 | Obiettivo di risparmio mensile: accanto a Risparmio, due righe una sull'altra alte quanto la cifra, quanto è in più sopra e l'obiettivo sotto con l'etichetta «raggiunto»; se non è raggiunto una riga sola, quanto c'è finora, con «obiettivo non raggiunto». Vale dal mese in cui si imposta; i mesi chiusi tengono il loro | Proprietario, 2026-12-25 |
| D-CF55 | L'interruttore del tipo di grafico sta in alto a destra nel riquadro, sottile e di un altro colore: «Andamento mensile · Confronto a oggi». Sotto resta la scelta del mese con cui confrontare | Proprietario, 2026-12-25 |
| D-CF56 | I «Salvadanai» sono una sezione diversa dagli accantonamenti: soldi di cui si tiene traccia ma che non contano in entrate, uscite e patrimonio. Un'entrata messa in salvadanaio e una spesa pagata da lì si vedono nei Movimenti con un colore e un'etichetta propri | Proprietario, 2026-12-27 |
| D-CF57 | Quello che c'era già in un salvadanaio si scrive quando lo si crea, senza una nuova entrata né un accantonamento | Proprietario, 2026-12-27 |
| D-CF58 | Un salvadanaio si riempie con un'entrata o con una parte dei risparmi presa da un conto di liquidità: in quel caso il saldo del conto scende, mentre entrate, spese e risparmio del mese restano come sono, e i Rendimenti lo leggono come un prelievo | Proprietario, 2026-12-27 (richiesta); effetto su mese e Rendimenti proposto in chat |
| D-CF59 | Un'entrata messa in un salvadanaio e una spesa pagata da lì possono avere un centro di costo: nel centro si contano come le altre (totale, tetto, grafici), nel mese no. «Dai risparmi» non ha centro: non è né un'entrata né una spesa | Proprietario, 2026-12-28 (richiesta); il conteggio nel centro proposto in chat |
| D-CF60 | Per ora un salvadanaio si riempie solo da un'entrata, come se non fosse mai arrivata: fuori da entrate del mese e dell'anno e dal patrimonio, visibile nei Movimenti e nel centro di costo. «Dai risparmi» non si registra più (sostituisce D-CF58 per i movimenti nuovi; quelli già scritti restano e si possono eliminare). La scheda «Salvadanaio» di «Nuova voce» crea soltanto un salvadanaio, con o senza un importo già dentro | Proprietario, 2026-12-28 |

D-CF26–D-CF32 prese nel thread «Definire la quota mensile dei budget annuali» il 15/12/2026: fila (23:18, «mi convince la fila»),
fumetto senza «Apri» (23:18), colori «combo 1» (23:30), «su 6.000 €» e fumetto con le categorie (commenti alla pagina,
23:25–23:27, ora italiana), M2 e tocco (23:34). D-CF27, D-CF31 e il testo intero confermati alle 23:36 («ok vai»).

## 9. Punti aperti

- **P1 · 1440 senza Andamento**: chiuso il 2026-12-16 con D-CF35 (Entrate, spese e risparmio + Entrate per categoria
  in riga 1, mosaico in riga 2).
- **P2 · Opacità della zona «oltre il tetto»**: 0,24 di partenza, da decidere sul Mac nei due temi (§ 5.3).
- **P3 · Lime Frost e Graphite** per `--chart-3` nel fondo della cornice del tetto superato (molto tenue in scuro) e per il blu del mosaico in scuro:
  verifica visiva al giro Mac.
- **P4 · Il trio «↑ 121,2%» a 390** (cieco della guida di Tracciamento): con il trio spostato nel riquadro 4 la
  questione si riapre; la decisione resta al proprietario quando la pagina esiste.
- **P5 · Budget con vuoto più grande di quanto il tetto lasci**: chiuso il 2026-12-16 con D-CF33 (vuoti stretti in
  proporzione), sullo schizzo `review-cashflow/cf6/p5-schizzo.png`.
- **P6 · Un budget annuale creato a metà anno**: la fila mostra le spese di quelle categorie anche nei mesi prima del
  budget, contro una quota che allora non c'era. Proposta: nessuna eccezione (come il mosaico dell'anno, «2026, da
  gennaio»). Da rivedere solo se dà fastidio nell'uso.
- **P7 · Il tetto ad agosto**: una spesa annuale grossa sfonda il tetto del mese anche se l'anno va bene (alternativa
  scartata in D-CF31). Da riprendere dopo CF10, se il proprietario lo chiede.

## 10. Criteri di accettazione

Cifre inventate e tonde (WORKFLOW.md regola 7) nei test; i valori dei dati di prova degli schizzi (account
`cashflow@example.com` sugli emulatori, anch'essi inventati) servono al confronto con le pagine.

### 10.1 La stima (CF1) — test di `spendingProjection`, `budgetUtils`, `overviewNarrative`

Oggi = 10 novembre 2026 (`d` = 10, `n` = 30). Tetto 2.000 €. Righe: 02/11 affitto 900 € (fissa); 03/11 spesa 120 €,
06/11 cena 180 € (variabili); 05/11 regalo 200 € (variabile, «fuori dal budget»); 20/11 bolletta 100 € (fissa, in
calendario); 27/11 stipendio 3.000 € (entrata, in calendario).

1. `F` = 900, `V` = 300, `C` = 100, `X` = 200.
2. **Stima del tetto** = 900 + 300 / 10 × 30 + 100 = 900 + 900 + 100 = **1.900 €** (oggi l'app direbbe (900 + 300) /
   10 × 30 + 100 = **3.700 €**: il test fallisce senza la correzione).
3. **Stima di tutte le spese** = 1.900 + 200 = **2.100 €**; risparmio stimato = 3.000 − 2.100 = **900 €**.
4. **Restano** = 2.000 − 1.200 − 100 = **700 €**; **al giorno** = 700 / 20 = **35 €**; **ritmo** = 300 / 10 = **30 €**.
5. **Giorno di sforamento** (`projectCrossingDay`): al 30 si arriva a 1.200 + 30 × 20 + 100 = 1.900 ≤ 2.000 →
   **nessuno** (oggi: 1.200 + 120 × (g − 10) supera 2.000 il **17**).
6. **Panoramica**: payload con `expenses` = 1.500 (avvenute 1.400 + calendario 100, tutte le spese),
   `expensesScheduled` = 100, `expensesOnceToDate` = 1.100 (900 + 200) → «al ritmo attuale» = 1.100 + (1.400 − 1.100)
   / 10 × 30 + 100 = **2.100 €** (= punto 3). Payload v25 senza il campo → la stima di prima, 1.400 / 10 × 30 + 100 =
   4.300 €.
7. Giorno 3 (`d` < 4): nessuna stima, nessun ritmo.

Sui dati di prova del 14 dicembre (tetto 1.900, speso 1.206 di cui 893 fisse, 94 in calendario, `n` = 31): stima
**~1.680 €** (893 + 313 / 14 × 31 + 94 = 1.680,1), non ~2.764 €.

### 10.2 La media dei mesi normali (CF2) — test di `spendingTrend`

Dalla ricerca (pagina completa, R3), verificabili a mano:

| Caso | Totali dei mesi chiusi | m · MAD · MAD* | Soglie | Esclusi | Media prima → dopo | Min · max dopo |
|---|---|---|---|---|---|---|
| A · un divano | 2.000 · 2.100 · 1.900 · 2.050 · 4.300 · 2.000 | 2.025 · 50 · 101,25 | 1.499,61 – 2.550,39 | 4.300 (z 15,16) | 2.391,67 → **2.010,00** | 1.900 · 2.100 |
| B · mesi quasi identici | 2.000 × 5 · 2.010 | 2.000 · 0 · 100 | 1.481,10 – 2.518,90 | nessuno (senza il 5% la MAD è zero e 2.010 sarebbe escluso) | 2.001,67 → **2.001,67** | 2.000 · 2.010 |
| C · pochi mesi | 2.000 · 2.100 · 6.000 · 2.050 · 1.950 | — | — | nessuno: servono 6 mesi | **2.820,00** | 1.950 · 6.000 |
| E · mese troppo leggero | 2.000 · 2.100 · 1.900 · 2.050 · 300 · 2.000 | 2.000 · 50 · 100 | 1.481,10 – 2.518,90 | 300 (z −11,47) | 1.725,00 → **2.010,00** | 1.900 · 2.100 |

(In A: scarti dalla mediana 25, 75, 125, 25, 2.275, 25 → MAD = (25 + 75) / 2 = 50, MAD* = max(50, 101,25) = 101,25;
z del divano = 0,6745 × 2.275 / 101,25 = 15,16. In E: m = 2.000; scarti ordinati 0, 0, 50, 100, 100, 1.700 → MAD =
(50 + 100) / 2 = 75, MAD* = max(75, 100) = 100; z del mese leggero = 0,6745 × (−1.700) / 100 = −11,47. Soglia in euro
= m ± 3,5 / 0,6745 × MAD* = m ± 5,189 × MAD*.) La riga sotto il grafico del caso A: «Fuori dalla media 1 mese fuori scala: {mese} (4.300 €).»

Dati di prova (12 mesi chiusi, dic 2025–nov 2026): m 2.453,98, MAD 157,49, soglie 1.636,76 – 3.271,20; esclusi
marzo (3.460,38, z 4,31), luglio (4.453,46, z 8,56), agosto (4.420,70, z 8,42); media 2.808,60 → **2.374,29**,
«Media 9 mesi»; fascia aprile 1.964,23 · novembre 2.631,80. Lettura al 14 dicembre: «Al 14 dicembre hai speso 1.206 €,
403 € in meno di un mese normale agli stessi giorni. Un mese normale chiude tra 1.964 € e 2.632 €, sopra il tuo tetto
di 1.900 €.»

**Forbice di oggi (CF11, D-CF36)**, a mano: tre mesi normali con cumulata al giorno 10 di 900 € (A, totale 2.000 €),
700 € (B, totale 2.400 €), 1.000 € (C, totale 2.200 €) → `basso(10)` = 700 € (B), `alto(10)` = 1.000 € (C). La fascia
di prima avrebbe letto al giorno 10 le curve di A (il totale più piccolo, 900 €) e di B (il più grande, 700 €): un
intervallo rovesciato. Con 650 € spesi al 10: «sei sotto il più leggero»; 800 €: «sei dentro»; 1.050 €: «sei sopra il
più pesante». Dati di prova al 16 dicembre: aprile 1.403 € · novembre 2.075 €, speso 1.268 € → «sei sotto il più
leggero».

### 10.3 Il verdetto e la striscia (CF4) — test di `trackingBudget` e `cashflowNarrative`

Con la fixture di 10.1 (10 novembre):

1. Titolo «A novembre puoi spendere ancora 700 €.»; frase «Sul tetto di 2.000 € hai speso 1.200 € e ne hai 100 € già
   in calendario: restano 700 €, circa 35 € al giorno per 20 giorni. Al ritmo attuale chiudi a ~1.900 €, dentro il
   tetto.»; riga finale «Con lo stipendio del 27 il mese chiude con un risparmio di circa 900 €.» Striscia Restano
   700 € · Al giorno 35 € · Fine mese ~1.900 €.
2. Aggiungi 08/11 una variabile di 300 €: `V` = 600, ritmo 60 €; stima = 900 + 1.800 + 100 = **2.800 €** > 2.000;
   restano 2.000 − 1.500 − 100 = **400 €**, al giorno 400 / 20 = **20 €**; sforamento: 1.500 + 60 × (g − 10) + calendario
   supera 2.000 il **19** (al 18: 1.500 + 480 = 1.980; al 19: 1.500 + 540 = 2.040).
   Titolo «A novembre puoi spendere ancora 400 €, ma al ritmo attuale lo superi il 19.»; «per restarci servono 20 € al
   giorno, oggi ne spendi 60 €. Al ritmo attuale chiudi a ~2.800 €.»
3. Tetto superato: la fixture 10.1 con 04/11 una variabile di 900 € → avvenute nel budget 2.100 > 2.000; il totale
   corrente (02: 900, 03: 1.020, 04: 1.920, 06: 2.100; il regalo del 5 non conta) supera 2.000 il **6**; modalità
   generica con la frase finale «Il tetto di 2.000 € è superato dal 6, di 100 €.»
4. Mese futuro (dicembre 2026 visto il 10 novembre) con una sola riga 01/12 affitto 900 €: «A dicembre hai già 900 € in
   calendario.» «Sul tetto di 2.000 € restano 1.100 € per il resto del mese.» Striscia Restano 1.100 € · In
   calendario 900 €.
5. Senza tetto: verdetto generico, frase finale «Imposta un tetto per sapere ogni giorno quanto puoi spendere
   ancora.»; striscia Spese · Entrate · Fine mese (~2.100 €).
6. Ottobre (mese chiuso) o il 2026: verdetto generico invariato, nessuna frase sul tetto.

Sugli schizzi (14 dicembre): «puoi spendere ancora 600 €, circa 35 € al giorno per 17 giorni, ~1.680 €, risparmio
circa 1.420 €»; con 1.520 € spesi «286 €, lo superi il 22, 17 € al giorno, oggi 45 €, ~2.375 €, risparmio circa 725 €».

### 10.4 Il mosaico (CF6) — test di `budgetMosaic`

Fixture di 10.1 con budget del mese Alimentari 450 (speso 120, sottocategorie Supermercato budget 300 speso 100,
Mercato senza budget speso 20) e Ristoranti 150 (speso 180); categorie senza budget Affitto 900, Bollette 100 in
calendario; regalo fuori dal budget.

1. Aree: Affitto 900; Alimentari max(450, 120) = 450; Ristoranti max(150, 180) = 180 con 30 rossi; Bollette 100 a
   righe; vuoto della cornice = 2.000 − 900 − 450 − 180 − 100 = **370**. Vuoti: Alimentari 330 + cornice 370 = **700**
   = «restano» del verdetto.
2. Il regalo non è nel mosaico; riga «Regalo 200 € (…) è fuori dal budget: non conta nel tetto.»
3. Tocco su Alimentari: cornice 450; Supermercato contenitore 300 (vuoto 200), Mercato 20 piena; vuoto della cornice
   450 − 300 − 20 = **130**; «restano 330 €».
4. Tetto superato (aggiungi una spesa senza budget di 800 €): usato nel tetto 1.300 + 800 = 2.100 → cornice col fondo
   `--chart-3` e pastiglia **+100 €**; il vuoto di Alimentari (330) sparisce e la lettura lo nomina («Alimentari aveva ancora
   330 € di budget, che il tetto non lascia più spendere»).
5. «Altre N»: con tetto 2.000 una categoria senza budget e senza calendario da 39 € (< 40 = 2%) entra in «Altre»
   solo se ce n'è almeno un'altra; da 40 € resta da sola.
6. La disposizione squarified: somma delle aree dei rettangoli = area della cornice (± 0,5 px²), nessuna
   sovrapposizione, rapporto dei lati peggiore ≤ quello di una disposizione a striscia sulla stessa lista (test di
   proprietà).

**La quota dei budget annuali (§ 5.5.1)** — test di `annualQuota` e `cashflowNarrative`. Fixture: budget annuali Viaggi 2.000, Casa 1.200, Regali 1.000, Salute 900, Abbigliamento 600, Formazione 300. Ci
sono anche un budget annuale di sottocategoria Casa › Manutenzione 400 e uno per tipo Variabili 5.000. Spese 2026
nelle categorie annuali, per mese: gen 125, feb 80, mar 450, apr 260, mag 180, giu 300, lug 520, ago 1.650 (Viaggi
1.500, Regali 150), set 240, ott 610, nov 520. Dicembre: Regali 180 avvenute + 40 in calendario, Abbigliamento 120,
Salute 45. Oggi 14/12/2026.

7. **Quota**: Q = 6.000 ÷ 12 = **500**. Casa › Manutenzione non conta (Casa ha un budget annuale), Variabili non
   conta. Togliendo il budget di Casa, Manutenzione entra: Q = (6.000 − 1.200 + 400) ÷ 12 = **433,33**, mostrata
   «433 €».
8. **Dicembre**: u = 180 + 40 + 120 + 45 = **385**, restano **115**. U = 125 + 80 + 450 + 260 + 180 + 300 + 520 +
   1.650 + 240 + 610 + 520 + 385 = **5.320**, E = **6.000**. Frase «Dicembre: 385 € della quota di 500 €. Da gennaio
   5.320 € su 6.000 €.»
9. **Fuori dal budget**: una riga Regali di 250 € a dicembre con `excludeFromBudget` lascia u = **385**.
10. **Agosto nella fila**: u = 1.650 > 2Q → il contenitore si ferma a 2Q con «↑». Il fumetto dice +**1.150**, Viaggi
    1.500, Regali 150 e «Da gennaio a fine agosto **3.565** di **4.000** €: **435** € sotto».
11. **Mese sopra la quota**: con in più Casa 210 € a dicembre, u = **595**, «95 € sopra la quota di 500 €. È una
    media: un mese di picco ci sta. Da gennaio 5.530 € su 6.000 €.»
12. **Passo superato**: con il mese scelto agosto e agosto a 2.485 (U gen–ago = **4.400**, E = **4.000**): «400 € oltre
    il passo. Per restare nei budget dell'anno: **400** € al mese fino a dicembre.» ((6.000 − 4.400) ÷ 4.)
13. **Budget dell'anno superati**: dicembre con U = 6.300 → «Da gennaio 6.300 € su 6.000 €: i budget dell'anno sono
    superati di **300** €.», senza consiglio.
14. **Un solo budget**: Viaggi 2.000 → Q = **166,67**, intestazione «167 € al mese · 2.000 € ÷ 12». Giugno con 120 →
    restano **47** (46,67 arrotondato).
15. **Quando**: con il mese scelto novembre (chiuso), «Tutto il 2026» o un periodo libero, nessuna fila (funzione →
    `null`). Con il mese scelto gennaio 2027, la fila è del 2027.
16. **Tetto invariato**: R e le aree del mosaico del mese (criteri 1–6) sono identici con e senza i budget annuali.

### 10.5 Le altre task

- **CF3**: con righe da marzo 2024 a gennaio 2027 e oggi 10/11/2026: 2024 da marzo acceso, 2026 tutto acceso,
  gennaio 2027 acceso, febbraio 2027 spento; «Tutto il 2026» = `{ kind: 'year', year: 2026 }`.
- **CF5**: tetto 2.000, budget del mese 450 + 150 → «Restano 1.400 € del tetto per le categorie senza budget»; con
  1.500 + 600 → «I budget del mese superano il tetto di 100 €» e «Salva» spento; «Annulla» non scrive nulla
  (`useBudgetConfig` non chiamato); i budget per tipo, sottocategoria ed entrata salvati prima restano identici dopo
  un «Salva» che non li tocca (test di andata e ritorno).
- **CF7** (con D-CF38, oggi 16/12/2026): periodo novembre 2026 → finestra gen–dic 2026 con novembre evidenziato;
  marzo 2026 → gen–dic 2026; gennaio 2025 → feb 2024–gen 2025; gennaio 2027 → feb 2026–gen 2027 (prima di D-CF38:
  novembre → dic 2025–nov 2026); periodo 2026 → gen–dic; periodo libero
  15/03–20/05 → mar, apr, mag. Media del risparmio solo sui mesi chiusi della finestra.
- **CF8**: nel mese in corso le righe dopo oggi stanno nel gruppo «Da qui a fine mese» con il loro totale; un mese
  chiuso non ha il gruppo; il totale in fondo alla tabella = somma delle righe mostrate (filtri inclusi).
- **CF9**: due entrate in calendario il 20 e il 27 → «in calendario il 20 e il 27»; una arrivata e una no → «2 voci ·
  il 27».
- **CF10**: `/dashboard/cashflow?tab=budget` apre Tracciamento; nessun link dell'app porta a `tab=budget`; nessun
  modulo senza lettori (knip pulito sulle cartelle toccate); `e2e/cashflow.tracciamento.spec.ts` e la composizione
  mobile coprono verdetto budget, mosaico, finestra della matita e filtro dal tocco; il giro Mac verde (perf,
  mobile, e2e, giudizio visivo a 1440 e 390 nei due temi).
