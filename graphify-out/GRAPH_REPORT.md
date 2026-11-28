# Graph Report - analysis-of-local-llm  (2026-11-16)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 205 nodes · 326 edges · 12 communities (11 shown, 1 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 20 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `33f1c08e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- script.js
- package.json
- logParser.js
- server.js
- connectLive
- applyTheme
- parseTextToData
- fetchData
- updateDashboard
- getPerformanceData
- GenerateReport.ps1

## God Nodes (most connected - your core abstractions)
1. `updateDashboard()` - 9 edges
2. `fetchData()` - 8 edges
3. `fetchData()` - 8 edges
4. `updateDashboard()` - 8 edges
5. `connectLive()` - 7 edges
6. `fetchData()` - 7 edges
7. `updateDashboard()` - 7 edges
8. `parseTextToData()` - 7 edges
9. `getPerformanceData()` - 7 edges
10. `listLogFiles()` - 6 edges

## Surprising Connections (you probably didn't know these)
- `updateDashboard()` --calls--> `setText()`  [EXTRACTED]
  src/client/app.js → src/client/charts/live.js
- `loadDates()` --calls--> `getDates()`  [EXTRACTED]
  src/client/app.js → src/client/api.js
- `fetchData()` --calls--> `getPerformanceData()`  [EXTRACTED]
  src/client/app.js → src/client/api.js
- `fetchData()` --calls--> `setConnectionState()`  [EXTRACTED]
  src/client/app.js → src/client/ui/status.js
- `updateDashboard()` --calls--> `initHistoricalCharts()`  [EXTRACTED]
  src/client/app.js → src/client/charts/historical.js

## Import Cycles
- None detected.

## Communities (12 total, 1 thin omitted)

### Community 0 - "script.js"
Cohesion: 0.07
Nodes (40): getDates(), getPerformanceData(), autoRefreshLabel, autoRefreshToggle, connStatus, dateFilterEl, errorEl, errorMessageEl (+32 more)

### Community 1 - "package.json"
Cohesion: 0.07
Nodes (45): appendLivePoint(), applyTheme(), autoRefreshLabel, autoRefreshToggle, chartColors(), connectLive(), connStatus, cssVar() (+37 more)

### Community 2 - "logParser.js"
Cohesion: 0.15
Nodes (18): applyTheme(), fetchData(), getDates(), getPerformanceData(), hideError(), initHistoricalCharts(), loadDates(), setConnectionState() (+10 more)

### Community 3 - "server.js"
Cohesion: 0.11
Nodes (20): author, dependencies, express@^4.18.2, description, devDependencies, esbuild@latest, nodemon@^3.0.1, keywords (+12 more)

### Community 4 - "connectLive"
Cohesion: 0.20
Nodes (11): fileCache, fs, getDataForFile(), leafName(), LOG_ROOT_ENV, parseLiveLines(), parseTextToData(), parseTs() (+3 more)

### Community 5 - "applyTheme"
Cohesion: 0.17
Nodes (7): levels, readNewLines(), clientIntervals, express, fs, liveClients, path

### Community 6 - "parseTextToData"
Cohesion: 0.22
Nodes (4): app, assert, path, assert

### Community 7 - "fetchData"
Cohesion: 0.22
Nodes (5): assert, fs, os, path, setupServer()

### Community 8 - "updateDashboard"
Cohesion: 0.33
Nodes (8): addSample(), connectLive(), disconnectLive(), initLiveChart(), liveData, setText(), toggleLive(), updateChart()

### Community 9 - "getPerformanceData"
Cohesion: 0.47
Nodes (6): findActiveLogFile(), getLogRoot(), getPerformanceData(), listDates(), listLogFiles(), walk()

### Community 10 - "GenerateReport.ps1"
Cohesion: 0.40
Nodes (4): aggregate(), mean(), assert, path

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `express` connect `server.js` to `applyTheme`?**
  _High betweenness centrality (0.055) - this node is a cross-community bridge._
- **Should `script.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06826241134751773 - nodes in this community are weakly interconnected._
- **Why does `app` connect `parseTextToData` to `applyTheme`, `fetchData`?**
  _High betweenness centrality (0.007) - this node is a cross-community bridge._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.07123034227567067 - nodes in this community are weakly interconnected._
- **Should `logParser.js` be split into smaller, more focused modules?**
  _Cohesion score 0.14624505928853754 - nodes in this community are weakly interconnected._
- **Should `server.js` be split into smaller, more focused modules?**
  _Cohesion score 0.10952380952380952 - nodes in this community are weakly interconnected._