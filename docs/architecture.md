# Architecture

This monorepo contains the Fastify API, Angular web app, React Native / Expo mobile app, and shared packages.

The Angular web application remains the broad product client. `apps/mobile` is a supported but deliberately narrow offline-training client. The implemented mobile rollout currently covers the production Chessground adapter, Clerk authentication, versioned SQLite course downloads, durable single-line training, idempotent attempt synchronization, and durable course/chapter marathons. Selected-line and selected-subline marathons remain follow-up work.

```text
apps/
  api/     Fastify + Prisma API and persistent-job worker runtimes
  web/     Angular
  mobile/  React Native + Expo
packages/
  chess-domain/  pure chess and training logic
  contracts/     active package for verified HTTP wire schemas and DTO types
```

See [Native mobile architecture](mobile/architecture.md) for the mobile boundary and rollout status.

## Current API structure

`apps/api/src/routes/index.ts` is the route composition source of truth. Notable registered feature modules include:

```text
apps/api/src/modules/
  analysis/              engine and imported-game analysis
  courses/               courses, chapters, lines, and move nodes
  imported-games/        game browsing, facets, PGN, opening data, and processing orchestration
  jobs/                  persistent imported-game jobs, executors, and worker runtime
  lab/                   exploratory game reports
  mobile-sync/           offline course bundles and mobile attempt ingestion
  opening-struggles/     recurring opening problems and course coverage
  performance-by-rating/  opponent-rating performance aggregation
  repertoire-coverage/   course review against imported games
  stats/                 summary, line, and course statistics
  training/              line training sessions
  training-marathons/    marathon next-item workflow and selected candidate resolution
```

The complete registered set remains defined by `apps/api/src/routes/index.ts`; this documentation list is intentionally descriptive rather than exhaustive.

These registered routes remain global because they span provider/account integration rather than one product module:

- `routes/externalAccounts.ts` owns current-user accounts and provider sync endpoints.

Several modules also call services under `apps/api/src/services`. This is accepted organizational debt, not the preferred structure for new features. Do not invent `games` or `importers` modules in documentation until those boundaries exist in code.

The imported-games module has a feature-local query service that shares filtering and pagination semantics across backend consumers while keeping REST response mapping in `ImportedGamesService`. Imported-game filtering is SQL-side through the imported-games repository; latest analysis status and accuracy filters use materialized fields on `ImportedGame` that are synchronized from `GameAnalysisRun` writes.

Imported-game reads use consumer-specific projections. List endpoints do not return detail-only fields, response DTOs describe the fields their consumer needs, and Prisma selects mirror those DTOs. Snapshot columns replace relation reads when they already contain the list value. Counts, facets, averages, and rankings use database aggregation or explicitly bounded queries rather than unbounded row loading followed by Node reduction. Browser, detail, opening-analysis, workflow, and MCP models remain separate even when they reuse `buildImportedGameWhere`.

Position persistence resolves normalized FEN inputs through the reversible compact codec and the `positionDataCompact` unique index. Repositories hydrate FEN strings from compact data; compact bytes and the integer ID are the only persisted Position fields. The compact identity is required, and all existing Position foreign keys remain unchanged. See the [final storage cleanup](operations/compact-position-storage-cleanup.md) for rollout status, validation and rollback limitations.

Imported-game analysis keeps reusable engine output and per-game classification separate. Reusable position analysis is stored in the analysis module's position-analysis cache with compact or rich persistence: imported-game flows write scalar-only compact rows, while free/interactive analysis can write rich rows with PV lines. Per-game ply score loss and classification fields are stored on `ImportedGamePly` in batches. `ImportedGameAnalysisService` is the direct, awaitable single-game execution boundary used by the persistent worker. See [Position Analysis Cache](position-analysis-cache.md) for browser interactive analysis and backend whole-game analysis flows.

