import pandas as pd, re, sys
RAW = "data/raw"
def load_raw():
    a = pd.read_csv(f"{RAW}/online_retail_II(Year 2009-2010).csv", dtype={"Invoice":str,"StockCode":str}, encoding="latin1")
    b = pd.read_csv(f"{RAW}/online_retail_II(Year 2010-2011).csv", dtype={"Invoice":str,"StockCode":str}, encoding="latin1")
    return a, b
def clean(df):
    df = df.copy()
    df["InvoiceDate"] = pd.to_datetime(df["InvoiceDate"], dayfirst=False, errors="coerce")
    df = df[~df["Invoice"].str.upper().str.startswith("C")]
    df = df[(df["Quantity"] > 0) & (df["Price"] > 0)]
    df = df[df["StockCode"].str.match(r"^\d{5}[A-Za-z]{0,2}$", na=False)]
    df["StockCode"] = df["StockCode"].str.upper()
    df = df.drop_duplicates(["Invoice","StockCode"])
    return df
if __name__ == "__main__":
    a, b = load_raw()
    print(a.shape, b.shape, a.shape[0]+b.shape[0])
    print(a.head(3)); print(a["InvoiceDate"].head(3).tolist(), b["InvoiceDate"].tail(3).tolist())
