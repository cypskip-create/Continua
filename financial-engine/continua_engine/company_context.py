"""Automatic cross-statement observations. Never substitutes for dated filings.

Newest category revisions are supplied first by the gated database reader.
Ratios use matching annual periods; absent inputs and conflicts remain unknown.
"""
from decimal import Decimal
import math


def company_context(observations):
    periods, categories, priorities, approx_flags, conflicts = {}, set(), {}, {}, set()
    for observation in observations:
        if observation.get('status') != 'publisher_observation': continue
        category = observation.get('category')
        if category:
            if category in categories: continue
            categories.add(category)
        priority = 2 if observation.get('destination') == 'financials' else 1
        for field in observation.get('financialFields', []):
            year, metric, value = field.get('year'), field.get('metric'), field.get('value')
            is_approx = bool(field.get('approximate'))
            if type(year) is not int or not isinstance(metric, str) or type(value) not in (int, float) or not math.isfinite(value): continue
            identity = (year, metric)
            if priorities.get(identity, 0) > priority: continue
            period = periods.setdefault(year, {'fiscalYear': year})
            if priorities.get(identity, 0) < priority:
                period.pop(metric, None)
                conflicts.discard(identity)
                priorities[identity] = priority
                approx_flags[identity] = is_approx
            if metric in period and period[metric] != value:
                existing_approx = approx_flags.get(identity, False)
                scale = max(abs(period[metric]), abs(value), 1.0)
                within_rounding = abs(period[metric] - value) / scale <= 0.015
                if within_rounding and existing_approx != is_approx:
                    # Exact Nuxt figure and abbreviated DOM display agree within rounding; keep exact.
                    if not is_approx:
                        period[metric] = value
                        approx_flags[identity] = False
                    continue
                conflicts.add(identity)
                continue
            period[metric] = value
            approx_flags[identity] = is_approx
    for year, metric in conflicts: periods[year][metric] = None
    history = [periods[y] for y in sorted(periods)]
    for period in history:
        ratios = {}
        for name, numerator, denominator in (
            ('netMargin', 'netIncome', 'revenue'), ('grossMargin', 'grossProfit', 'revenue'),
            ('operatingMargin', 'operatingIncome', 'revenue'), ('roe', 'netIncome', 'totalEquity'),
            ('roa', 'netIncome', 'totalAssets'), ('currentRatio', 'currentAssets', 'currentLiabilities'),
            ('debtToEquity', 'totalDebt', 'totalEquity')):
            n, d = period.get(numerator), period.get(denominator)
            ratios[name] = float(Decimal(str(n))/Decimal(str(d))) if n is not None and d is not None and d > 0 else None
        period['ratios'] = ratios
    return {'version': 1, 'basis': 'publisher_observation', 'history': history,
            'latest': history[-1] if history else None,
            'limitations': ['Disclosure dates, adjustment basis, analyst estimates and missing accounting inputs are not inferred.']}
