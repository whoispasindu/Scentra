import pandas as pd, numpy as np
from load import load_raw, clean
a, b = load_raw()
print("sheet date ranges:", pd.to_datetime(a.InvoiceDate).min(), pd.to_datetime(a.InvoiceDate).max(), "|", pd.to_datetime(b.InvoiceDate).min(), pd.to_datetime(b.InvoiceDate).max())
df = clean(pd.concat([a, b]))
df["day"] = df.InvoiceDate.dt.normalize()
df["month"] = df.InvoiceDate.dt.to_period("M")
df.to_pickle("data/clean.pkl")
print("clean order lines:", len(df), "orders:", df.Invoice.nunique(), "SKUs:", df.StockCode.nunique())
print("date range:", df.day.min().date(), df.day.max().date(), "picking days:", df.day.nunique())
lpo = df.groupby("Invoice").size()
print("lines/order mean %.1f median %d p90 %d" % (lpo.mean(), lpo.median(), lpo.quantile(.9)))
y1 = df[(df.day >= "2009-12-01") & (df.day < "2010-12-01")]
y2 = df[(df.day >= "2010-12-01")]
print("Y1 lines", len(y1), "orders", y1.Invoice.nunique(), "SKUs", y1.StockCode.nunique(), "orders/day %.0f lines/day %.0f" % (y1.Invoice.nunique()/y1.day.nunique(), len(y1)/y1.day.nunique()))
print("Y2 lines", len(y2), "orders", y2.Invoice.nunique(), "SKUs", y2.StockCode.nunique())
c1 = y1.StockCode.value_counts()
n20 = int(len(c1)*0.2)
print("Y1 top20%% SKUs share of lines: %.1f%%" % (100*c1.iloc[:n20].sum()/c1.sum()))
n5 = int(len(c1)*0.05)
print("Y1 top5%% (%d) SKUs share: %.1f%%" % (n5, 100*c1.iloc[:n5].sum()/c1.sum()))
m = df.groupby("month").size()
print("monthly lines:\n", m.to_string())
full = m[(m.index >= pd.Period("2010-01","M")) & (m.index <= pd.Period("2011-11","M"))]
print("peak/trough month ratio (Jan10-Nov11): %.2f  peak %s trough %s" % (full.max()/full.min(), full.idxmax(), full.idxmin()))
def topN(d, N): return set(d.StockCode.value_counts().iloc[:N].index)
N = 200
spring = df[(df.day >= "2010-03-01") & (df.day < "2010-05-01")]
autumn = df[(df.day >= "2010-10-01") & (df.day < "2010-12-01")]
ov = len(topN(spring,N) & topN(autumn,N))
print(f"top-{N} overlap spring2010 vs Oct-Nov2010: {ov}/{N} = {100*ov/N:.0f}%  -> {N-ov} changed")
spring = df[(df.day >= "2011-03-01") & (df.day < "2011-05-01")]
autumn = df[(df.day >= "2011-10-01") & (df.day < "2011-12-01")]
ov2 = len(topN(spring,N) & topN(autumn,N))
print(f"top-{N} overlap spring2011 vs Oct-Nov2011: {ov2}/{N} = {100*ov2/N:.0f}%")
# static Y1 ranking: share of Y2 monthly lines captured by Y1 top-200 vs that month's own top-200
y1top = set(c1.iloc[:N].index)
rows=[]
for mo, g in y2.groupby("month"):
    vc = g.StockCode.value_counts()
    rows.append((str(mo), 100*g.StockCode.isin(y1top).mean(), 100*vc.iloc[:N].sum()/vc.sum()))
print("Y2 month | share of lines from Y1 top-200 (static) | share from that month's own top-200 (ideal)")
for r in rows: print("  %s  %.1f%%  %.1f%%" % r)
new = ~y2.StockCode.isin(set(y1.StockCode))
print("Y2 lines from SKUs never sold in Y1: %.1f%%, SKUs: %d" % (100*new.mean(), y2.loc[new,"StockCode"].nunique()))
xmas = df[df.Description.str.contains("CHRISTMAS", case=False, na=False)]
xm = xmas.groupby("month").size()
print("CHRISTMAS-named lines by month (2010):", xm[(xm.index>=pd.Period("2010-01","M"))&(xm.index<=pd.Period("2010-12","M"))].to_string())
