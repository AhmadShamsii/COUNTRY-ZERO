# Atlas data

`src/data/atlas.json` is built by `build.py` (run `fetch.py` first).

- Population, area, languages, currencies, neighbours, landlocked for the 195 playable countries: the game's own `country_facts` (World Bank population, mledoze/countries), exported to `facts.json`.
- Capital, location, highest point, national symbols, independence, and all figures for territories: CIA World Factbook (public domain) via the factbook/factbook.json mirror; `gec.py` maps ISO codes to Factbook codes.
- Disputed and contested places: short neutral notes in `notes.json` written for Kliminate.

The scripts read and write `/tmp/atlas`; copy this folder there to rebuild.
