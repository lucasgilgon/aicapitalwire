---
title: "Hyperscaler capital expenditure, first quarter"
question: "How much cash are Microsoft, Alphabet, Amazon and Meta actually putting into the buildout?"
unit: "USD billion, Q1"
category: "artificial-intelligence"
updated: "2026-03-31"
method: "Combined purchases of property and equipment reported by Microsoft, Alphabet, Meta (PaymentsToAcquirePropertyPlantAndEquipment) and Amazon (PaymentsToAcquireProductiveAssets) in their own SEC filings, read from the SEC XBRL company-concept API. We compare the first calendar quarter of each year, and only that quarter: these companies run different fiscal years, so their annual totals do not line up, and Q1 is the one period all four report on the same three-month calendar basis. A year is plotted only once all four have filed. This is total capex, not an AI-only figure — no public filing breaks out AI spend, and we will not estimate one."
source:
  name: "SEC EDGAR XBRL company facts (10-Q and 10-K filings)"
  url: "https://www.sec.gov/edgar/sec-api-documentation"
  retrieved: "2026-11-04"
series:
  - ["2018-03-31", 16.1]
  - ["2019-03-31", 14.3]
  - ["2020-03-31", 20.1]
  - ["2021-03-31", 27.4]
  - ["2022-03-31", 35.5]
  - ["2023-03-31", 33.9]
  - ["2024-03-31", 44.3]
  - ["2025-03-31", 71.9]
  - ["2026-03-31", 129.8]
---

This is the capital cycle behind the AI trade, measured in cash that has already left the building
rather than in guidance. It is the number revenue has to service eventually, and the one that turns
a story about demand into a depreciation schedule.

Two caveats, stated here rather than buried. These companies do not disclose an AI-only capex line,
so this is total property and equipment spend: it rose with AI, but it is not exclusively AI, and
anyone quoting it as such is adding a precision the filings do not contain. And because it is a
first-quarter comparison, it tracks the trajectory of the buildout, not its annual total.
