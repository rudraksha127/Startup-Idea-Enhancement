# Monthly client funnel model (30–40 and 100+ clients)

**Status:** ASSUMPTIONS. AgencyOS has no outreach history yet, so every rate below is an external benchmark-style assumption, not measured performance. Recalculate from real data after the first 2–4 weeks of outreach (Increment 4g will show the real stage counts).
**Last updated:** 4 Dec 2026

## 1. Stage-to-stage rates (assumed)
| Stage → next | Conservative | Base | Growth |
|---|---|---|---|
| Contacted → replied | 1.5% | 3% | 5% |
| Replied → positive | 30% | 40% | 50% |
| Positive → meeting held | 50% | 60% | 60% |
| Meeting → proposal | 60% | 70% | 75% |
| Proposal → won | 20% | 30% | 35% |
| **Won per 1,000 contacted** | **0.27** | **1.51** | **3.94** |

## 2. Volume needed per month
Working days = 22. "Contactable" assumes 40% of discovered businesses have a usable contact on their own website (D-contacts); also an assumption.

| Target | Scenario | Contacted / month | Contacted / working day | Discovered / day (at 40% contactable) | Replies | Meetings | Proposals |
|---|---|---|---|---|---|---|---|
| 35 clients | Conservative | ≈130,000 | ≈5,900 | ≈14,700 | 1,940 | 290 | 175 |
| 35 clients | Base | ≈23,200 | ≈1,050 | ≈2,630 | 695 | 167 | 117 |
| 35 clients | Growth | ≈8,900 | ≈405 | ≈1,010 | 445 | 133 | 100 |
| 100 clients | Base | ≈66,000 | ≈3,000 | ≈7,500 | 1,985 | 476 | 333 |
| 100 clients | Growth | ≈25,400 | ≈1,150 | ≈2,890 | 1,270 | 381 | 286 |

Follow-ups: plan 2 follow-ups per non-replier (day 3 and day 7), so messages sent ≈ 2.9 × first contacts.

## 3. What today's setup produces
Daily discovery at 60 businesses/day ≈ 1,320/month → ≈530 contactable → **0.1 (conservative) to 2 (growth) clients a month; base ≈ 0.8.**
That fits a first goal of a few clients a month (the founder's ₹1.5L/month target ≈ 6 Launch Sites at ₹25k, or a mix with retainers), not 30–40.

## 4. What 30–40 a month would require (base scenario)
- **Discovery:** ≈2,600 businesses/day, i.e. about 130 Places searches/day. Places is billed per request; check current Google pricing before raising `dailySearches` beyond the free monthly allowance.
- **Sending:** ≈1,050 first contacts + follow-ups ≈ 3,000 emails/working day. At a safe ~30–50 cold emails per inbox per day this is 60–100 warmed inboxes over several domains, plus warm-up time. This is far beyond the ₹1–5k/month budget.
- **Sales time:** ≈167 meetings/month ≈ 8 a working day. That alone is a full-time salesperson.
- **Delivery:** see [DELIVERY_CAPACITY_ASSESSMENT.md](DELIVERY_CAPACITY_ASSESSMENT.md). This is the binding constraint.

## 5. Recommendation
1. Start small and measure: 60/day discovery, one sending domain, a playbook capped at ~30–50 sends/day once warmed.
2. After 2–4 weeks, replace the assumed rates with the real ones and recompute this table.
3. Raise volume only where the measured cost per won client is below the margin of what is sold.
4. 30–40 clients a month needs a different delivery model (small productized offers, subcontractors), not only more leads.
