-- Questions for the yard log (yard-log.csv from the app).
-- sqlite3 yard.db ".mode csv" ".import yard-log.csv log" ".read yard.sql"

-- 1. Dwell: hours from the gate to the first door, by load
WITH t AS (
  SELECT trailer, load,
         MIN(CASE WHEN event = 'arrived' THEN CAST(hour AS REAL) END) AS came,
         MIN(CASE WHEN event = 'docked'  THEN CAST(hour AS REAL) END) AS docked
  FROM log WHERE trailer <> '0' GROUP BY trailer, load)
SELECT load, COUNT(docked) AS trailers, ROUND(AVG(docked - came), 2) AS avg_dwell_h, ROUND(MAX(docked - came), 2) AS max_dwell_h
FROM t WHERE docked IS NOT NULL GROUP BY load ORDER BY avg_dwell_h DESC;

-- 2. Door turns a day
SELECT place AS door, ROUND(COUNT(*) / 4.0, 1) AS turns_a_day
FROM log WHERE event = 'emptied' GROUP BY place ORDER BY turns_a_day DESC;

-- 3. Does the log follow the process? Any trailer that docked without being checked in, or was
--    emptied without docking, means the system and the yard disagree. This should return nothing.
WITH s AS (
  SELECT trailer, MIN(CASE WHEN event = 'checked in' THEN CAST(hour AS REAL) END) AS checked,
         MIN(CASE WHEN event = 'docked' THEN CAST(hour AS REAL) END) AS docked,
         MIN(CASE WHEN event = 'emptied' THEN CAST(hour AS REAL) END) AS emptied
  FROM log WHERE trailer <> '0' GROUP BY trailer)
SELECT * FROM s WHERE (docked IS NOT NULL AND (checked IS NULL OR checked > docked)) OR (emptied IS NOT NULL AND (docked IS NULL OR docked > emptied));

-- 4. Trailers pulled off a door before they were empty
SELECT load, COUNT(*) AS swaps FROM log WHERE event = 'swapped out' GROUP BY load ORDER BY swaps DESC;
