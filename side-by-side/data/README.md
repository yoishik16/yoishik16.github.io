# Example data

- `mortgages.csv`: public [HMDA records](https://ffiec.cfpb.gov/data-browser/) for the Charlotte-Concord-Gastonia metro area (code 16740), 2025, downloaded 31 December 2026. It keeps conventional, first-lien home purchase applications for a one-unit main residence that were approved or denied, from lenders with at least 150 of them. Lender names are replaced with numbers. Made by `scripts/prepare_mortgages.py`.
- `practice.csv`: invented by `scripts/practice.mjs`. Group B loses 0.65 log-odds of approval for no reason in its files. Group C has lower credit scores and is otherwise treated the same as Group A.
