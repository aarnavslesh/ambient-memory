# Search and sighting corrections

The Find screen accepts simple English queries without a cloud service or language model.

| Example | Interpretation |
| --- | --- |
| `mobile`, `where is my iphone?` | Object: phone |
| `keys yesterday` | Keys observed during yesterday in the browser's local timezone |
| `what was on my desk?` | All objects recorded in the named zone `my desk` |
| `mobile on my desk today` | Phone, named zone, and date together |
| `keys last week` | Previous Monday through Sunday, local calendar |
| `phone on 2026-10-24` | One local calendar date |

Supported dates: today, yesterday, day before yesterday, this week, last week, and YYYY-MM-DD.
Dates are converted to inclusive UTC start and exclusive UTC end boundaries. DST days can
be 23 or 25 hours. The UI displays the interpreted filters and local observation times.
Unrecognized words remain literal object text. Invalid/conflicting dates and ambiguous zone
names are shown as errors. A bare `desk` searches the object; `on my desk` searches the place.
Place filters use exact names after resolving `my`/`the`; unknown places return no matches.

Aliases are maintained in `frontend/src/lib/search.ts`. They include mobile/cellphone/iphone,
key/keychain, spectacles/eyeglasses, earphones/airpods, remote control, and rucksack.
Object matching allows prefixes at word starts, so `phone` does not match `headphones`.
This is a bounded grammar, not general conversational question answering.

## What search evidence means

`GET /find` accepts `label`, `zone`, `since`, `until`, and `limit` (1–500), and returns
`{sightings, has_more}`. Results combine raw detections and each visit's latest measured
position, newest first. These are observations rather than unique physical objects; a
detection and a visit can describe the same object. Search does not infer where an object
was between observations or extrapolate a visit's latest position backward across dates.
Filtering happens before the result limit, including place filtering. The UI groups the
latest results by label and provides an expandable list of matching observations.
Existing object-history links retain the movement diary; date/place searches open filtered
observations. Old `/search?label=...` clients keep their original API contract.

## Corrections

Choose **Correct sighting** on a search result or matching observation. Change its object
name or location, or exclude a false detection. **Corrections** lists the latest 500 edits,
including excluded observations, and provides edit/undo controls.

- `PUT /corrections/{kind}/{id}` replaces an override. `kind` is `detection` or `appearance`;
  fields are optional `label`, `zone`, and `dismissed`. Null label/zone retains the original.
- `DELETE /corrections/{kind}/{id}` restores the original observation.
- `GET /corrections` returns the recent edits, including excluded rows.
- The `sighting_corrections` table stores overrides. Raw detections and appearances remain
  intact; detector updates to an existing visit do not erase its correction.
- Effective SQLite views apply overrides/exclusions to catalog, diary, statistics, search,
  and hotzone reads. One correction affects only the selected observation/visit, not all
  observations of that label. A corrected place has no inferred new bounding box.
- This records feedback useful for reviewing/tuning detection. It does **not** retrain the
  model or rewrite labels emitted by future detections.
- Demo mode implements the same search/edit/undo operations in memory; demo edits reset on
  reload and never change the real database.

The schema is initialized automatically when the updated backend accesses the database.
Restart an already-running API/detector after upgrading. The API now starts after its routes
are registered and stays available for history searches when the camera is off.

## Verification

```sh
.venv/bin/python -B -m unittest discover -s tests -v
cd frontend
npm test
npm run typecheck
npm run build
```

Backend tests use temporary databases and exercise the ASGI endpoints without opening a
camera or editing real observations. Frontend tests cover aliases, place parsing, timezone
and DST boundaries, simulator filtering, correction, exclusion, and undo.
