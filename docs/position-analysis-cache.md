# Position Analysis Cache

Position analysis stores reusable engine results for a normalized chess position. It is shared by browser free analysis, Repertoire Builder candidate-impact analysis, browser imported-game analysis, and backend Stockfish batch analysis.

## Stored Data

`Position` is the canonical position row, mapped to `ImportedGamePosition`. Its unique `positionDataCompact` bytes dedupe equivalent positions. Normalized FEN ignores halfmove and fullmove counters: repositories encode it for identity queries and decode compact bytes to return the same `normalizedFen` domain/API strings.

`Position` persists only its integer `id` and required `positionDataCompact` bytes. The compact UNIQUE index provides identity; all existing relations retain their Position IDs. Single analysis creation, bulk analysis creation and indexed-ply creation write only compact bytes. Repositories decode those bytes to expose the unchanged `normalizedFen` domain/API values. There is no legacy fallback; missing, malformed or unexpected compact data raises an explicit invariant error.

The [fixed pilot](operations/position-data-pilot.md), [shadow rollout](operations/compact-position-shadow-rollout.md) and [runtime cutover](operations/compact-position-runtime-cutover.md) remain historical rollout records. The [final storage cleanup](operations/compact-position-storage-cleanup.md) removes the legacy FEN/hash/fixed-pilot columns and hash index through a forward migration after the compact read runtime is deployed. Historical migrations remain unchanged.

`PositionAnalysis` is one cached analysis row per position. It can be compact or rich:

- Compact rows store scalar best move/eval only: `bestMoveUci`, `bestScoreCpWhite`, and `bestMateWhite`. Their database `lines` value is SQL `NULL`. Imported-game analysis uses compact depth 12, MultiPV 1, and one PV move for classification.
- Rich rows store scalar best move/eval and up to three engine lines/PVs. Interactive board analysis requests up to three lines, with a depth-18 local Stockfish fallback. Rich rows are considered reusable for interactive navigation when the best line is depth 17 or deeper and the required legal PV lines are present.

Single-position, position-ID and bulk FEN lookups retrieve the analysis and canonical compact identity in one indexed SQL join. The unique compact identity and position-analysis foreign key indexes support this lookup, avoiding a separate database round trip to load the related position.

API responses keep a stable shape: `PositionAnalysis.lines` is always an array. Compact rows are exposed as `lines: []`.

`ImportedGamePly` stores per-game analysis fields: `scoreLossCp` and `classificationCode`. These fields belong to the game ply because classification depends on the played move and game context, even when reusable eval data comes from `PositionAnalysis`.

`GameAnalysisRun` stores run status, progress, and final accuracy/classification summary for one imported game analysis run.

## Frontend Flow

The frontend routes position analysis through `PositionAnalysisCacheService`, which owns the analysis profiles and cache requirements. Feature stores request analysis by intent: interactive board features call the rich interactive path, while imported-game analysis calls the compact game path.

Browser imported-game analysis first bulk-lookups known cached positions with `POST /api/position-analysis/bulk-lookup`. It uses compact persistence and a `best-eval` cache requirement, so compact rows are reusable when they have a legal best move and a usable eval.

Missing positions are analyzed with browser Stockfish. Results are placed into the in-memory cache immediately so classification can continue with full transient lines. Position-analysis saves are deferred and deduped by normalized FEN, then compact-persisted in chunks through `POST /api/position-analysis/bulk-store`.

Free Analysis, Opening Analysis, Game Detail, the line editor, and post-training tactical analysis all use the rich interactive path with the `lines` cache requirement. The shared cache service enables Lichess enrichment by default for this path and for the awaited rich lookup. A compact row is insufficient for the interactive lines requirement. When the cloud lookup and local cache cannot supply usable lines, the browser runs Stockfish and rich-saves the result. The ordinary local cache requirement remains a best-line depth of 17 or higher with the required legal PV lines. The engine panel retrieves its seed through `GET /api/position-analysis?fen=...&useLichess=true`.

Repertoire Builder keeps the authenticated candidate response and its stored engine evidence authoritative for the current rank. When a returned candidate has no usable stored engine value, the page-scoped Builder store separately requests one awaited rich analysis for the decision position, reuses matching MultiPV lines, and sequentially analyzes any remaining candidate-result positions with the compact depth-12 profile. New compact results are flushed through the existing bulk-store path before the UI labels them saved. These browser results power the board eval bar and the explicitly separate candidate-impact presentation; they do not rewrite or rerank the current candidate response.

Per-game ply score loss and classification are stored separately with the existing batched `PATCH /api/imported-games/:gameId/plies/analysis` request. The game analysis run is created only after pending position-analysis saves have been flushed.

## Opt-in Lichess Cloud Evaluation

`PositionAnalysisService.getPositionAnalysis(fen, useLichess = false)` is the single-position lookup boundary for API and backend callers. The shared Angular `PositionAnalysisCacheService` enables `useLichess=true` by default for both `analyzeInteractiveRichPosition` and `getOrAnalyzeRichPosition`, covering all engine workbench consumers and the Repertoire Builder decision-position lookup. The compact browser profile and backend worker continue to use local database lookups. Automated tactical attempt scoring continues to use its existing local gameplay engine profile.

