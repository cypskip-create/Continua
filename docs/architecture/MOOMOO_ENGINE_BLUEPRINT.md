# Moomoo Reverse-Engineering & Continua Engine Blueprint

This document records clean-room architectural findings from Moomoo Desktop (`15.27.12608`) and how each capability maps into Continua's NSE-first market intelligence stack.

## Language & Runtime Alignment

Moomoo Desktop uses a hybrid architecture:
- **Python** (`futu.zip`, 45 modules) + **MyLang Formula DSL** (197 functions, 136 `.ftindex` indicator definitions) for quantitative analytics, technical calculations, and strategy backtesting.
- **JavaScript / HTML / CSS** (`Web/GlobalWaterwall`, `clientjssdk.js`) for embedded web interfaces.
- **C++17 / Qt5 / Protobuf / SQLite** for the native Windows/macOS desktop shell and local cache.

Continua adopts Moomoo's exact **Python** runtime for numerical/quantitative calculations (`financial-engine/continua_engine/` and `backend/python/`) and data collection (`financial-data-collector/`), paired with **Node.js ESM** (`backend/`) and **React/TypeScript** (`app/`) for Cloudflare Workers and Render deployment compatibility.

## Implemented Clean-Room Moomoo Subsystems in Continua

| Moomoo Subsystem | Binary / Schema Reference | Continua Engine (Python) | Continua API (`backend/`) |
|---|---|---|---|
| **30+ Technical Indicators** | `F3CChart.dll`, `Data/Scripts/*.ftindex` | `financial-engine/continua_engine/moomoo_indicators.py` | `backend/src/services/technical/indicators.js`, `GET /api/v1/indicators/:symbol` |
| **MyLang Formula Engine** | `CIndexParser`, `Data/IndicatorFunctions.json` | `financial-engine/continua_engine/mylang.py` | `backend/src/services/technical/mylangEngine.js`, `POST /api/v1/indicators/:symbol/formula` |
| **26 Quant Signals & Pattern Recognition** | `QuantPB.dll` (`Is_*.proto`), `CChartKlinePatternLayer` | `financial-engine/continua_engine/signals_patterns.py` | `backend/src/services/technical/signalsService.js`, `GET /api/v1/indicators/:symbol/{signals,patterns,summary}` |
| **CYQ Cost Distribution & Capital Flow** | `cash_flow_cs`, `tape_reading_service` | `financial-engine/continua_engine/chip_capital_flow.py` | `backend/src/services/technical/volumeProfileService.js`, `GET /api/v1/volume-profile/:symbol/{chips,capital-flow}` |
| **Quant Backtester & Overview Metrics** | `FTQuantServer.dll`, `QuantRunOverview` | `financial-engine/continua_engine/execution.py` | `backend/src/services/technical/backtestService.js`, `POST /api/v1/backtest` |
| **AI Market Monitor & Breadth** | `CAIMonitorMarketStrategy`, `ADD`/`ADR` | `financial-engine/continua_engine/market_intelligence.py` | `backend/src/services/research/marketIntelligence.js`, `GET /api/v1/market-research/intelligence` |
| **Multi-Factor Screener & Presets** | `stock_screener_common`, `stock_screener_strategy_frpc` | SQL + `screeningService.js` | `GET /api/v1/screener`, `GET /api/v1/screener/presets` |
| **F10 Deep Fundamentals & Valuation Bands** | `f10_svc`, `F10_figure_svr`, `morningstar_rating_svr` | `financial-engine/continua_engine/f10_analytics.py` | `backend/src/services/research/f10Analytics.js`, `GET /api/v1/engine/f10/:symbol` |

## Extracted Theme Tokens (Reserved for UI Phase)

- Brand Accent: `#FF771C` / `#FA7A20` / `#F36F12`
- Interactive Blue: `#4672F6`
- Bullish Green: `#00A357` (dark) / `#00A870` (light)
- Bearish Red: `#E02D48` / `#F03A55`
- Dark Canvas / Card / Border: `#0F1112` / `#2C2D33` / `#3C434F`
- Light Canvas / Card / Border: `#FBFBFB` / `#F9FAFC` / `#EBECF0`
