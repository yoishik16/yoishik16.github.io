"""Turn the OptiCam grid into the small data file the home page map reads.

Usage: python tools/map_data.py <path to OptiCam>/models/optimization/final_optimization
Needs: pandas, numpy, pyproj, pulp
"""
import json, pathlib, sys
import numpy as np, pandas as pd, pulp as pl
from pyproj import Transformer

src = pathlib.Path(sys.argv[1])
g = pd.read_csv(src / "grid_for_optimization.csv")
sites = pd.read_csv(src / "optimal_camera_sites_K150.csv")
cams = pd.read_csv(src / "speed_cameras_clean.csv")

# Same risk weight as the notebook: collisions, bumped for weather, modelled risk and downtown.
norm = lambda s: (s - s.min()) / (s.max() - s.min())
g["w"] = (g.collision_count
          * (1 + 0.5 * (norm(g.mean_precip) + norm(g.mean_snow)) + 0.5 * norm(g["lambda"]))
          * (1 + 0.2 * g.downtown))

to_utm = Transformer.from_crs(4326, 32617, always_xy=True)
cams["x"], cams["y"] = to_utm.transform(cams.lon, cams.lat)
x0, y1 = g.x_coord.min(), g.y_coord.max()

def covered(x, y):
    dx = g.x_coord.values[:, None] - np.asarray(x)[None]
    dy = g.y_coord.values[:, None] - np.asarray(y)[None]
    return ((dx**2 + dy**2) <= 500.01**2).any(axis=1)

g["city"] = covered(cams.x, cams.y)
g["model"] = covered(sites.x_coord, sites.y_coord)
share = lambda mask: round(100 * g.w[mask].sum() / g.w.sum(), 2)

def best(k):
    """Exact maximum coverage for k cameras over the notebook's 1,500 candidate cells."""
    cand = g.sort_values("w", ascending=False).head(1500)
    at = {(a, b): i for i, a, b in zip(cand.cell_id, cand.x_coord, cand.y_coord)}
    m = pl.LpProblem("cover", pl.LpMaximize)
    x = pl.LpVariable.dicts("x", cand.cell_id, cat="Binary")
    d = g[g.w > 0]
    y = pl.LpVariable.dicts("y", d.cell_id, cat="Binary")
    m += pl.lpSum(w * y[i] for i, w in zip(d.cell_id, d.w))
    for i, a, b in zip(d.cell_id, d.x_coord, d.y_coord):
        near = [at[p] for p in [(a, b), (a+500, b), (a-500, b), (a, b+500), (a, b-500)] if p in at]
        m += pl.lpSum(x[j] for j in near) >= y[i]
    m += pl.lpSum(x.values()) <= k
    m.solve(pl.PULP_CBC_CMD(msg=False))
    assert pl.LpStatus[m.status] == "Optimal"
    return round(100 * pl.value(m.objective) / g.w.sum(), 2)

col = lambda x: round((x - x0) / 500, 2)
row = lambda y: round((y1 - y) / 500, 2)
used = g[(g.w > 0) | g.model]
places = {"North York": (-79.411, 43.768), "Scarborough": (-79.258, 43.773),
          "Etobicoke": (-79.565, 43.645), "Downtown": (-79.381, 43.648)}
out = {
    "cols": int(col(g.x_coord.max())) + 1, "rows": int(row(g.y_coord.min())) + 1,
    "cells": [[int(col(a)), int(row(b)), round(w), int(c)] for a, b, w, c in zip(used.x_coord, used.y_coord, used.w, used.city)],
    "city": [[col(a), row(b)] for a, b in zip(cams.x, cams.y)],
    "model": [[int(col(a)), int(row(b))] for a, b in zip(sites.x_coord, sites.y_coord)],
    "places": {n: [col(p[0]), row(p[1])] for n, q in places.items() for p in [to_utm.transform(*q)]},
    "share": {"city": share(g.city), "model": share(g.model), "best10": best(10)},
}
dst = pathlib.Path(__file__).parent.parent / "map-data.js"
dst.write_text("const MAP=" + json.dumps(out, separators=(",", ":")) + ";\n")
print(out["share"], len(out["cells"]), dst.stat().st_size, out["cols"], out["rows"], out["places"])
