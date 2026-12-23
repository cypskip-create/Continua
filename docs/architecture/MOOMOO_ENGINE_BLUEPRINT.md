# Moomoo Reverse-Engineering & Continua Engine Blueprint

This document records clean-room architectural findings from Moomoo Desktop (`15.27.12608`) and how each capability maps into Continua's NSE-first market intelligence stack.

## Language & Runtime Alignment

Moomoo Desktop uses a hybrid architecture:
- **Python** (`futu.zip`, 45 modules) + **MyLang Formula DSL** (197 functions, 136 `.ftindex` indicator definitions) for quantitative analytics, technical calculations, and strategy backtesting.
- **JavaScript / HTML / CSS** (`Web/GlobalWaterwall`, `clientjssdk.js`) for embedded web interfaces.
- **C++17 / Qt5 / Protobuf / SQLite** for the native Windows/macOS desktop shell and local cache.

Continua adopts Moomoo's exact **Python** runtime for numerical/quantitative calculations (`financial-engine/continua_engine/` and `backend/python/`) and data collection (`financial-data-collector/`), paired with **Node.js ESM** (`backend/`) and **React/TypeScript** (`app/`) for Cloudflare Workers and Render deployment compatibility.

## Implemented Clean-Room Moomoo Subsystems in Continua

| Moomoo Subsystem | Binary / Schema Reference | Continua Engine (Python) | Continua API (`backend/`) & UI (`app/`) |
|---|---|---|---|
| **79 Technical Indicators (incl. SuperTrend)** | `F3CChart.dll`, `Data/Scripts/*.ftindex` | `financial-engine/continua_engine/moomoo_indicators.py` | `backend/src/services/technical/indicatorsService.js`, `GET /api/v1/indicators/:symbol`, `MoomooTechnicalsStudio.tsx` |
| **MyLang Formula Engine (+ RSI/BOLL/BARSLAST/EXIST/EVERY)** | `CIndexParser`, `Data/IndicatorFunctions.json` | `financial-engine/continua_engine/mylang.py` | `backend/src/services/technical/moomooEngineService.js`, `POST /api/v1/indicators/:symbol/formula`, `MyLangFormulaStudio` |
| **26 Quant Signals, Patterns & Live NSE Scanner** | `QuantPB.dll` (`Is_*.proto`), `CChartKlinePatternLayer` | `financial-engine/continua_engine/signals_patterns.py` (`scan_market_signals`) | `GET /api/v1/indicators/:symbol/{signals,patterns,summary}`, `GET /api/v1/market-research/scanner`, `MoomooMarketMonitorDesk.tsx` |
| **Visual Condition-Card Algo Strategy Lab** | `FTQuantServer.dll` (`StrategyCard`), `QuantRunOverview` | `financial-engine/continua_engine/strategy_builder.py` (`run_visual_strategy`) | `POST /api/v1/backtest/visual`, `MoomooStrategyBuilder.tsx` (`Engine → Strategy Lab`) |
| **CYQ Cost Distribution (+ Support/Resistance) & 4-Tier Capital Flow** | `cash_flow_cs`, `tape_reading_service` | `financial-engine/continua_engine/chip_capital_flow.py` | `GET /api/v1/volume-profile/:symbol/{chips,capital-flow}`, `MoomooChipCapitalDesk.tsx` |
| **AI Market Monitor, Breadth & 8 Screener Presets** | `CAIMonitorMarketStrategy`, `ADD`/`ADR`, `stock_screener_strategy_frpc` | `financial-engine/continua_engine/market_intelligence.py` + SQL | `GET /api/v1/market-research/intelligence`, `GET /api/v1/screener/presets`, `StockScreener.tsx` |
| **F10 Deep Fundamentals (Single-Subprocess Bundle + Financial/Bank Sector)** | `f10_svc`, `F10_figure_svr`, `morningstar_rating_svr` | `financial-engine/continua_engine/f10_analytics.py` (`f10_bundle`) | `GET /api/v1/engine/f10/:symbol`, `MoomooF10Desk.tsx` |
| **Paper Trading Simulator, Multi-Column Watchlist & `⌘K` Command Palette** | Moomoo Paper Trade, Multi-Column Quote Grid, Global Ticker Search | Browser local simulation (KES 1,000,000 + 2.1% NSE fee model) | `PaperTradingDesk.tsx`, `Watchlist.tsx` (`table` mode), `GlobalCommandPalette.tsx`, `StockPriceChart.tsx` (VWAP + SuperTrend + OHLCV scrub strip) |

## Active Theme Tokens (Moomoo Dark Surface + Continua Purple)

Continua adopts Moomoo's exact cool charcoal-slate dark hierarchy while strictly preserving Continua's unique purple brand accent:
- Continua Brand Accent (Preserved): `#A490F4` (`252 82% 76%` dark) / `#5D21F7` (`257 93% 55%` light)
- Dark Canvas / Card / Popover / Muted / Border / Input: `#0F1112` / `#16191D` / `#1C2026` / `#232730` / `#2C2F38` / `#3C434F`
- Bullish Green: `#00A357` (dark) / `#00A870` (light)
- Bearish Red: `#E02D48` / `#F03A55`
- Light Canvas / Card / Border: `#FBFBFB` / `#F9FAFC` / `#EBECF0`