With opt-in enabled, the server first checks the existing persisted analysis. A complete rich result at depth 20 or higher is sufficient, regardless of provenance. Completeness requires three distinct legal first moves (or every legal move when fewer are available), consecutive MultiPV ranks, one score or mate for each, and a depth of at least 20 for each line. Browser cache reuse applies the shared chess-domain completeness check with the existing interactive depth profile. A rich interactive lookup first reuses a complete depth-20+ in-memory result with persisted row IDs. Overlapping HTTP lookups for the same normalized position share a single request. A lower-depth or unpersisted result remains eligible for a server lookup. Terminal positions skip the upstream lookup.

For absent, compact, or insufficient rich analysis, the service requests up to three lines from the same Lichess cloud client used by the Lab. A qualifying result is stored using the existing rich analysis write path and returned after persistence. Under the position write lock, complete depth-20+ analysis takes precedence over a deeper but incomplete row. A concurrently persisted qualifying row is reused. The browser displays usable local lines while an upgrade is pending and reuses the saved result without starting Stockfish or writing the result again. The engine widget shows a single compact depth readout, using a range when the available variations have different depths. Lower-depth or incomplete cloud results leave the existing analysis available. The usual depth-18 interactive Stockfish fallback remains available when the returned analysis is insufficient for the browser's regular cache requirement.

Definitive misses and insufficient results are remembered by normalized FEN for 90 days in a process-local cache capped at 10,000 entries. The service coalesces overlapping lookups for the same position, allows up to four pending cloud lookups, and uses the provider client's serialized requests and 60-second cooldown after HTTP 429. After a miss or temporary failure, the service reads the current cache so it can also reuse analysis saved while the upstream request was pending. Temporary failures remain retryable. Saturated requests return local analysis and remain eligible for a later lookup. Restarts and capacity eviction allow earlier rechecks.

Positions are enriched as encountered through rich interactive requests. The same canonical position and rich JSON representation are reused, with no new database fields, provenance markers, lookup-history rows, background scans, or bulk dataset imports. Existing rich rows below the threshold become eligible as they are revisited. Depth and completeness determine whether another lookup is needed. The Lab is a separate read-only diagnostic consumer of the same upstream client. The opted-in response uses `Cache-Control: private, no-store`. The lookup can write and must be routed to a write-capable API deployment (currently the existing Render fallback). The future opening tree can use the same rich lookup for positions of interest. For bulk hydration, Lichess provides an exported evaluation dataset. [Lichess Cloud Eval API](https://lichess.org/api#tag/Analysis/operation/apiCloudEval).

## Backend Batch Flow

Backend Stockfish batch analysis first checks the database cache through `PositionAnalysisService.getPositionAnalysis`.

If no stored row exists, it analyzes the position with the configured backend engine and creates a transient in-memory analysis object. `STOCKFISH_ENGINE=local` uses the executable from `STOCKFISH_PATH` and remains the default rollback path. `STOCKFISH_ENGINE=wasm` uses the API workspace's npm `stockfish` package in a worker thread, so batch analysis does not require a system Stockfish binary. Classification can use transient full lines immediately; real database ids are not required for classification.

New position-analysis inputs are buffered per game and persisted in bulk chunks through `PositionAnalysisService.storePositionSearches`. Backend batch persists compact rows, so full engine PVs are not written to `PositionAnalysis.lines` for imported-game analysis. Compact batch persistence stores only `bestMoveUci`, `bestScoreCpWhite`, and `bestMateWhite`.

Ply score loss and classification updates are buffered separately and flushed in chunks through `updateImportedGamePlyAnalysis`, which uses set-based SQL.

Before `completeRun`, pending position saves and pending ply updates are fully flushed. The final summary is computed from the persisted ply-analysis fields and stored position-analysis rows.

## Endpoints

- `GET /api/position-analysis`: returns one cached analysis row for a FEN, or null. Optional `useLichess=true` enables the documented cloud upgrade policy. It never runs an engine.
- `POST /api/position-analysis/bulk-lookup`: returns stored rows for a set of FENs. Missing positions are omitted.
- `POST /api/position-analysis/store`: stores one client/backend-engine position analysis. Use `persistenceMode: "compact"` for imported-game analysis and `persistenceMode: "rich"` for free/interactive analysis.
- `POST /api/position-analysis/bulk-store`: stores up to 500 client/backend-engine position analyses and returns `{ positionAnalyses }`.

## Invariants

- Normalized FEN ignores halfmove and fullmove counters.
- `Position.positionDataCompact` is the runtime lookup and deduplication identity; no other Position identity/FEN representation is persisted.
- `PositionAnalysis.positionId` is unique, so there is one reusable analysis row per position.
- Compact writes do not downgrade rich rows or erase existing rich lines. Single and bulk writers serialize depth comparisons and writes per position with PostgreSQL transaction-scoped advisory locks.
- Rich writes can upgrade compact rows and can replace older rich rows when the incoming analysis is at least as deep. An internal opening-quality write can replace incomplete rich analysis with complete depth-20+ evidence, including when its best-line depth is lower. The same lock preserves already-complete depth-20+ evidence when a cloud lookup is concurrently finishing.
- Depth 12 rich rows do not satisfy depth 18 interactive requests; the browser reruns Stockfish and rich-saves upgraded depth 18 lines. Rich rows whose best line is depth 17 or depth 18 and whose required legal PV lines are present are reused.
- `bestMoveUci` is always one legal UCI move such as `e2e4` or `e7e8q`.
- Empty/null persisted lines must not break imported-game analysis; compact rows expose `lines: []`.
- Engine output can be used for classification before persistence finishes.
- Bulk persistence must not change classification behavior; it only reduces HTTP and database round trips.
