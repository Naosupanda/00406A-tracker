import sqlite3
import unittest
from datetime import date

from backend.db import SCHEMA_SQL
from backend.export_static import complete_dates
from backend.sync import announcement_dates


class FreshnessTests(unittest.TestCase):
    def test_friday_finds_monday_and_long_weekend_candidates(self):
        days = announcement_dates(date(2026, 12, 11), 2)
        self.assertIn(date(2026, 12, 14), days)
        self.assertIn(date(2026, 12, 16), days)
        self.assertNotIn(date(2026, 12, 12), days)
        self.assertEqual(days[-1], date(2026, 12, 18))

    def test_requires_same_day_source_rows(self):
        with sqlite3.connect(":memory:") as conn:
            conn.executescript(SCHEMA_SQL)
            for d in ("2026-12-10", "2026-12-11"):
                conn.execute("INSERT INTO daily_snapshots VALUES (?, ?, 1, 1, 1, 1, 1, 1, 1, 1, 1, NULL, NULL, '')", (d, d))
                conn.execute("INSERT INTO stock_holdings VALUES (?, '2330', '', 1, 1, 1, 1)", (d,))
                conn.execute("INSERT INTO taifex_futures VALUES (?, '202612', 1, 1, 1, 1)", (d,))
            conn.execute("INSERT INTO taifex_options VALUES ('2026-12-10', '202612', 1, 'C', 1, 1, 1, NULL)")
            self.assertEqual(complete_dates(conn), {"2026-12-10"})
            conn.execute("INSERT INTO taifex_options VALUES ('2026-12-11', '202612', 1, 'C', 1, 1, 1, NULL)")
            self.assertEqual(complete_dates(conn), {"2026-12-10", "2026-12-11"})


if __name__ == "__main__":
    unittest.main()
