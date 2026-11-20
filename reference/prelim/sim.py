import numpy as np, pandas as pd, sys, json, time

AISLES, BAYS, SLOTS_PER_BAY = 20, 30, 8
AISLE_PITCH, BAY_W, CROSS = 4.0, 1.2, 2.0
L_AISLE = BAYS * BAY_W
L_TRAV = L_AISLE + 2 * CROSS / 2
X_DEPOT = (AISLES - 1) / 2 * AISLE_PITCH
DEPOT_OFFSET = 3.0

def build_slots():
    a = np.repeat(np.arange(AISLES), BAYS * SLOTS_PER_BAY)
    b = np.tile(np.repeat(np.arange(BAYS), SLOTS_PER_BAY), AISLES)
    x = a * AISLE_PITCH
    y = (b + 0.5) * BAY_W
    cost = 2 * np.abs(x - X_DEPOT) + y / 10.0
    return a, x, y, cost

SLOT_AISLE, SLOT_X, SLOT_Y, SLOT_COST = build_slots()
NSLOT = len(SLOT_COST)
SLOT_ORDER = np.argsort(SLOT_COST, kind="stable")

def route_distance(slots):
    aisles = SLOT_AISLE[slots]
    ua = np.unique(aisles)
    xs = ua * AISLE_PITCH
    xmin, xmax = xs.min(), xs.max()
    horiz = abs(X_DEPOT - xmin) + (xmax - xmin) + abs(xmax - X_DEPOT) + 2 * DEPOT_OFFSET
    n = len(ua)
    if n % 2 == 0:
        vert = n * L_TRAV
    else:
        last = ua.max()
        yfar = SLOT_Y[slots[aisles == last]].max() + CROSS / 2
        vert = (n - 1) * L_TRAV + 2 * yfar
    return horiz + vert

def full_assign(ranked_skus, n_sku, reserve_frac):
    slot_of = np.full(n_sku, -1)
    n_res = int(round(NSLOT * reserve_frac))
    usable_mask = np.ones(NSLOT, bool)
    if n_res > 0:
        res_pos = np.linspace(0, NSLOT - 1, n_res).round().astype(int)
        usable_mask[res_pos] = False
    usable = SLOT_ORDER[usable_mask]
    k = min(len(ranked_skus), len(usable))
    slot_of[ranked_skus[:k]] = usable[:k]
    return slot_of

