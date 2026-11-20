import json, pandas as pd, numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

OUT = "data/fig"
BLUE, ORANGE, AQUA, GRAY = "#2a78d6", "#eb6834", "#1baf7a", "#9b9a95"
INK, INK2, GRID = "#0b0b0b", "#52514e", "#e6e5e1"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "axes.edgecolor": GRID,
                     "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2,
                     "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True,
                     "grid.color": GRID, "grid.linewidth": 0.8, "axes.axisbelow": True,
                     "figure.facecolor": "white", "axes.facecolor": "white"})

df = pd.read_pickle("data/clean.pkl")
m = df.groupby(df.day.dt.to_period("M")).size()
m = m[(m.index >= pd.Period("2010-01", "M")) & (m.index <= pd.Period("2011-11", "M"))]
fig, ax = plt.subplots(figsize=(7.2, 2.9), dpi=200)
x = np.arange(len(m))
ax.bar(x, m.values / 1000, color=BLUE, width=0.72)
ax.set_xticks(x[::2]); ax.set_xticklabels([p.strftime("%b %y") for p in m.index[::2]], fontsize=8)
ax.set_ylabel("Order lines (thousands)")
ax.grid(axis="x", visible=False)
i = int(np.argmax(m.values)); j = int(np.argmin(m.values))
ax.annotate(f"Peak {m.values[i]/1000:.0f}k", (x[i], m.values[i]/1000), xytext=(0, 4), textcoords="offset points", ha="center", fontsize=8, color=INK)
ax.annotate(f"Low {m.values[j]/1000:.0f}k", (x[j], m.values[j]/1000), xytext=(0, 34), textcoords="offset points", ha="center", fontsize=8, color=INK, arrowprops=dict(arrowstyle="-", color=INK2, lw=0.8), bbox=dict(boxstyle="square,pad=0.15", fc="white", ec="none"))
fig.tight_layout(); fig.savefig(f"{OUT}/fig1_seasonality.png"); plt.close(fig)

md = pd.read_csv("data/monthly.csv", index_col=0)
fig, ax = plt.subplots(figsize=(7.2, 3.4), dpi=200)
x = np.arange(len(md))
series = [("static", "Static ABC layout", GRAY), ("quarterly", "Quarterly full re-slot", ORANGE), ("scentra_K10", "Scentra (10 moves/night)", BLUE)]
for col, lab, c in series:
    ax.plot(x, md[col].values, color=c, lw=2, marker="o", ms=4)
    ax.annotate(lab, (x[-1], md[col].values[-1]), xytext=(6, 0), textcoords="offset points", va="center", fontsize=8, color=INK)
ax.set_xticks(x[::2]); ax.set_xticklabels([pd.Period(p, "M").strftime("%b %y") for p in md.index[::2]], fontsize=8)
ax.set_ylabel("Walking per order (m)")
ax.set_xlim(-0.4, len(md) + 3.2)
ax.set_ylim(250, 490)
ax.grid(axis="x", visible=False)
ax.legend([plt.Line2D([], [], color=c, lw=2) for _, _, c in series], [l for _, l, _ in series], loc="upper center", bbox_to_anchor=(0.42, -0.14), frameon=False, fontsize=8, ncol=3)
fig.tight_layout(); fig.savefig(f"{OUT}/fig2_monthly.png"); plt.close(fig)

S = json.load(open("data/results_sweep.json"))
F = json.load(open("data/results_final.json"))
fd = pd.DataFrame([{k: v for k, v in r.items() if k != "monthly"} for r in F])
fd = fd[fd.scan_drop == 0].groupby(["policy", "K"]).agg(m=("m_per_order", "mean"), moves=("moves", "mean")).reset_index()
ts = sorted([(r["moves"], r["m_per_order"], r["K"]) for r in S if r["rho"] == 0.02 and r["theta"] == 0.5])
fig, ax = plt.subplots(figsize=(7.2, 3.2), dpi=200)
ax.plot([t[0] for t in ts], [t[1] for t in ts], color=BLUE, lw=2, marker="o", ms=5)
for mv, mm, k in ts:
    off = (0, 7) if k == 80 else (0, -13)
    ax.annotate(f"K={k}", (mv, mm), xytext=off, textcoords="offset points", ha="center", fontsize=7.5, color=INK2)
st = fd[fd.policy == "static"].m.iloc[0]
q = fd[fd.policy == "quarterly"].iloc[0]; o = fd[fd.policy == "oracle_month"].iloc[0]
ax.axhline(st, color=GRAY, lw=1.5, ls="--")
ax.annotate("Static ABC layout (0 moves)", (330, st), xytext=(0, 4), textcoords="offset points", fontsize=8, color=INK)
ax.plot([q.moves], [q.m], marker="s", ms=8, color=ORANGE, ls="none", mec="white", mew=1.5)
ax.annotate("Quarterly full re-slot", (q.moves, q.m), xytext=(0, 8), textcoords="offset points", ha="center", fontsize=8, color=INK)
ax.plot([o.moves], [o.m], marker="D", ms=8, color=AQUA, ls="none", mec="white", mew=1.5)
ax.annotate("Monthly re-slot with perfect\nhindsight (upper bound)", (o.moves, o.m), xytext=(-8, 0), textcoords="offset points", ha="right", va="center", fontsize=8, color=INK)
ax.annotate("Scentra (moves per night = K)", (ts[-1][0], ts[-1][1]), xytext=(10, -3), textcoords="offset points", fontsize=8, color=INK)
ax.set_xscale("log")
ax.xaxis.set_major_formatter(FuncFormatter(lambda v, p: f"{int(v):,}"))
ax.set_xlabel("Total SKU moves over the test year (log scale)")
ax.set_ylabel("Walking per order (m)")
ax.set_xlim(300, 120000); ax.set_ylim(260, 425)
fig.tight_layout(); fig.savefig(f"{OUT}/fig3_pareto.png"); plt.close(fig)
print("ok")
