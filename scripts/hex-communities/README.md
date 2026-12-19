# Hyperlocal areas (run once on your Mac)

`build.py` turns India's population map into Mala.chat's Hyperlocal areas: hexagons about 3 km wide,
merged into bigger areas where fewer than 50,000 people live, until each area has 50,000.

## 1. Download two files (free)

- **Population:** open https://data.humdata.org/dataset/kontur-population-india and download the
  `.gpkg` file (about 113 MB). It is "Kontur Population", licence CC BY, so Mala.chat must credit Kontur.
- **Place names (optional but recommended):** download https://download.geonames.org/export/dump/IN.zip
  and unzip it to get `IN.txt`. GeoNames is CC BY too.

Put both in one folder, for example `~/hex-data`.

## 2. Build

In Terminal, from the `mala-chat` folder:

```bash
pip3 install h3
python3 scripts/hex-communities/build.py --population ~/hex-data/kontur_population_IN_20231101.gpkg --places ~/hex-data/IN.txt --out ~/hex-data/out
```

(Use the real file name of the `.gpkg` you downloaded.) It prints how many areas it made and writes
`localities.csv` and `hex_cells.csv` into `~/hex-data/out`. It takes a few minutes.

## 3. Load into Supabase (after `npx supabase db push --remote` has applied migration 0018)

Easiest: Supabase dashboard, Table Editor, table `localities`, Insert, Import data from CSV, choose
`localities.csv`. Do this **before** `hex_cells.csv`, which refers to it. Then the same for `hex_cells`.
If the dashboard says the file is too big, use `psql` (`brew install libpq`) with the database connection
string from Project Settings, Database. Never paste that string into chat:

```bash
psql "YOUR_CONNECTION_STRING" -c "\copy public.localities(id,city,name,lat,lng,radius_m,needs_check,area_cell,area_res,population) from 'localities.csv' csv header"
psql "YOUR_CONNECTION_STRING" -c "\copy public.hex_cells(cell,locality_id) from 'hex_cells.csv' csv header"
```

## Re-running

Areas that already have a community (someone joined) cannot be deleted. To change the data later, ask
Claude for an update script instead of deleting rows by hand.
