import json, pandas as pd
F = json.load(open("data/results_final.json"))
df = pd.DataFrame([{k: v for k, v in r.items() if k != "monthly"} for r in F])
base = df[df.scan_drop == 0]
g = base.groupby(["policy", "K"]).agg(m=("m_per_order", "mean"), sd=("m_per_order", "std"), km=("km", "mean"), moves=("moves", "mean")).reset_index()
print(g.to_string())
st = g[g.policy == "static"].iloc[0]
SPEED = 1.0
for _, r in g.iterrows():
    h = (st.km - r.km) * 1000 / SPEED / 3600
    for mpm in (2, 5, 10):
        mh = r.moves * mpm / 60
        print(f"{r.policy:13s} K={r.K:3d} reduction={100*(1-r.m/st.m):5.1f}% walking_saved_h={h:6.0f} moves={r.moves:7.0f} move_h@{mpm}min={mh:6.0f} net_h={h-mh:7.0f}")
print(df[df.scan_drop > 0][["scan_drop", "m_per_order", "moves"]])
mon = {r["policy"] + ("_K%d" % r["K"] if r["policy"] == "scentra" else ""): r["monthly"] for r in F if r["seed"] == 1 and r["scan_drop"] == 0}
pd.DataFrame(mon).to_csv("data/monthly.csv")
