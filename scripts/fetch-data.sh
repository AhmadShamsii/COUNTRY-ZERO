#!/usr/bin/env bash
# Downloads the raw source datasets into data/raw (not committed; see docs/QUESTION_ENGINE.md).
set -euo pipefail
cd "$(dirname "$0")/../data/raw"
R=https://raw.githubusercontent.com
dl() { curl -fsSL -m 180 -o "$1" "$2"; echo "fetched $1"; }
dl ne_50m_admin_0_countries.geojson $R/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
dl ne_10m_admin_0_disputed_areas.geojson $R/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_disputed_areas.geojson
dl population.csv $R/datasets/population/main/data/population.csv
dl gdp.csv $R/datasets/gdp/main/data/gdp.csv
dl mledoze-countries.json $R/mledoze/countries/master/countries.json
dl country-codes.csv $R/datasets/country-codes/main/data/country-codes.csv
dl owid-co2-data.csv $R/owid/co2-data/master/owid-co2-data.csv
dl owid-energy-data.csv $R/owid/energy-data/master/owid-energy-data.csv
date -u +%F > RETRIEVED_AT
