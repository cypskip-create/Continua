import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from continua_scraper import mystocks, afx_quote, pdf, tables


class ScraperUpgradeTests(unittest.TestCase):
    def test_mystocks_quote_extracts_bid_ask_deals_amplitude_and_ratio(self):
        raw = {
            "stamp": 1700000000,
            "data": [
                "37.60", "0.25 (0.66%)", "37.85", "37.60", "37.70", "37.95", "37.50",
                "516,703", "19.60M", "135", "222.66B", "9:59 AM EAT",
                "37.60", "37.70", "1,200", "3,600",
            ],
        }
        q = mystocks.parse_quote(raw, "COOP", now=1700000100)
        self.assertIsNotNone(q)
        self.assertEqual(q["bid"], 37.6)
        self.assertEqual(q["ask"], 37.7)
        self.assertEqual(q["bidSize"], 1200)
        self.assertEqual(q["askSize"], 3600)
        self.assertEqual(q["deals"], 135)
        self.assertAlmostEqual(q["amplitudePercent"], (37.95 - 37.50) / 37.85 * 100, places=1)
        self.assertEqual(q["bidAskRatio"], -50.0)

    def test_afx_fundamentals_candidate_extracts_observed_rows(self):
        html = """
        <html><head><title>SCOM - Safaricom PLC</title></head><body>
        <table>
          <tr><td>Market Capitalization</td><td>720.5B</td></tr>
          <tr><td>Shares Outstanding</td><td>40.07B</td></tr>
          <tr><td>Earnings Per Share</td><td>KES 1.57</td></tr>
          <tr><td>Price/Earning Ratio</td><td>11.46</td></tr>
          <tr><td>Price/Book Ratio</td><td>3.20</td></tr>
          <tr><td>Dividend Yield</td><td>6.67%</td></tr>
          <tr><td>52-Week High</td><td>KES 21.50</td></tr>
          <tr><td>52-Week Low</td><td>KES 13.80</td></tr>
          <tr><td>Year-to-Date</td><td>+12.5%</td></tr>
        </table>
        </body></html>
        """
        f = afx_quote.fundamentals_candidate(html, "SCOM")
        self.assertIsNotNone(f)
        self.assertEqual(f["symbol"], "SCOM")
        self.assertEqual(f["eps"], 1.57)
        self.assertEqual(f["peRatio"], 11.46)
        self.assertEqual(f["pbRatio"], 3.2)
        self.assertEqual(f["dividendYieldPercent"], 6.67)
        self.assertEqual(f["week52High"], 21.5)
        self.assertEqual(f["week52Low"], 13.8)
        self.assertEqual(f["marketCap"], 720.5e9)

    def test_smart_ocr_page_targeting_prioritizes_financial_statements(self):
        toc = """
        Table of Contents
        Chairman's Statement .......................... 6
        Consolidated Statement of Profit or Loss ...... 84
        Consolidated Statement of Financial Position .. 86
        Statement of Cash Flows ....................... 89
        """
        pages = pdf.select_ocr_pages(180, toc_text=toc, limit=15)
        self.assertEqual(len(pages), 15)
        self.assertIn(84, pages)
        self.assertIn(86, pages)
        self.assertIn(89, pages)
        self.assertEqual(pages[:5], [1, 2, 3, 4, 5])

    def test_tables_kenyan_currency_and_date_formats(self):
        self.assertEqual(tables.publisher_number("KShs 12,450")["value"], 12450.0)
        self.assertEqual(tables.publisher_number("(3,200)")["value"], -3200.0)
        self.assertEqual(tables.publisher_date("2025-03-31"), "2025-03-31")
        self.assertEqual(tables.publisher_date("March 31, 2025"), "2025-03-31")
        self.assertEqual(tables.publisher_date("31st December 2024"), "2024-12-31")


if __name__ == "__main__":
    unittest.main()
