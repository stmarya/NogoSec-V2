# CVE Detection & Risk Scoring

The **Asset Inventory** system includes an integrated Vulnerability Management feature that maps Common Vulnerabilities and Exposures (CVEs) to known assets. This allows security teams to prioritize remediation based on actual risk rather than just vulnerability counts.

## 1. How It Works

The system links Assets to CVEs through the `AssetCVE` relationship table. This data is populated by:
1.  **Agent Scans**: Validated software inventory is matched against the NVD/KEV database.
2.  **External Scanners**: Ingestion from third-party tools (if configured).
3.  **Manual Association**: Analysts can manually link specific CVEs to assets.

### Data Source
-   **CVE Data**: Sourced from NVD (National Vulnerability Database) and CISA KEV (Known Exploited Vulnerabilities) catalog.
-   **Mapping**: `Asset` ↔ `AssetCVE` ↔ `CVEData`.

## 2. Architecture & Data Flow

```mermaid
graph TD
    A[Asset Inventory] -->|1. Normalize| B(CPE Matcher)
    B -->|2. Query| C{CVE Database}
    C -->|Match Found| D[AssetCVE Table]
    D -->|3. Calculate| E(Risk Score)
    F[NVD Feed] -->|Nightly Update| C
    G[CISA KEV] -->|Hourly Update| C
```

## 3. Risk Scoring Algorithm

The system calculates a dynamic **Risk Score** (0-100) for each asset to highlight the most critical targets. The score is computed server-side (`asset_routes.py`) using the following weighted formula:

| Factor | Weight | Description |
| :--- | :--- | :--- |
| **KEV Presence** | +100 | Presence of a **Known Exploited Vulnerability** immediately maxes out the risk. |
| **Critical CVE** | +40 | Per Critical severity vulnerability. |
| **High CVE** | +10 | Per High severity vulnerability. |
| **Internet Facing**| +20 | If the asset is directly exposed to the internet. |
| **Asset Criticality**| +5 to +30 | **Low**: +5, **Medium**: +15, **High**: +30. |

> **Note**: The final score is capped at **100**.

### Example Calculation
An Internal Asset (Criticality: Medium, +15) with 1 High CVE (+10):
`Risk Score = 15 + 10 = 25 (Low/Green)`

An Internet-facing Asset (+20) with 1 Critical CVE (+40):
`Risk Score = 20 + 40 = 60 (Medium/Amber)`

Any Asset with a KEV (+100):
`Risk Score = 100+ (Critical/Red)`

## 4. UI Features

### Top Risk Assets Widget
Located at the top of the **Asset Command Center**, this panel highlights the top 5 assets with the highest Risk Scores.
-   **Trigger**: Appears only when assets with Critical risks or KEVs are detected.
-   **Columns**: Shows Name, Risk Score, Vulnerability Breakdown (e.g., "2 Critical"), and Exposure status.

### Asset Table "CVEs" Column
The main inventory table includes a summary column:
-   **Badge**: Displays the total count of vulnerabilities.
-   **Color**:
    -   **Red**: If Critical (>0) or KEV detected.
    -   **Amber**: If High (>0).
    -   **Gray**: Low/Medium only.

### Analytics & Filters
The dashboard supports advanced filtering to isolate risky assets:
-   **Has KEV**: Toggle to show only assets with Known Exploited Vulnerabilities.
-   **Severity**: Filter by specific CVE severity levels.
-   **Trend Analysis**: (Optional) Visualize vulnerability trends over time.

## 5. Technical Implementation

-   **Backend**: `backend/app/routes/asset_routes.py`
    -   Endpoint: `GET /api/assets/analytics` (Calculates Top Risk & Stats)
    -   Endpoint: `GET /api/assets` (Lists assets with aggregated CVE counts)
-   **Frontend**: `cti-frontend/src/pages/AssetManagement.jsx` & `components/assets/AssetTable.jsx`
-   **Database**:
    -   `asset_cve`: Join table (asset_id, cve_id).
    -   `cve_data`: Stores metadata (severity, cvss, kev_status).

## 6. Best Practices for Remediation
1.  **Prioritize KEVs**: Always address assets with the "KEV" badge first, as these are actively being exploited in the wild.
2.  **Focus on Internet-Facing**: Critical vulnerabilities on internet-facing assets represent the highest likelihood of compromise.
3.  **Reduce Attack Surface**: Mark assets as "EOL" if they cannot be patched, to separate them from the active maintenance queue.

## 7. Implementation Guide for New Projects

To port this feature to a new project, you must implement the following core components:

### A. Database Schema
You need at least three tables to track the relationships:

```sql
-- 1. Master CVE Data (populated from NVD/MITRE)
CREATE TABLE cve_data (
    id VARCHAR(50) PRIMARY KEY,  -- e.g., "CVE-2023-1234"
    severity VARCHAR(20),        -- "CRITICAL", "HIGH", etc.
    score FLOAT,                 -- CVSS Score (0-10)
    known_exploited BOOLEAN,     -- True if in CISA KEV
    published_date TIMESTAMP
);

-- 2. Asset to CVE Mapping (Many-to-Many)
CREATE TABLE asset_cve (
    asset_id INTEGER REFERENCES assets(id),
    cve_id VARCHAR(50) REFERENCES cve_data(id),
    detected_at TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (asset_id, cve_id)
);
```

### B. Data Ingestion Strategy
A robust CVE system requires continuous data updates.
1.  **NVD Feed**: Use the [NIST NVD API 2.0](https://nvd.nist.gov/developers/vulnerabilities) to fetch new CVEs nightly.
2.  **CISA KEV**: Poll the [CISA Known Exploited Vulnerabilities Catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) (JSON) hourly to flag high-priority threats.

### C. Matching Logic (Backend)
Do not rely on exact string matching. Implement a "Fuzzy CPE Matcher":
*   Normalize asset software names (e.g., "Apache 2.4.50" -> `cpe:2.3:a:apache:http_server:2.4.50`).
*   Match against the CPE configurations provided in the NVD data.

## 8. Advanced Recommendations

### Performance Optimization
*   **Indexing**: Ensure `asset_cve.asset_id` and `cve_data.known_exploited` are indexed. Risk score calculation joins these tables heavily.
*   **Materialized Views**: For dashboards with >10k assets, pre-calculate the "Top Risk" list in a materialized view refreshed every 5 minutes, rather than computing it live on every page load.

### False Positive Management
*   **Waiver System**: Implement a mechanism for security analysts to "Accept Risk" or "Waive" a specific CVE on a specific asset. This should hide it from the dashboard but keep an audit trail.

### Automation
*   **Webhooks**: Trigger a Slack/Teams alert immediately when a **New KEV** is detected on an **Internet-Facing** asset. This is the highest priority scenario.
