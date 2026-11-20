import json, numpy as np, pandas as pd, sys
sys.path.insert(0, "/home/claude/scripts")
import sim as S

TARGET = pd.Timestamp("2011-11-15")
df = pd.read_pickle("/home/claude/data/clean.pkl")
names = df.drop_duplicates("StockCode").set_index("StockCode").Description.to_dict()
df = df[["Invoice", "StockCode", "day"]]
Y1 = pd.Timestamp("2010-12-01")

class Rec(S.Sim):
    def heal(self):
        before = self.slot_of.copy()
        m = super().heal()
        changed = np.nonzero(before != self.slot_of)[0]
        self.last_moves = [(int(i), int(before[i]), int(self.slot_of[i])) for i in changed]
        return m

def run_to(policy, **kw):
    s = Rec(df, Y1, policy, seed=1, **kw)
    days = np.sort(s.y2.day.unique())
    by_day = {d: g for d, g in s.y2.groupby("day")}
    total, n, mtd, mtdn, moves_cum = 0.0, 0, 0.0, 0, 0
    s.last_moves = []
    for d in days:
        ts = pd.Timestamp(d)
        if ts > TARGET: break
        g = by_day[d]
        for si in np.unique(g.si.values):
            if s.slot_of[si] < 0: s.place_new(si)
        dd = sum(S.route_distance(s.slot_of[x.values]) for _, x in g.groupby("Invoice").si)
        total += dd; n += g.Invoice.nunique()
        if ts.month == TARGET.month and ts.year == TARGET.year:
            mtd += dd; mtdn += g.Invoice.nunique()
        s.tau = (1 - 0.02) * s.tau + np.bincount(g.si, minlength=s.n)
        if policy == "scentra":
            s.heal()
    return s, total, n, mtd / mtdn

st, st_tot, st_n, st_mtd = run_to("static")
ts, ts_tot, ts_n, ts_mtd = run_to("scentra", rho=0.02, K=10, theta=0.5)
inv = {v: k for k, v in ts.idx.items()}
def slot_label(s):
    a = s // (S.BAYS * 8); b = (s // 8) % S.BAYS; k = s % 8
    return f"A{a+1:02d}-B{b+1:02d}-L{k%4+1}"
tau = ts.tau
def layout(sim):
    occ = sim.occupant()
    return [round(float(tau[o]), 2) if o >= 0 else -1 for o in occ]
moves = []
seen = set()
for i, frm, to in sorted(ts.last_moves, key=lambda m: -tau[m[0]]):
    if i in seen: continue
    seen.add(i)
    moves.append(dict(sku=inv[i], name=str(names.get(inv[i], "")).strip().title(), frm=slot_label(frm), to=slot_label(to), trail=round(float(tau[i]), 1)))
saved_h = (st_tot - ts_tot) / 3600
out = dict(date=str(TARGET.date()), aisles=S.AISLES, bays=S.BAYS, per_bay=8,
           static=layout(st), trailslot=layout(ts),
           kpi=dict(static_mtd=round(st_mtd), trail_mtd=round(ts_mtd), moves_ytd=int(ts.moves),
                    moves_tonight=len(ts.last_moves), saved_h_ytd=round(saved_h),
                    net_h_ytd_5min=round(saved_h - ts.moves * 5 / 60), orders_ytd=ts_n),
           moves=moves)
json.dump(out, open("/home/claude/viewer/snapshot.json", "w"))
print(json.dumps(out["kpi"]), len(out["moves"]))
for m in moves[:8]: print(m)
q = np.quantile([t for t in tau if t > 0], [0.5, 0.8, 0.95, 0.99]); print("tau quantiles", q)
