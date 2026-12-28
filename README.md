# yoishik16.github.io

Portfolio site. Plain HTML, CSS and JavaScript with no dependencies.

- `projects/*.json`: one file per project. Set `featured` to `true` for a full write-up with a chart; `order` sorts highest first.
- `line.js`: the parcel line at the top of the page. `parts-map.html` and `map.js`: the OptiCam map.
- `experience.json`: work history.
- `node build.mjs`: rebuilds `index.html` after a change.
- `tools/map_data.py`: regenerates `map-data.js` from the [OptiCam](https://github.com/AnitraRoy/OptiCam) results.
- `logistics-copilot/`: static demo of the logistics operations copilot, on synthetic data.
- `integration-rescue-kit/`: static demo of the integration rescue kit, replaying recorded runs on invented data.
- `setback/`: the Toronto zoning checker, a copy of the app without its tests.
- `storm-pricing/`: the Florida flood pricing model, a copy of the page in that project's repository.
- `dropoff-lab/`: the funnel and A/B test tool, a copy of the app without its tests. Its example totals have their own terms in `dropoff-lab/data/README.md`.
