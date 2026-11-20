# Scentra – preliminary evidence & simulation (Round 1)

1. Download the UCI Online Retail II dataset (CC BY 4.0):
   https://archive.ics.uci.edu/dataset/502/online+retail+ii
   Export the two sheets as CSV into `data/raw/`:
   - `online_retail_II(Year 2009-2010).csv`
   - `online_retail_II(Year 2010-2011).csv`
2. `pip install pandas numpy matplotlib`
3. `python evidence.py`        -> demand skew, seasonal churn, new-SKU figures (writes data/clean.pkl)
4. `python sim.py`             -> main comparison (random / static / quarterly / hindsight / Scentra)
   `python sim.py sweep`       -> move budget K, evaporation rho, threshold theta sweep
   `python sim.py final`       -> 5 seeds + missing-scan robustness
5. `python summarise.py`      -> 5-seed means, net labour hours, monthly series
6. `mkdir -p data/fig && python charts.py` -> figures

Layout, walking speed and move-time values are labelled assumptions (see the plan document).
Expected run time: a few seconds per configuration.
