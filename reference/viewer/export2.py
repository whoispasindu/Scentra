import json, numpy as np, pandas as pd, sim as S
TARGET = pd.Timestamp("2011-11-15")
raw = pd.read_pickle("/home/claude/data/clean.pkl")
names = raw.drop_duplicates("StockCode").set_index("StockCode").Description.to_dict()
df = raw[["Invoice", "StockCode", "day"]]
Y1 = pd.Timestamp("2010-12-01")

class Rec(S.Sim):
    def heal(self):
        before = self.slot_of.copy()
        m = super().heal()
        ch = np.nonzero(before != self.slot_of)[0]
        self.last_moves = [(int(i), int(before[i]), int(self.slot_of[i])) for i in ch]
        return m

def run_to(policy, **kw):
    s = Rec(df, Y1, policy, seed=1, **kw)
    days = np.sort(s.y2.day.unique())
    by_day = {d: g for d, g in s.y2.groupby("day")}
    for d in days:
        if pd.Timestamp(d) > TARGET: break
        g = by_day[d]
        for si in np.unique(g.si.values):
            if s.slot_of[si] < 0: s.place_new(si)
        s.tau = (1 - 0.02) * s.tau + np.bincount(g.si, minlength=s.n)
        if policy == "scentra": s.heal()
    return s

st = run_to("static"); ts = run_to("scentra", rho=0.02, K=10, theta=0.5)
inv = {v: k for k, v in ts.idx.items()}

def path(slots):
    a = S.SLOT_AISLE[slots]; ua = np.unique(a); n = len(ua)
    pts = [(S.X_DEPOT, -S.DEPOT_OFFSET), (S.X_DEPOT, 0.0)]
    yb = S.L_AISLE + S.CROSS / 2
    for j, ai in enumerate(ua):
        x = ai * S.AISLE_PITCH
        last = j == n - 1
        if last and n % 2 == 1:
            yfar = S.SLOT_Y[slots[a == ai]].max() + S.CROSS / 2
            pts += [(x, 0.0), (x, yfar), (x, 0.0)]
        elif j % 2 == 0:
            pts += [(x, 0.0), (x, yb)]
        else:
            pts += [(x, yb), (x, 0.0)]
    pts += [(S.X_DEPOT, 0.0), (S.X_DEPOT, -S.DEPOT_OFFSET)]
    return pts, n

nextday = sorted(d for d in ts.y2.day.unique() if pd.Timestamp(d) > TARGET)[0]
g = ts.y2[ts.y2.day == nextday]
cands = []
for inv_id, sis in g.groupby("Invoice").si:
    sis = sis.values
    for si in sis:
        for sim_ in (st, ts):
            if sim_.slot_of[si] < 0: sim_.place_new(si)
    d0 = S.route_distance(st.slot_of[sis]); d1 = S.route_distance(ts.slot_of[sis])
    cands.append((inv_id, len(sis), d0, d1))
c = pd.DataFrame(cands, columns=["inv", "lines", "d0", "d1"])
avg = 1 - c.d1.sum() / c.d0.sum()
c["red"] = 1 - c.d1 / c.d0
pick = c[(c.lines >= 12) & (c.lines <= 20)].assign(gap=lambda x: (x.red - avg).abs()).sort_values("gap").iloc[0]
sis = g[g.Invoice == pick.inv].si.values
p0, n0 = path(st.slot_of[sis]); p1, n1 = path(ts.slot_of[sis])
print("day", pd.Timestamp(nextday).date(), "orders", len(c), "day avg reduction %.1f%%" % (100 * avg), "pick", dict(pick), n0, n1)

def cells(sim_):
    occ = sim_.occupant()
    return [round(float(ts.tau[o]), 1) if o >= 0 else -1 for o in occ]
def picks(sim_):
    return [dict(x=float(S.SLOT_AISLE[s] * S.AISLE_PITCH + (0.62 if (s % 8) // 4 else -0.62)), y=float(S.SLOT_Y[s])) for s in sim_.slot_of[sis]]

lab = lambda s: f"A{s // (S.BAYS*8) + 1:02d}-B{(s // 8) % S.BAYS + 1:02d}-L{s % 4 + 1}"
mv = {i: (f, t) for i, f, t in ts.last_moves}
used, swaps = set(), []
for i, (f, t) in sorted(mv.items(), key=lambda kv: -ts.tau[kv[0]]):
    if i in used: continue
    partner = next((j for j, (f2, t2) in mv.items() if j != i and f2 == t and t2 == f), None)
    hot, cold = (i, partner) if partner is None or ts.tau[i] >= ts.tau[partner] else (partner, i)
    used.update([x for x in (i, partner) if x is not None])
    hf, ht = mv[hot]
    swaps.append(dict(hot=str(names.get(inv[hot], "")).strip().title(), hot_sku=inv[hot], hot_tau=round(float(ts.tau[hot]), 1),
                      cold=(str(names.get(inv[cold], "")).strip().title() if cold is not None else "(empty slot)"),
                      cold_tau=(round(float(ts.tau[cold]), 1) if cold is not None else 0.0),
                      frm=lab(hf), to=lab(ht),
                      fx=float(S.SLOT_AISLE[hf] * 4), fy=float(S.SLOT_Y[hf]), tx=float(S.SLOT_AISLE[ht] * 4), ty=float(S.SLOT_Y[ht]),
                      moves=2 if cold is not None else 1))
out = dict(date=str(pd.Timestamp(nextday).date()), plan_date=str(TARGET.date()), aisles=S.AISLES, bays=S.BAYS,
           pitch=S.AISLE_PITCH, bay_w=S.BAY_W, L=S.L_AISLE, xd=S.X_DEPOT,
           order=dict(id=str(pick.inv), lines=int(pick.lines), d_static=round(float(pick.d0)), d_trail=round(float(pick.d1)),
                      aisles_static=int(n0), aisles_trail=int(n1), day_avg=round(100 * avg, 1), day_orders=len(c)),
           static=dict(cells=cells(st), path=p0, picks=picks(st)), trail=dict(cells=cells(ts), path=p1, picks=picks(ts)),
           swaps=swaps)
json.dump(out, open("/home/claude/viewer/screens.json", "w"))
for s in swaps: print(s["hot"], s["hot_tau"], "<->", s["cold"], s["cold_tau"], s["frm"], "->", s["to"], s["moves"])
