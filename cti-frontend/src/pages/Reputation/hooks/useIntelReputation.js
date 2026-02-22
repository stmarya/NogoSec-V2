import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  intelLookup,
  intelUpload,
  intelHistory,
  intelDiagnostics,
} from "../../../services/intel";

const detectType = (raw) => {
  const v = (raw || "").trim();
  if (!v) return "unknown";
  if (/^https?:\/\//i.test(v)) return "url";
  const ipv4 =
    /^(?:(?:25[0-5]|2[0-4]\d|1?\d{1,2})\.){3}(?:25[0-5]|2[0-4]\d|1?\d{1,2})$/;
  if (ipv4.test(v)) return "ip";
  const ipv6 =
    /^((?:[0-9A-F]{1,4}:){7}[0-9A-F]{1,4}|(?:[0-9A-F]{1,4}:){1,7}:|::1)$/i;
  if (ipv6.test(v)) return "ip";
  if (/^[A-F0-9]{64}$/i.test(v)) return "hash";
  if (/^[A-F0-9]{40}$/i.test(v)) return "hash";
  if (/^[A-F0-9]{32}$/i.test(v)) return "hash";
  const domain = /^(?!-)(?:[a-z0-9-]{1,63}\.)+[a-z]{2,}$/i;
  if (domain.test(v)) return "domain";
  return "unknown";
};

export default function useIntelReputation() {
  const [mode, setMode] = useState("lookup");
  const [value, setValue] = useState("");
  const [typ, setTyp] = useState("");
  const [file, setFile] = useState(null);

  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState(null);

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historySize, setHistorySize] = useState(20);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyKnownTotal, setHistoryKnownTotal] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const hasHistoryLoadedOnce = useRef(false);

  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [diag, setDiag] = useState(null);

  const [err, setErr] = useState("");
  const showError = useCallback(
    (msg) => setErr(String(msg || "Unknown error")),
    []
  );
  const clearError = useCallback(() => setErr(""), []);

  const guess = useMemo(() => detectType(value.trim()), [value]);
  const typeOptions = useMemo(
    () =>
      mode === "lookup"
        ? ["ip", "domain", "url", "hash"]
        : ["ip", "domain", "url", "hash", "file"],
    [mode]
  );

  const loadHistory = useCallback(
    async ({ page = historyPage, size = historySize } = {}) => {
      setLoadingHistory(true);
      try {
        const { items, total, knownTotal, hasMore } = await intelHistory({
          page,
          size,
        });
        setHistory(items || []);
        setHistoryTotal(Number.isFinite(total) ? total : 0);
        setHistoryKnownTotal(Boolean(knownTotal));
        setHistoryHasMore(Boolean(hasMore));
        hasHistoryLoadedOnce.current = true;
      } finally {
        setLoadingHistory(false);
      }
    },
    [historyPage, historySize]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingHistory(true);
      try {
        const { items, total, knownTotal, hasMore } = await intelHistory({
          page: historyPage,
          size: historySize,
        });
        if (!cancelled) {
          setHistory(items || []);
          setHistoryTotal(Number.isFinite(total) ? total : 0);
          setHistoryKnownTotal(Boolean(knownTotal));
          setHistoryHasMore(Boolean(hasMore));
          hasHistoryLoadedOnce.current = true;
        }
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [historyPage, historySize]);

  const lookup = useCallback(async () => {
    clearError();
    const t = typ || guess;
    if (!value.trim()) return;
    if (t === "unknown" || t === "file") {
      showError(
        "Masukkan IP, Domain, URL, atau Hash yang valid (bukan File) untuk Lookup."
      );
      return;
    }
    setLoading(true);
    try {
      const j = await intelLookup({ value: value.trim(), type: t });
      setRes(j);
      loadHistory();
    } catch (e) {
      if (e?.name !== "AbortError") showError(e?.message);
    } finally {
      setLoading(false);
    }
  }, [typ, guess, value, clearError, showError, loadHistory]);

  const upload = useCallback(async () => {
    clearError();
    if (!file) return;
    setLoading(true);
    try {
      const j = await intelUpload(file);
      setRes(j);
      setValue(j?.observable?.value || "");
      setTyp(j?.observable?.type || (j?.filemeta ? "file" : ""));
      loadHistory();
    } catch (e) {
      if (e?.name !== "AbortError") showError(e?.message);
    } finally {
      setLoading(false);
    }
  }, [file, clearError, showError, loadHistory]);

  const diagnostics = useCallback(async () => {
    clearError();
    setDiagLoading(true);
    try {
      const j = await intelDiagnostics();
      setDiag(j);
      setDiagOpen(true);
    } catch (e) {
      showError(e?.message);
    } finally {
      setDiagLoading(false);
    }
  }, [clearError, showError]);

  // derivations minimal
  const reportsSorted = useMemo(() => {
    const sevRank = { malicious: 3, suspicious: 2, clean: 1, unknown: 0 };
    const arr = [...(res?.reports || [])];
    return arr.sort((a, b) => {
      if ((a.ok === false) !== (b.ok === false)) return a.ok === false ? 1 : -1;
      const sa = sevRank[(a.verdict || "unknown").toLowerCase()] || 0;
      const sb = sevRank[(b.verdict || "unknown").toLowerCase()] || 0;
      if (sa !== sb) return sb - sa;
      return (b.score || 0) - (a.score || 0);
    });
  }, [res]);

  const vt = useMemo(
    () => (res?.reports || []).find((r) => r.provider === "virustotal"),
    [res]
  );
  const vtAttr = vt?.raw?.data?.attributes || null;
  const vtStats = useMemo(() => {
    const stats = vtAttr?.last_analysis_stats || null;
    if (!stats) return null;
    const tot =
      ["malicious", "suspicious", "undetected", "harmless"].reduce(
        (a, k) => a + (stats[k] || 0),
        0
      ) || 1;
    return {
      malware: (100 * (stats.malicious || 0)) / tot,
      suspicious: (100 * (stats.suspicious || 0)) / tot,
      clean: (100 * ((stats.undetected || 0) + (stats.harmless || 0))) / tot,
      threatLabel:
        vtAttr?.popular_threat_classification?.suggested_threat_label || null,
    };
  }, [vtAttr]);

  const aggStats = useMemo(() => {
    const reports = (res?.reports || []).filter((r) =>
      ["malicious", "suspicious", "clean"].includes(
        String(r.verdict || "").toLowerCase()
      )
    );
    const total = reports.length;
    if (!total) return null;
    let m = 0,
      s = 0,
      c = 0;
    for (const r of reports) {
      const v = String(r.verdict || "").toLowerCase();
      if (v === "malicious") m++;
      else if (v === "suspicious") s++;
      else if (v === "clean") c++;
    }
    return {
      malware: (100 * m) / total,
      suspicious: (100 * s) / total,
      clean: (100 * c) / total,
      considered: total,
      totalProviders: (res?.reports || []).length,
    };
  }, [res]);

  const ipDetails = useMemo(() => {
    return res?.observable?.type === "ip"
      ? {
          ...res?.ip_profile, // Spread all backend profile fields
          ip: res?.observable?.value,
          cc: res?.ip_profile?.country_code,
          ports: res?.ip_profile?.open_ports || [],
        }
      : null;
  }, [res]);

  const rowsMetadata = useMemo(() => {
    const out = [];
    if (vtAttr?.type_description) out.push(["Type", vtAttr.type_description]);
    if (vtAttr?.magic) out.push(["Magic", vtAttr.magic]);
    if (res?.static?.mime) out.push(["MIME", res.static.mime]);
    if (res?.static?.magic) out.push(["Magic (local)", res.static.magic]);
    return out;
  }, [vtAttr, res]);

  const extracted = useMemo(() => ({}), []);
  const strings = useMemo(
    () => (Array.isArray(res?.static?.strings) ? res.static.strings : []),
    [res]
  );

  // ============ ENRICHED VIRUSTOTAL DATA ============
  
  // Detection Results with vendor breakdown
  const vtDetections = useMemo(() => {
    if (!vtAttr?.last_analysis_results) return null;
    const results = vtAttr.last_analysis_results;
    const vendors = Object.entries(results).map(([name, data]) => ({
      name,
      category: data.category || 'undetected',
      result: data.result,
      engine: data.engine_name,
      version: data.engine_version,
      update: data.engine_update,
    }));
    
    // Group by category
    const malicious = vendors.filter(v => v.category === 'malicious');
    const suspicious = vendors.filter(v => v.category === 'suspicious');
    const undetected = vendors.filter(v => v.category === 'undetected');
    const harmless = vendors.filter(v => v.category === 'harmless');
    
    return {
      all: vendors,
      malicious,
      suspicious,
      undetected,
      harmless,
      total: vendors.length,
      threatClassification: vtAttr.popular_threat_classification,
    };
  }, [vtAttr]);

  // Sandbox Verdicts
  const vtSandbox = useMemo(() => {
    if (!vtAttr?.sandbox_verdicts) return null;
    return Object.entries(vtAttr.sandbox_verdicts).map(([name, data]) => ({
      name,
      category: data.category,
      classifications: data.malware_classification || [],
      malwareNames: data.malware_names || [],
      confidence: data.confidence,
    }));
  }, [vtAttr]);

  // Sigma Analysis
  const vtSigma = useMemo(() => {
    if (!vtAttr?.sigma_analysis_results) return null;
    const results = vtAttr.sigma_analysis_results;
    const stats = vtAttr.sigma_analysis_stats || {};
    
    return {
      stats,
      rules: results.map(r => ({
        level: r.rule_level,
        id: r.rule_id,
        title: r.rule_title,
        description: r.rule_description,
        author: r.rule_author,
        source: r.rule_source,
        matchContext: r.match_context || [],
      })),
    };
  }, [vtAttr]);

  // YARA Matches
  const vtYara = useMemo(() => {
    if (!vtAttr?.crowdsourced_yara_results) return null;
    return vtAttr.crowdsourced_yara_results.map(r => ({
      ruleName: r.rule_name,
      rulesetName: r.ruleset_name,
      description: r.description,
      author: r.author,
      source: r.source,
      matchInSubfile: r.match_in_subfile,
    }));
  }, [vtAttr]);

  // PE Info (Windows executable)
  const vtPEInfo = useMemo(() => {
    if (!vtAttr?.pe_info) return null;
    const pe = vtAttr.pe_info;
    return {
      imphash: pe.imphash,
      timestamp: pe.timestamp,
      machineType: pe.machine_type,
      entryPoint: pe.entry_point,
      sections: pe.sections || [],
      imports: pe.import_list || [],
      richHeader: pe.rich_pe_header_hash,
      compilerVersions: pe.compiler_product_versions || [],
      overlay: pe.overlay,
    };
  }, [vtAttr]);

  // Signature Info
  const vtSignature = useMemo(() => {
    if (!vtAttr?.signature_info) return null;
    const sig = vtAttr.signature_info;
    return {
      product: sig.product,
      description: sig.description,
      originalName: sig['original name'],
      internalName: sig['internal name'],
      copyright: sig.copyright,
      fileVersion: sig['file version'],
      signingDate: sig['signing date'],
      verified: sig.verified,
      signers: sig.signers,
      counterSigners: sig['counter signers'],
      signersDetails: sig.signers_details || [],
      x509: sig.x509 || [],
    };
  }, [vtAttr]);

  // IDS/IPS Results
  const vtIDS = useMemo(() => {
    if (!vtAttr?.crowdsourced_ids_results) return null;
    return vtAttr.crowdsourced_ids_results.map(r => ({
      category: r.rule_category,
      severity: r.alert_severity,
      message: r.rule_msg,
      raw: r.rule_raw,
      url: r.rule_url,
      source: r.rule_source,
      id: r.rule_id,
    }));
  }, [vtAttr]);

  // Additional Metadata
  const vtAdditional = useMemo(() => {
    if (!vtAttr) return null;
    return {
      detectItEasy: vtAttr.detectiteasy,
      trid: vtAttr.trid || [],
      ssdeep: vtAttr.ssdeep,
      tlsh: vtAttr.tlsh,
      authentihash: vtAttr.authentihash,
      vhash: vtAttr.vhash,
      reputation: vtAttr.reputation,
      filecondis: vtAttr.filecondis,
      tags: vtAttr.tags || [],
      names: vtAttr.names || [],
    };
  }, [vtAttr]);


  return {
    mode,
    setMode,
    value,
    setValue,
    typ,
    setTyp,
    file,
    setFile,
    loading,
    res,
    err,
    setErr,
    clearError,
    lookup,
    upload,
    diagnostics,
    history,
    loadingHistory,
    historyPage,
    setHistoryPage,
    historySize,
    setHistorySize,
    historyTotal,
    historyKnownTotal,
    historyHasMore,
    loadHistory,
    hasHistoryLoadedOnce,
    diagOpen,
    setDiagOpen,
    diagLoading,
    diag,
    guess,
    typeOptions,
    vtStats,
    aggStats,
    reportsSorted,
    ipDetails,
    rowsMetadata,
    extracted,
    strings,
    // Enriched VirusTotal data
    vt,
    vtAttr,
    vtDetections,
    vtSandbox,
    vtSigma,
    vtYara,
    vtPEInfo,
    vtSignature,
    vtIDS,
    vtAdditional,
  };
}
