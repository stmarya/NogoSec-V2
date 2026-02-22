# End-of-Life (EOL) Detection Feature

The **Asset Inventory Dashboard** includes an automated End-of-Life (EOL) detection system that helps identify outdated software and operating systems within the infrastructure. This feature provides visibility into asset support status, enabling proactive remediation and risk reduction.

## 1. How It Works

The system determines the EOL status of an asset using a hybrid approach:
1.  **Database Override**: Checks if a manual EOL status has been set for the asset.
2.  **Live API Check**: If no manual status exists, it queries the [endoflife.date](https://endoflife.date) API.
3.  **Local Caching**: Results are cached in the browser's local storage for 24 hours to minimize API calls and improve performance.

### Data Source
- **API**: `https://endoflife.date/api`
- - **Service**: `frontend/src/services/eolService.js`

## 2. Architecture & Data Flow

```mermaid
graph TD
    A[Asset Table] -->|1. Check DB| B{Manual Override?}
    B -->|Yes| C[Use Manual Status]
    B -->|No| D{Check Local Cache}
    D -->|Hit| E[Use Cached Data]
    D -->|Miss| F[Call endoflife.date API]
    F -->|Response| G[Update Cache]
    G --> E
    C --> H[Render Badge]
    E --> H
```

## 3. Status Indicators

The Asset Table displays a color-coded badge in the "Support" column:

| Status | Badge Color | Description |
| :--- | :--- | :--- |
| **Supported** | ![Green](https://placehold.co/10x10/059669/059669.png) Green | The product version is currently supported. |
| **EOL** | ![Red](https://placehold.co/10x10/dc2626/dc2626.png) Red (Blinking) | The product version has reached its End-of-Life date and is no longer supported. **High Risk.** |
| **Extended Support** | ![Amber](https://placehold.co/10x10/d97706/d97706.png) Amber | The product is in extended support (often paid). |
| **Checking...** | Gray | Data is currently being fetched. |
| **Unknown** | Gray | Product or version could not be matched in the database. |

## 4. Product Matching Logic

The system attempts to fuzzy-match the asset's **Product Name** and **Version** against the `endoflife.date` database.

- **Normalization**: Product names are normalized (e.g., "Windows 10 Pro" -> "windows", "Apache HTTP Server" -> "apache").
- **Version Matching**: Smart version matching logic handles standard versioning (e.g., "1.2.3") and specific cycles (e.g., Windows "21H2").
- **Custom Mapping**: A built-in mapping table handles common discrepancies between inventory names and API slugs (e.g., "RHEL" -> "red-hat-enterprise-linux").

## 5. Manual Override

Administrators can manually set the EOL status for an asset if the automated check is incorrect or if internal support contracts apply.

**Steps to Override:**
1.  Click the **Edit** (Pencil) icon on the asset row.
2.  Scroll to the **End-of-Life Override** section.
3.  Check **Enable Manual Override**.
4.  Select a **Status** (Supported, EOL, Extended Support).
5.  (Optional) Enter an **EOL Date**.
6.  Click **Save Changes**.

Manual overrides take precedence over API results and are persisted in the database.

## 6. Technical Implementation

- **Component**: `AssetTableDashboard.jsx`
- **Service**: `eolService.js`
- **Caching**: `localStorage` key `eol_cache`
- **API Rate Limits**: The underlying API is free and open, but the application implements caching to be a good citizen.

## 7. Implementation Guide for New Projects

To implement this feature in another project, follow these steps:

### A. Required Files
Copy the following files to your project:
1.  `frontend/src/services/eolService.js` (Core logic, API, caching)
2.  `frontend/src/components/common/SuggestionInput.jsx` (Optional: for vendor/product autocomplete)

### B. Database Schema (Backend)
If you want to support **Manual Overrides**, add these columns to your Asset/Software table (e.g., in PostgreSQL/SQLAlchemy):

```python
# computed or manual status
eol_status = Column(String(50), nullable=True)  # "Supported", "EOL", "Extended Support"
eol_date = Column(Date, nullable=True)          # Specific end date
eol_manual = Column(Boolean, default=False)     # Flag to ignore API checks
```

### C. Usage Example (Frontend)

```javascript
import { checkProductEOL } from './services/eolService';

async function checkAsset(asset) {
  // 1. Check DB first (if manual override exists)
  if (asset.eol_manual) {
      return { status: asset.eol_status, date: asset.eol_date };
  }

  // 2. Fallback to API
  // Returns: { isEol: boolean, eolDate: "YYYY-MM-DD", cycle: "v1" }
  const result = await checkProductEOL(asset.product, asset.version);
  
  if (result?.isEol) {
      console.warn(`${asset.name} is End-of-Life! Expired on ${result.eolDate}`);
  }
}
```

### D. Best Practices
- **Cache Persistence**: Ensure `eolService.js` uses `localStorage` or `IndexedDB` to avoid hitting the API on every page load.
- **Normalization**: If your inventory data uses non-standard names (e.g., "Win10" instead of "Windows 10"), update the `SLUG_MAPPING` object in `eolService.js` to handle these edge cases.

## 8. Advanced Recommendations

For enterprise or production environments, consider the following enhancements:

### Backend Synchronization
Dependence on client-side checks is suitable for dashboards but insufficient for automated reporting or alerting.
*   **Recommendation**: Implement a nightly background job (e.g., Celery, Cron) that fetches EOL status for all assets and updates the database.
*   **Benefit**: Allows for queryable EOL metrics (e.g., "Show all EOL assets") without loading the frontend.

### Security / API Proxying
Some corporate environments block direct access to external APIs (`endoflife.date`) from client browsers.
*   **Recommendation**: Create a local API proxy endpoint (e.g., `GET /api/proxy/eol/{product}`) that forwards requests to the external service.
*   **Benefit**: Centralizes traffic, simplifies firewall rules, and enables server-side caching.

### UI Dependencies
The provided components rely on the following libraries:
*   **Icons**: `react-icons` (specifically `FaEye`, `FaPen`, `FaTrash` in `AssetTableDashboard.jsx`).
*   **Styling**: Tailwind CSS (standard classes used throughout).
*   **Components**: `SuggestionInput.jsx` is a self-contained React functional component using standard hooks (`useState`, `useEffect`, `useRef`).
