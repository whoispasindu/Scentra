import pandas as pd

from scentra import config

TOP_N = 200


def top_skus(lines: pd.DataFrame, n: int) -> set[str]:
    return set(lines["StockCode"].value_counts().iloc[:n].index)


def overlap(lines: pd.DataFrame, first: tuple[str, str], second: tuple[str, str]) -> int:
    a = lines[(lines["day"] >= first[0]) & (lines["day"] < first[1])]
    b = lines[(lines["day"] >= second[0]) & (lines["day"] < second[1])]
    return len(top_skus(a, TOP_N) & top_skus(b, TOP_N))


def demand_evidence(lines: pd.DataFrame) -> dict:
    """Demand skew, seasonality, churn of fast movers and new-product share in the cleaned data."""
    month = lines["day"].dt.to_period("M")
    year1 = lines[lines["day"] < config.YEAR1_END]
    year2 = lines[lines["day"] >= config.YEAR1_END]
    counts = year1["StockCode"].value_counts()
    top20 = int(len(counts) * 0.2)
    top5 = int(len(counts) * 0.05)
    per_order = lines.groupby("Invoice").size()
    monthly = lines.groupby(month).size()
    full_months = monthly[(monthly.index >= "2010-01") & (monthly.index <= "2011-11")]
    year1_top = top_skus(year1, TOP_N)
    coverage = []
    for period, group in year2.groupby(month[year2.index]):
        own = group["StockCode"].value_counts()
        coverage.append(
            {
                "month": str(period),
                "static_top200_share_pct": 100 * group["StockCode"].isin(year1_top).mean(),
                "own_top200_share_pct": 100 * own.iloc[:TOP_N].sum() / own.sum(),
            }
        )
    new_lines = ~year2["StockCode"].isin(set(year1["StockCode"]))
    return {
        "source": "UCI Online Retail II (CC BY 4.0), cleaned as in scentra.data",
        "lines": len(lines),
        "orders": int(lines["Invoice"].nunique()),
        "skus": int(lines["StockCode"].nunique()),
        "first_day": str(lines["day"].min().date()),
        "last_day": str(lines["day"].max().date()),
        "picking_days": int(lines["day"].nunique()),
        "lines_per_order": {
            "mean": float(per_order.mean()),
            "median": float(per_order.median()),
            "p90": float(per_order.quantile(0.9)),
        },
        "year1": {
            "lines": len(year1),
            "orders": int(year1["Invoice"].nunique()),
            "skus": int(year1["StockCode"].nunique()),
            "lines_per_day": len(year1) / year1["day"].nunique(),
            "top20pct_share_pct": 100 * counts.iloc[:top20].sum() / counts.sum(),
            "top5pct_skus": top5,
            "top5pct_share_pct": 100 * counts.iloc[:top5].sum() / counts.sum(),
        },
        "year2": {
            "lines": len(year2),
            "orders": int(year2["Invoice"].nunique()),
            "skus": int(year2["StockCode"].nunique()),
            "picking_days": int(year2["day"].nunique()),
            "lines_per_day": len(year2) / year2["day"].nunique(),
            "new_sku_lines_pct": 100 * new_lines.mean(),
            "new_skus": int(year2.loc[new_lines, "StockCode"].nunique()),
        },
        "monthly_lines": {str(k): int(v) for k, v in monthly.items()},
        "peak_month": str(full_months.idxmax()),
        "peak_lines": int(full_months.max()),
        "trough_month": str(full_months.idxmin()),
        "trough_lines": int(full_months.min()),
        "top200_overlap_spring_vs_octnov": {
            "2010": overlap(lines, ("2010-03-01", "2010-05-01"), ("2010-10-01", "2010-12-01")),
            "2011": overlap(lines, ("2011-03-01", "2011-05-01"), ("2011-10-01", "2011-12-01")),
        },
        "year2_top200_coverage": coverage,
    }


def format_evidence(evidence: dict) -> list[str]:
    year1, year2 = evidence["year1"], evidence["year2"]
    nov = next(c for c in evidence["year2_top200_coverage"] if c["month"] == "2011-11")
    churn = evidence["top200_overlap_spring_vs_octnov"]
    return [
        f"clean lines {evidence['lines']:,}, orders {evidence['orders']:,}, "
        f"SKUs {evidence['skus']:,}, {evidence['first_day']} to {evidence['last_day']}",
        f"year 1: top 20% of SKUs carry {year1['top20pct_share_pct']:.1f}% of lines",
        f"peak month {evidence['peak_month']} {evidence['peak_lines']:,} lines vs trough "
        f"{evidence['trough_month']} {evidence['trough_lines']:,} "
        f"({evidence['peak_lines'] / evidence['trough_lines']:.1f}x)",
        f"spring top-200 still top-200 in Oct-Nov: {100 * churn['2010'] / TOP_N:.0f}% (2010), "
        f"{100 * churn['2011'] / TOP_N:.0f}% (2011)",
        f"Nov 2011 lines covered by year-1 top-200 {nov['static_top200_share_pct']:.1f}% vs "
        f"own top-200 {nov['own_top200_share_pct']:.1f}%",
        f"year 2 lines from SKUs never sold in year 1: {year2['new_sku_lines_pct']:.1f}% "
        f"({year2['new_skus']:,} SKUs)",
        f"lines per picking day: year 1 {year1['lines_per_day']:,.0f}, "
        f"year 2 {year2['lines_per_day']:,.0f}",
    ]
