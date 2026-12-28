# Example data

`example.json` holds totals only. No rows or IDs from either source are in this repository.

| Part | Source | Terms |
|---|---|---|
| `events` | [Retailrocket recommender system dataset](https://www.kaggle.com/datasets/retailrocket/ecommerce-dataset), `events.csv` (2,756,101 rows, SHA-256 `3745aa83…9e7`) | CC BY-NC-SA 4.0. These totals are an adaptation, shared under the same licence and not covered by this repository's MIT licence. |
| `test` | [MineThatData e-mail analytics challenge](https://blog.minethatdata.com/2008/03/minethatdata-e-mail-analytics-and-data.html), Kevin Hillstrom, 2008 (64,000 rows) | Published for anyone to analyze, with no licence stated, so only totals are kept here. |

I downloaded `events.csv` from a GitHub mirror and checked that its size, row count and SHA-256 match what others report for the Kaggle file.

To rebuild it, download both files and run:

```
node scripts/build_example.mjs events.csv hillstrom.csv
```
