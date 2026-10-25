# Verification — 2026-10-25

Completed the search/correction regression checks and a wider feature review.

## Results

- **22 Python tests passed:** every read endpoint on an empty database, aliases' canonical label matching, UTC date bounds, place filtering before limits, correction persistence/exclusion/undo, original evidence preservation, zone validation/create/update/delete, active visits, visit merging, complete-history hotzone ranking, decay and heartbeat expiry.
- **11 frontend tests passed:** alias/question parsing, combined place/date constraints, local calendar dates including DST, invalid queries, simulator correction lifecycle, predictions, geometry, zone boundaries, API normalization and voice-start failure/unmount cleanup.
- TypeScript typecheck, production build and `git diff --check` passed.
- YOLO-World loaded all 120 classes and completed a scan of a synthetic frame. CLIP loaded and classified a synthetic crop. This validates execution, not real-world detection accuracy.
- Camera opened and returned a 1920×1080 frame; it was released immediately, and no frames were saved. Detector heartbeat and failure cleanup also passed targeted checks.
- Browser checks used a temporary SQLite database on port 8001 and an isolated frontend on 5176. Verified mobile → phone, keys yesterday, desk-only search, corrected label/location after reload, corrections review and undo, visit history, object cards, dashboard totals, catalog/diary filters, active-only empty state, zone drawing/save/delete and hotzone room selection/refresh. Stopping the temporary API triggered the expected switch to clearly labeled demo data.
- Downloaded the source ZIP from a nested page. ZIP CRC/integrity and full source coverage passed (83 files at download time). The final production manifest includes the new Vite type declaration as well (84 files).

## Fixes from this review

- Detector status now expires, reports real scan results and becomes inactive on shutdown/failure. CLIP text embeddings are normalized.
- Detection filters apply before limits. Stale visits stop appearing active without mutating stored evidence. Merging handles interleaved labels and keeps simultaneous objects and differently corrected places separate.
- Hotzones rank all visit history, decay against the current UTC clock, render simulator geometry, refresh reliably and display local timestamps.
- Zone saves require a name and a drawn rectangle, validate bounds, refresh immediately and show errors. Zone changes invalidate cached mappings.
- Source export packages all frontend source/config/test files in development and production.
- Backend reconnects automatically, remounts pages on source changes, reports start failures and shares in-flight starts. The local launch script binds to loopback.
- Voice search can retry after a start failure and detaches callbacks on unmount. Diary filter changes fetch immediately. Simulator visit filtering matches the live API exactly, so phone history excludes headphones.
- Restarted the old Ambient Memory API process on port 8000, which was serving outdated routes.

## Remaining limits

- Actual spoken voice recognition and microphone permission were not exercised. The lifecycle was tested with a stub recognizer; recognition support and processing depend on the browser.
- Camera capture and synthetic model inference passed separately. Extended real-camera tracking, GUI controls and detection accuracy were not exhaustively tested.
- Corrections affect remembered search/history/predictions; they do not retrain the detector. Demo corrections remain session-only.

## Repeatable checks

```sh
.venv/bin/python -B -m unittest discover -s tests -v
cd frontend
npm test
npm run typecheck
npm run build
```

For isolated runs, set `AMBIENT_DB_PATH` before starting Python and `VITE_API_BASE` before starting Vite. The normal API remains `http://127.0.0.1:8000`.