Imported-game ply moves use the stateless `chess-domain` UCI codec for `SMALLINT` storage. Persistence stores required `moveCode` values; readers and aggregations use codes internally and return UCI strings at repository boundaries. The [rollout and restoration procedure](operations/imported-ply-move-codes.md) describes the verified backfill, removal of the legacy column/index, and optional recovery of exact UCI strings through the same domain codec. Course move nodes and tactical detection records retain their UCI storage.

The imported-games module owns domain orchestration through `ImportedGameProcessingService`: indexing includes missing-opening assignment, analysis includes tag refresh after successful completion, and complete processing composes both. Explicit tag refresh remains available without rerunning Stockfish.

The jobs module owns `JobRun`/`JobTask` persistence, current-user job creation/read/cancel/retry models, lifecycle integrity, terminal-history retention, the separate persistent-job worker runtime, and the four imported-game executor adapters. Worker claims use short PostgreSQL transactions with `FOR UPDATE SKIP LOCKED`, job-level priority, stable task ordinals, 25-task fairness slices, one active task per imported game, opaque claim fencing, heartbeat, stale recovery, orphan reconciliation, and graceful shutdown. Analysis-backed tasks own an isolated Stockfish engine and propagate the worker `AbortSignal`; indexing and tag-only tasks remain engine-free. Cancellation invalidates active claim keys and retry creates a new job for failed or cancelled games rather than mutating the original run. See [Persistent imported-game job processing](imported-game-job-processing.md).

A PostgreSQL freshness guard prevents an older `GameAnalysisRun` from replacing a newer denormalized latest-analysis snapshot on `ImportedGame`, including when a client-computed analysis write and worker execution overlap.

Opening struggles is a standalone Openings feature. It counts candidate games before loading early plies, rejects scopes above its documented safety limit, builds prefix aggregates in memory, and annotates returned prefixes with side-specific course coverage. It reuses the repertoire sequence matcher shared with course review and exposes a verified contract from `packages/contracts`. See [Opening struggles](opening-struggles.md).

Performance by rating is a standalone Progress report backed canonically by `/api/performance-by-rating`. Its API module performs bounded SQL aggregation over imported games by provider, speed, and 100-point opponent-rating bands and exposes its wire contract from `@chess-trainer/contracts/performance-by-rating`. The former `/api/lab/performance-by-rating` URL remains a deprecated compatibility alias in the same module.