class Sim:
    def __init__(self, df, y1_end, policy, rho=0.05, K=40, theta=0.5, seed=7, reserve_frac=None, scan_drop=0.0):
        self.policy, self.rho, self.K, self.theta, self.scan_drop = policy, rho, K, theta, scan_drop
        self.rng = np.random.default_rng(seed)
        skus = np.sort(df.StockCode.unique())
        self.idx = {s: i for i, s in enumerate(skus)}
        self.n = len(skus)
        df = df.assign(si=df.StockCode.map(self.idx).values)
        self.y1 = df[df.day < y1_end]
        self.y2 = df[df.day >= y1_end]
        y1_skus = self.y1.si.unique()
        if reserve_frac is None:
            reserve_frac = 1 - len(y1_skus) / NSLOT
        self.reserve_frac = reserve_frac
        counts = np.bincount(self.y1.si, minlength=self.n).astype(float)
        if policy == "random":
            perm = self.rng.permutation(NSLOT)
            self.slot_of = np.full(self.n, -1)
            self.slot_of[y1_skus] = perm[:len(y1_skus)]
        else:
            ranked = y1_skus[np.argsort(-counts[y1_skus], kind="stable")]
            self.slot_of = full_assign(ranked, self.n, reserve_frac)
        self.tau = np.zeros(self.n)
        for d, g in self.y1.groupby("day"):
            self.tau = (1 - rho) * self.tau + np.bincount(g.si, minlength=self.n)
        self.moves = 0
        self.history = []

    def occupant(self):
        occ = np.full(NSLOT, -1)
        has = self.slot_of >= 0
        occ[self.slot_of[has]] = np.nonzero(has)[0]
        return occ

    def place_new(self, si):
        occ = self.occupant()
        free = np.nonzero(occ < 0)[0]
        self.slot_of[si] = self.rng.choice(free)

    def heal(self):
        occ = self.occupant()
        v = np.where(occ >= 0, self.tau[np.maximum(occ, 0)], 0.0)
        v_sorted = v[SLOT_ORDER]
        cummin = np.minimum.accumulate(v_sorted)
        cand = np.nonzero((self.slot_of >= 0) & (self.tau > 0.5))[0]
        thresh = self.tau[cand] / (1 + self.theta)
        pos = np.searchsorted(-cummin, -thresh, side="right")
        ok = pos < NSLOT
        cand, pos = cand[ok], pos[ok]
        target = SLOT_ORDER[pos]
        cur = self.slot_of[cand]
        gain_dist = SLOT_COST[cur] - SLOT_COST[target]
        good = gain_dist > 1.0
        cand, target, gain_dist = cand[good], target[good], gain_dist[good]
        benefit = (self.tau[cand] - v[target]) * gain_dist
        order = np.argsort(-benefit)
        used_slots, used_skus, moves = set(), set(), 0
        for j in order:
            if moves >= self.K:
                break
            i, s = cand[j], target[j]
            si_cur = self.slot_of[i]
            if s in used_slots or si_cur in used_slots or i in used_skus:
                continue
            o = occ[s]
            if o >= 0 and o in used_skus:
                continue
            if o >= 0 and self.tau[i] <= (1 + self.theta) * self.tau[o]:
                continue
            cost = 1 if o < 0 else 2
            if moves + cost > self.K:
                continue
            self.slot_of[i] = s
            occ[s] = i
            if o >= 0:
                self.slot_of[o] = si_cur
                occ[si_cur] = o
                used_skus.add(o)
            else:
                occ[si_cur] = -1
            used_slots.update([s, si_cur]); used_skus.add(i)
            moves += cost
        self.moves += moves
        return moves

    def full_reslot(self, counts):
        old = self.slot_of.copy()
        have = np.nonzero(self.slot_of >= 0)[0]
        ranked = have[np.argsort(-counts[have], kind="stable")]
        self.slot_of = full_assign(ranked, self.n, self.reserve_frac)
        m = int(((old != self.slot_of) & (old >= 0)).sum())
        self.moves += m
        return m

    def run(self):
        days = np.sort(self.y2.day.unique())
        by_day = {d: g for d, g in self.y2.groupby("day")}
        recent = []
        last_reslot_month = None
        total_dist, n_orders, n_lines = 0.0, 0, 0
        monthly = {}
        for d in days:
            g = by_day[d]
            ts = pd.Timestamp(d)
            if self.policy == "quarterly" and ts.month in (3, 6, 9, 12) and last_reslot_month != (ts.year, ts.month) and ts > pd.Timestamp("2010-12-15"):
                win = pd.concat([x for x in recent[-75:]]) if recent else g.iloc[:0]
                self.full_reslot(np.bincount(win.si, minlength=self.n).astype(float))
                last_reslot_month = (ts.year, ts.month)
            if self.policy == "oracle_month" and last_reslot_month != (ts.year, ts.month):
                mg = self.y2[(self.y2.day.dt.year == ts.year) & (self.y2.day.dt.month == ts.month)]
                self.full_reslot(np.bincount(mg.si, minlength=self.n).astype(float))
                last_reslot_month = (ts.year, ts.month)
            for si in np.unique(g.si.values):
                if self.slot_of[si] < 0:
                    self.place_new(si)
            dd = 0.0
            for inv, sis in g.groupby("Invoice").si:
                dd += route_distance(self.slot_of[sis.values])
                n_orders += 1
            n_lines += len(g)
            total_dist += dd
            mk = str(ts.to_period("M"))
            mm = monthly.setdefault(mk, [0.0, 0])
            mm[0] += dd; mm[1] += g.Invoice.nunique()
            recent.append(g)
            if self.policy == "scentra":
                obs = g.si.values
                if self.scan_drop > 0:
                    obs = obs[self.rng.random(len(obs)) >= self.scan_drop]
                self.tau = (1 - self.rho) * self.tau + np.bincount(obs, minlength=self.n)
                self.heal()
        return dict(policy=self.policy, rho=self.rho, K=self.K, theta=self.theta,
                    km=total_dist / 1000, m_per_order=total_dist / n_orders,
                    m_per_line=total_dist / n_lines, orders=n_orders, lines=n_lines,
                    moves=self.moves, days=len(days),
                    monthly={k: v[0] / v[1] for k, v in monthly.items()})

if __name__ == "__main__":
    df = pd.read_pickle("data/clean.pkl")[["Invoice", "StockCode", "day"]]
    Y1_END = pd.Timestamp("2010-12-01")
    configs = [dict(policy="random"), dict(policy="static"), dict(policy="quarterly"),
               dict(policy="oracle_month"),
               dict(policy="scentra", rho=0.05, K=40, theta=0.5)]
    if len(sys.argv) > 1 and sys.argv[1] == "final":
        configs = []
        for sd in range(1, 6):
            configs += [dict(policy="static", seed=sd), dict(policy="quarterly", seed=sd),
                        dict(policy="scentra", rho=0.02, K=5, theta=0.5, seed=sd),
                        dict(policy="scentra", rho=0.02, K=10, theta=0.5, seed=sd)]
        configs += [dict(policy="scentra", rho=0.02, K=10, theta=0.5, seed=1, scan_drop=x) for x in (0.1, 0.2, 0.3)]
        configs += [dict(policy="oracle_month", seed=1), dict(policy="random", seed=1)]
    if len(sys.argv) > 1 and sys.argv[1] == "sweep":
        configs = [dict(policy="scentra", rho=r, K=k, theta=0.5) for r in (0.02, 0.05, 0.1, 0.2) for k in (2, 5, 10, 20, 40, 80)]
        configs += [dict(policy="scentra", rho=0.05, K=40, theta=t) for t in (0.0, 0.25, 1.0)]
    out = []
    for c in configs:
        t = time.time()
        r = Sim(df, Y1_END, **c).run()
        r['seed'] = c.get('seed', 7); r['scan_drop'] = c.get('scan_drop', 0.0); out.append(r)
        print(json.dumps({k: (round(v, 2) if isinstance(v, float) else v) for k, v in r.items() if k != "monthly"}), f"{time.time()-t:.0f}s", flush=True)
    json.dump(out, open(f"data/results_{sys.argv[1] if len(sys.argv)>1 else 'main'}.json", "w"), indent=1)
