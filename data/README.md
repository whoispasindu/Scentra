# Data

Scentra uses the **UCI Online Retail II** dataset (CC BY 4.0): https://archive.ics.uci.edu/dataset/502/online+retail+ii

The dataset is never committed. `scentra data fetch` downloads the zip into `data/raw/`, reads both sheets of `online_retail_II.xlsx` (`Year 2009-2010`, `Year 2010-2011`) and caches the cleaned order lines in `data/processed/order_lines.parquet`. `scentra data clean` rebuilds the parquet from the downloaded workbook.

Only SKU-level pick counts are used. Customer identifiers are dropped during cleaning.