Lab also exposes an authenticated, read-only [Lichess cloud evaluation lookup](lichess-cloud-evaluation-lab.md). The upstream client belongs to the analysis module and serializes requests and validates principal variations. The Lab returns cache-compatible wire fields without invoking an engine or persisting analysis. All interactive rich analysis workflows opt into cloud enrichment through the shared [position-analysis lookup](position-analysis-cache.md#opt-in-lichess-cloud-evaluation).

Lab tactical detections are persisted reports over analysed imported games. They reuse cached position evals to identify missed shots, punished opponent blunders, and user blunders without running an engine. See [Tactical Detections](tactical-detections.md) for detection semantics, persistence, and Lab UI behavior.

MCP is a backend transport under `apps/api`; its read-only tools call feature/application services directly rather than calling REST endpoints.

`apps/api/src/app.ts` owns reusable Fastify construction, compiler/plugin registration, centralized request-validation errors, generated OpenAPI and official Swagger UI, auth/CORS, route composition, and Prisma disconnection through Fastify `onClose`. Tests construct independent app instances through `buildApp`, inject deterministic auth and lifecycle collaborators, and close each instance. Production omits injected auth so `loadAuthConfig()` still reads the environment. `apps/api/src/main.ts` loads environment configuration, listens, guards duplicate shutdown signals, closes Fastify, and uses `process.exitCode` instead of forcing an immediate successful exit.

`apps/api/src/worker.ts` is a separate process entry point. It loads worker timing and retention configuration, removes expired terminal job history, creates the imported-game executor registry, starts the jobs-module scheduling loop, handles `SIGINT`/`SIGTERM`, aborts the active executor through an `AbortSignal`, waits for bounded graceful shutdown, and disconnects its own Prisma client. The API process does not start or own this loop.

For new backend work, extend the owning directory under `apps/api/src/modules` when one exists. Keep routes thin and place feature orchestration and Prisma access next to the owning module where practical. Make narrow changes to legacy global code when that is safer than an unrelated migration; do not copy the global layout into new features.

## Boundaries

- `apps/web` owns Angular UI, feature state, frontend data access, and the root imported-game job store/panel. It submits durable whole-game work but does not execute imported-game indexing, classification, or whole-game Stockfish loops.
- Browser-side chess engines remain appropriate for interactive analysis of the currently selected position; they do not own persisted whole-game workflows.
- `apps/mobile` owns Expo routes, native lifecycle, Chessground DOM hosting, authentication orchestration, user-scoped SQLite content/training repositories, offline marathon runs, and attempt synchronization.
- `apps/web` and `apps/mobile` never import from one another.
- `apps/api` owns HTTP routes, application workflows, provider integration, persistent-job scheduling/execution infrastructure, and Prisma access.
- `packages/chess-domain` stays framework- and infrastructure-free.
- Mobile-safe domain imports use explicit subpaths such as `chess-domain/training`, `chess-domain/sublines`, and `chess-domain/position`.
- The versioned serializable training reducer lives under `packages/chess-domain/src/training`. It records immutable attempt events, auto-plays fixed-path opponent moves, supports deterministic JSON replay, derives counters/review, and preserves existing server move-attempt and early-finish semantics.
- `@chess-trainer/contracts/training` and `@chess-trainer/contracts/mobile-sync` own the versioned wire schemas for downloaded content and attempt synchronization. The API exposes an owned-course manifest, complete course bundles, and idempotent offline-attempt batch ingestion under `/api/mobile-sync`.
- Course content carries a monotonic revision and content-change timestamp. Each logical bundle mutation increments the affected course once; moving content between courses increments both. Training and statistics writes do not change content revisions. Course identity also persists one primary training side and an optional curated cover key; changing either is a content revision, while the underlying lines keep their own authoritative `sideToTrain` values.
- Offline attempts are replayed with the serializable training domain, validated against their submitted immutable subline snapshot, and persisted into the existing training session, subline-attempt, and move-attempt models. Client start/completion timestamps remain the training chronology; `receivedAt` records deterministic server receipt time.
- Reusable repertoire graph, normalized-FEN matching, conflict detection, and reintegration planning live in `packages/chess-domain`; API modules own persistence and transactions.
- Available subline extraction lives in `packages/chess-domain/src/sublines.ts`. It is the source for the course sublines widget, line-training candidate selection, marathon candidate selection, weak-subline candidate selection, and active line/chapter/course stats scopes.
- `packages/chess-domain` owns extraction and canonical subline key generation. The canonical key is semantic and includes version, line id, starting FEN, side to train, and ordered UCI moves; it does not depend on node ids or SAN.
- The API owns SHA-256 hashing, active subline DTOs, and persistence. Sublines are not persisted as source-of-truth rows.
- Training first selects one active terminal subline, then the training engine follows exactly that path. Opponent moves are auto-played only when they are the next node in the selected subline.
- Marathon candidate selection supports a course/chapter scope, selected line ids, selected active subline hashes, and recent subline hashes. Scope-only requests preserve whole-course/chapter marathon behavior. Selected lines are ownership checked and, when a scope is also provided, must belong to that scope. Selected subline hashes are filtered against active owned sublines, so inactive hashes remain historical and are not trained.
- Marathon modes are `ALL`, `WEAK_SUBLINES`, `UNTRAINED_SUBLINES`, `MIXED_WEAK_UNTRAINED`, and web/API-only `DAILY_REVIEW`. Weak and untrained filtering uses the same active subline extraction and last-5 scored-attempt window as stats.
- Daily Review selects only active canonical sublines with an owned `RepertoireSublineReviewState` due at or before the run's start. Focused line training and the ordinary marathon modes seed a stage-0 review without overwriting an existing schedule: passed material is due the following day, while newly failed material is due immediately. Clean scheduled attempts advance through the fixed 1/3/7/14/30/60-day ladder, failed scheduled attempts reset to stage 0 and remain due tomorrow, and one short-lived reinforcement retry is queued behind untouched due work without changing the persistent date.
- The web marathon flow creates a bounded, short-lived in-memory run and requests subsequent candidates by run id. Prepared candidate trees, recent hashes, and Daily Review retry state live for 30 minutes of inactivity, are ownership checked, and do not survive API restarts, matching active training-session lifetime. Daily Review returns an explicit completed response after due items and retries are exhausted; the legacy stateless `/api/training-marathons/next` route remains compatible with the four random modes.
- The mobile course/chapter marathon flow persists its run, current session, recent candidates, served-untrained identities, and completion count in SQLite. It survives app restarts and selects the next candidate without an API request.
- Persisted training stats live in `TrainingSublineAttempt`, keyed by user, line, and subline hash. Line, chapter, and course stats count only active hashes and the last 5 scored attempts per active subline; old hashes remain historical but inactive after move-tree edits.
- Course read models are assembled by `course-derived-data.service.ts` from lean hierarchy/move selections. `/api/library/catalog` derives all owned lines once and uses one bounded attempt read for course and line summaries; `/api/courses/:courseId/overview` serves course identity, chapter line counts and statistics, course statistics, and active sublines from one course derivation.
- `packages/contracts` is an active workspace. Endpoint schemas are added only after their actual API output and consumers have been verified.

Frontend conventions and accepted debt are documented under `docs/frontend`.

## Frontend product ownership

- `/library` is the Study planner. Its primary hierarchy and summaries come from one `/api/library/catalog` request. It owns repertoire/section browsing, line checkbox selection, marathon mode selection, and selected-line basket navigation to `/library/marathon`.
- App navigation lives in `apps/web/src/app/core/layout/main-navigation`. It owns the hierarchical desktop/mobile nav model described in [Frontend Navigation](frontend/navigation.md). Keep desktop and responsive-mobile navigation driven by the same route/group data.
- Study is the primary entry point for repertoire study and tactical missed-shot training. The main menu nests Missed shots under Study rather than exposing it as a separate top-level item.
- Openings groups Opening analysis (`/opening-analysis`) and the standalone Opening struggles feature (`/opening-struggles`), backed by `/api/opening-struggles`.
- Tools groups Analysis (`/analysis`) and Lab (`/lab`). These routes are not Settings.
- Settings groups import accounts (`/settings/accounts`), Lichess OAuth integration (`/settings/lichess`), and Appearance (`/settings/appearance`). Legacy `/accounts` URLs redirect into Settings or Progress routes.
- Progress uses `/progress` as the entry point, `/progress/accounts/:accountId` for account dashboards, `/progress/profile` for the Player Chess Profile, and `/progress/performance-by-rating` for the cross-provider opponent-rating report. The entry route opens the default progress account first, then an active account, then the first available account.
- Games Explorer and single-game review submit persisted imported-game jobs through the root job store. The global panel supports cancellation and retry-by-new-job. Single-game review keeps interactive selected-position analysis local to the browser.
- `/chapters/:chapterId/lines` is the line/subline training-health diagnosis page. It owns line selection, expandable per-line subline status, and selected-subline drill launch.
- `/courses/:courseId` is the course workspace: it owns course identity, chapter organization, course-level training summary, and launches into marathon or imported-game review. Detailed line/subline diagnosis remains under `/chapters/:chapterId/lines`; the course page's available-sublines disclosure stays a structural repertoire dump.
- `/library/marathon`, `/courses/:courseId/marathon`, and `/chapters/:chapterId/marathon` share the line marathon page. Query parameters can provide `lineIds`, `sublineHashes`, and `mode`; route params provide optional course/chapter scope. Daily Review completion offers an in-place transition to the ordinary `ALL` mode with the same scope.
