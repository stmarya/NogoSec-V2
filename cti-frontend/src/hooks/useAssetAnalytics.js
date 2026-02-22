import { useState, useEffect, useMemo } from 'react';
import api from '../services/api';

/**
 * Custom hook to manage Asset Analytics data fetching and state.
 * @param {Object} tableQuery - Current active filters from the table (search, env, etc.)
 * @param {number} dataVersion - A counter or hash that changes when the underlying data changes (e.g. total count)
 * @returns {Object} Analytics data including stats, topRiskAssets, vendors, and loading/error states.
 */
export function useAssetAnalytics(tableQuery, dataVersion) {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let mounted = true;
    
    async function fetchAnalytics() {
      setLoading(true);
      setError(null);
      try {
        // Pass current filters (tableQuery) to analytics so charts reflect the view
        const data = await api.assets.analytics(tableQuery);
        if (mounted) {
          setAnalytics(data);
        }
      } catch (err) {
        console.error("Failed to fetch analytics", err);
        if (mounted) {
          setError(err);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    fetchAnalytics();

    return () => {
      mounted = false;
    };
  }, [tableQuery, dataVersion]);

  // === Aggregated stats for quick summary ===
  const assetStats = useMemo(() => {
    if (analytics?.stats) {
      return {
        total: analytics.stats.total || 0,
        withVulns: analytics.stats.with_cves || 0,
        internetFacing: analytics.stats.internet_facing || 0,
        eol: analytics.stats.eol || 0,
      };
    }
    // Fallback/Loading state
    return {
      total: "-",
      withVulns: "-",
      internetFacing: "-",
      eol: "-",
    };
  }, [analytics]);

  // === Top Risk Assets (Global / Filtered) ===
  const topRiskAssets = useMemo(() => {
    if (analytics?.top_risk_assets) {
      return analytics.top_risk_assets.map((a) => ({
        id: a.id,
        name: a.name || "-",
        risk: a.risk_score,
        cveTotal: (a.cnt_critical || 0) + (a.cnt_high || 0) + (a.cnt_kev || 0),
        exposure: a.internet_facing ? "Internet" : "Internal",
        env: a.environment || "-",
        patch: a.patch_status || "-",
        cveStats: {
          critical: a.cnt_critical,
          high: a.cnt_high,
          kev: a.cnt_kev,
        },
      }));
    }
    return [];
  }, [analytics]);

  // === Vendor Donut Data ===
  const assetsVendorRows = useMemo(() => {
    if (analytics?.vendors) {
      return analytics.vendors.map((v) => ({
        vendor: v.name,
        total: v.value,
      }));
    }
    return [];
  }, [analytics]);

  return {
    analytics,
    loading,
    error,
    assetStats,
    topRiskAssets,
    assetsVendorRows,
  };
}
