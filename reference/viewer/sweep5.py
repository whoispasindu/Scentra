import json, numpy as np, pandas as pd, sim as S
df = pd.read_pickle("/home/claude/data/clean.pkl")[["Invoice", "StockCode", "day"]]
Y1 = pd.Timestamp("2010-12-01")
rows = []
for sd in range(1, 6):
    r = S.Sim(df, Y1, "static", seed=sd).run(); rows.append(dict(policy="static", K=0, seed=sd, km=r["km"], m=r["m_per_order"], moves=0))
    for K in (2, 5, 10, 20, 40, 80):
        r = S.Sim(df, Y1, "scentra", rho=0.02, K=K, theta=0.5, seed=sd).run()
        rows.append(dict(policy="scentra", K=K, seed=sd, km=r["km"], m=r["m_per_order"], moves=r["moves"]))
d = pd.DataFrame(rows)
g = d.groupby(["policy", "K"]).agg(km=("km", "mean"), m=("m", "mean"), moves=("moves", "mean")).reset_index()
st = g[g.policy == "static"].iloc[0]
out = []
for _, r in g[g.policy == "scentra"].iterrows():
    saved = (st.km - r.km) * 1000 / 3600
    out.append(dict(K=int(r.K), m=round(r.m, 1), red=round(100 * (1 - r.m / st.m), 1), moves=round(r.moves), saved_h=round(saved),
                    net={mpm: round(saved - r.moves * mpm / 60) for mpm in (2, 5, 10)}))
print(json.dumps(out, indent=0))
json.dump(dict(static_m=round(st.m, 1), rows=out), open("/home/claude/viewer/tuner.json", "w"))
