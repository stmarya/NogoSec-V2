// src/pages/Reputation/sections/HashDetailsTabs.jsx
import React, { useState } from "react";
import { 
  FaFingerprint, FaShieldAlt, FaCube, FaCode, 
  FaFileCode, FaCertificate, FaNetworkWired, FaInfoCircle,
  FaChevronDown, FaChevronUp, FaExclamationTriangle, FaCheckCircle
} from "react-icons/fa";

// Expandable Card Component
function ExpandableCard({ title, icon: Icon, badge, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-4 py-3 flex items-center justify-between bg-gray-50 dark:bg-gray-900/50 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        <div className="flex items-center gap-3">
          {Icon && <Icon className="text-blue-600 dark:text-blue-400" />}
          <span className="font-semibold text-gray-900 dark:text-gray-100">{title}</span>
          {badge && <span className="text-xs">{badge}</span>}
        </div>
        {open ? <FaChevronUp className="text-gray-500" /> : <FaChevronDown className="text-gray-500" />}
      </button>
      {open && <div className="p-4 bg-white dark:bg-gray-800">{children}</div>}
    </div>
  );
}

// Severity Badge Component
function SeverityBadge({ level }) {
  const configs = {
    critical: { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-700 dark:text-red-300', border: 'border-red-200 dark:border-red-800' },
    high: { bg: 'bg-orange-100 dark:bg-orange-900/30', text: 'text-orange-700 dark:text-orange-300', border: 'border-orange-200 dark:border-orange-800' },
    medium: { bg: 'bg-yellow-100 dark:bg-yellow-900/30', text: 'text-yellow-700 dark:text-yellow-300', border: 'border-yellow-200 dark:border-yellow-800' },
    low: { bg: 'bg-blue-100 dark:bg-blue-900/30', text: 'text-blue-700 dark:text-blue-300', border: 'border-blue-200 dark:border-blue-800' },
    malicious: { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-700 dark:text-red-300', border: 'border-red-200 dark:border-red-800' },
    suspicious: { bg: 'bg-orange-100 dark:bg-orange-900/30', text: 'text-orange-700 dark:text-orange-300', border: 'border-orange-200 dark:border-orange-800' },
    clean: { bg: 'bg-green-100 dark:bg-green-900/30', text: 'text-green-700 dark:text-green-300', border: 'border-green-200 dark:border-green-800' },
    undetected: { bg: 'bg-gray-100 dark:bg-gray-800', text: 'text-gray-600 dark:text-gray-400', border: 'border-gray-200 dark:border-gray-700' },
  };
  const cfg = configs[level?.toLowerCase()] || configs.undetected;
  return (
    <span className={`inline-flex px-2 py-1 rounded text-xs font-bold border ${cfg.bg} ${cfg.text} ${cfg.border}`}>
      {(level || 'unknown').toUpperCase()}
    </span>
  );
}

export default function HashDetailsTabs({
  rowsMetadata = [],
  extracted = {},
  strings = [],
  // Enriched data
  vtAttr = null,
  vtDetections = null,
  vtSandbox = null,
  vtSigma = null,
  vtYara = null,
  vtPEInfo = null,
  vtSignature = null,
  vtIDS = null,
  vtAdditional = null,
}) {
  const tabs = [
    { id: "overview", label: "Overview", icon: FaFingerprint },
    { id: "detections", label: "Detections", icon: FaShieldAlt, count: vtDetections?.total },
    { id: "sandbox", label: "Sandbox", icon: FaCube, count: vtSandbox?.length },
    { id: "sigma", label: "Sigma Rules", icon: FaCode, count: vtSigma?.rules?.length },
    { id: "yara", label: "YARA Rules", icon: FaFileCode, count: vtYara?.length },
    { id: "pe", label: "PE Info", icon: FaCertificate, hidden: !vtPEInfo },
    { id: "signature", label: "Signature", icon: FaCertificate, hidden: !vtSignature },
    { id: "ids", label: "IDS/IPS", icon: FaNetworkWired, count: vtIDS?.length },
    { id: "additional", label: "Additional", icon: FaInfoCircle },
    { id: "strings", label: "Strings", icon: FaFileCode },
  ].filter(t => !t.hidden);

  const [tab, setTab] = useState(tabs[0]?.id || "overview");

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Tab Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-4 py-3 bg-gray-50 dark:bg-gray-900 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap ${
                tab === t.id
                  ? "bg-blue-600 text-white"
                  : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
              }`}
            >
              {t.icon && <t.icon className="text-xs" />}
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                  tab === t.id ? 'bg-white/20' : 'bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300'
                }`}>
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      <div className="p-6 max-h-[600px] overflow-y-auto">
        {/* OVERVIEW TAB */}
        {tab === "overview" && (
          <div className="space-y-4">
            {/* File Hashes */}
            <div className="grid md:grid-cols-2 gap-3">
              {vtAttr?.sha256 && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">SHA256</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100 break-all font-mono">{vtAttr.sha256}</div>
                </div>
              )}
              {vtAttr?.sha1 && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">SHA1</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100 break-all font-mono">{vtAttr.sha1}</div>
                </div>
              )}
              {vtAttr?.md5 && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">MD5</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100 break-all font-mono">{vtAttr.md5}</div>
                </div>
              )}
            </div>

            {/* Basic Info */}
            <div className="grid md:grid-cols-3 gap-3">
              {vtAttr?.size && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Size</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr.size.toLocaleString()} bytes</div>
                </div>
              )}
              {vtAttr?.type_description && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Type</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr.type_description}</div>
                </div>
              )}
              {vtAttr?.meaningful_name && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Name</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr.meaningful_name}</div>
                </div>
              )}
            </div>

            {/* Tags */}
            {vtAdditional?.tags && vtAdditional.tags.length > 0 && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Tags</div>
                <div className="flex flex-wrap gap-2">
                  {vtAdditional.tags.map((tag, i) => (
                    <span key={i} className="px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-medium">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* DETECTIONS TAB */}
        {tab === "detections" && vtDetections && (
          <div className="space-y-4">
            {/* Stats Grid */}
            <div className="grid grid-cols-4 gap-3">
              <div className="border border-red-200 dark:border-red-800 rounded-lg p-4 bg-red-50 dark:bg-red-900/20">
                <div className="text-2xl font-bold text-red-700 dark:text-red-300">{vtDetections.malicious.length}</div>
                <div className="text-xs font-medium text-red-600 dark:text-red-400">Malicious</div>
              </div>
              <div className="border border-orange-200 dark:border-orange-800 rounded-lg p-4 bg-orange-50 dark:bg-orange-900/20">
                <div className="text-2xl font-bold text-orange-700 dark:text-orange-300">{vtDetections.suspicious.length}</div>
                <div className="text-xs font-medium text-orange-600 dark:text-orange-400">Suspicious</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-2xl font-bold text-gray-700 dark:text-gray-300">{vtDetections.undetected.length}</div>
                <div className="text-xs font-medium text-gray-600 dark:text-gray-400">Undetected</div>
              </div>
              <div className="border border-green-200 dark:border-green-800 rounded-lg p-4 bg-green-50 dark:bg-green-900/20">
                <div className="text-2xl font-bold text-green-700 dark:text-green-300">{vtDetections.harmless.length}</div>
                <div className="text-xs font-medium text-green-600 dark:text-green-400">Harmless</div>
              </div>
            </div>

            {/* Threat Classification */}
            {vtDetections.threatClassification && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Threat Classification</div>
                <div className="text-xs text-gray-600 dark:text-gray-400">
                  <strong>Suggested Label:</strong> {vtDetections.threatClassification.suggested_threat_label || 'N/A'}
                </div>
              </div>
            )}

            {/* Vendor Results */}
            <ExpandableCard title="Malicious Detections" badge={<SeverityBadge level="malicious" />} defaultOpen>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {vtDetections.malicious.map((v, i) => (
                  <div key={i} className="border border-red-200 dark:border-red-800 rounded p-3 bg-red-50 dark:bg-red-900/10">
                    <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{v.name}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">{v.result || 'Detected'}</div>
                  </div>
                ))}
              </div>
            </ExpandableCard>

            {vtDetections.suspicious.length > 0 && (
              <ExpandableCard title="Suspicious Detections" badge={<SeverityBadge level="suspicious" />}>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {vtDetections.suspicious.map((v, i) => (
                    <div key={i} className="border border-orange-200 dark:border-orange-800 rounded p-3 bg-orange-50 dark:bg-orange-900/10">
                      <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{v.name}</div>
                      <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">{v.result || 'Suspicious'}</div>
                    </div>
                  ))}
                </div>
              </ExpandableCard>
            )}
          </div>
        )}

        {/* SANDBOX TAB */}
        {tab === "sandbox" && vtSandbox && (
          <div className="space-y-3">
            {vtSandbox.map((s, i) => (
              <div key={i} className={`border rounded-lg p-4 ${
                s.category === 'malicious' 
                  ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10'
                  : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50'
              }`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="font-semibold text-gray-900 dark:text-gray-100">{s.name}</div>
                  <SeverityBadge level={s.category} />
                </div>
                {s.malwareNames && s.malwareNames.length > 0 && (
                  <div className="text-xs text-gray-600 dark:text-gray-400 mt-2">
                    <strong>Detected as:</strong> {s.malwareNames.join(', ')}
                  </div>
                )}
                {s.classifications && s.classifications.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {s.classifications.map((c, idx) => (
                      <span key={idx} className="px-2 py-0.5 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded text-xs">
                        {c}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* SIGMA TAB */}
        {tab === "sigma" && vtSigma && (
          <div className="space-y-4">
            {/* Stats */}
            <div className="grid grid-cols-4 gap-3">
              {['critical', 'high', 'medium', 'low'].map(level => (
                <div key={level} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xl font-bold text-gray-900 dark:text-gray-100">{vtSigma.stats[level] || 0}</div>
                  <div className="text-xs text-gray-600 dark:text-gray-400 uppercase">{level}</div>
                </div>
              ))}
            </div>

            {/* Rules */}
            <div className="space-y-3">
              {vtSigma.rules.map((r, i) => (
                <ExpandableCard key={i} title={r.title} badge={<SeverityBadge level={r.level} />}>
                  <div className="space-y-2 text-sm">
                    <div><strong>Description:</strong> {r.description}</div>
                    <div><strong>Author:</strong> {r.author}</div>
                    <div className="text-xs text-gray-500">Source: {r.source}</div>
                  </div>
                </ExpandableCard>
              ))}
            </div>
          </div>
        )}

        {/* YARA TAB */}
        {tab === "yara" && vtYara && (
          <div className="space-y-3">
            {vtYara.map((r, i) => (
              <div key={i} className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="font-semibold text-gray-900 dark:text-gray-100 mb-1">{r.ruleName}</div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-2">Ruleset: {r.rulesetName}</div>
                {r.description && <div className="text-sm text-gray-700 dark:text-gray-300 mb-2">{r.description}</div>}
                <div className="text-xs text-gray-500">Author: {r.author}</div>
                {r.source && (
                  <a href={r.source} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
                    {r.source}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}

        {/* PE INFO TAB */}
        {tab === "pe" && vtPEInfo && (
          <div className="space-y-4">
            {/* Basic PE Info */}
            <div className="grid md:grid-cols-2 gap-3">
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Imphash</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">{vtPEInfo.imphash}</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Entry Point</div>
                <div className="text-sm text-gray-900 dark:text-gray-100">{vtPEInfo.entryPoint}</div>
              </div>
            </div>

            {/* Sections */}
            {vtPEInfo.sections.length > 0 && (
              <ExpandableCard title="Sections" badge={<span className="text-xs text-gray-600">{vtPEInfo.sections.length} sections</span>}>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-100 dark:bg-gray-900">
                      <tr>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">Name</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">Virtual Size</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">Entropy</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 dark:text-gray-400">MD5</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vtPEInfo.sections.map((s, i) => (
                        <tr key={i} className="border-t border-gray-200 dark:border-gray-700">
                          <td className="px-3 py-2 font-mono">{s.name}</td>
                          <td className="px-3 py-2">{s.virtual_size}</td>
                          <td className="px-3 py-2">{s.entropy?.toFixed(2)}</td>
                          <td className="px-3 py-2 font-mono text-xs">{s.md5}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </ExpandableCard>
            )}

            {/* Imports */}
            {vtPEInfo.imports.length > 0 && (
              <ExpandableCard title="Imports" badge={<span className="text-xs text-gray-600">{vtPEInfo.imports.length} libraries</span>}>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {vtPEInfo.imports.map((lib, i) => (
                    <div key={i} className="border border-gray-200 dark:border-gray-700 rounded p-3">
                      <div className="font-semibold text-sm mb-1">{lib.library_name}</div>
                      <div className="text-xs text-gray-600 dark:text-gray-400">
                        {lib.imported_functions?.slice(0, 5).join(', ')}
                        {lib.imported_functions?.length > 5 && ` ... +${lib.imported_functions.length - 5} more`}
                      </div>
                    </div>
                  ))}
                </div>
              </ExpandableCard>
            )}
          </div>
        )}

        {/* SIGNATURE TAB */}
        {tab === "signature" && vtSignature && (
          <div className="space-y-3">
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
              <div className="grid md:grid-cols-2 gap-3">
                <div>
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Product</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtSignature.product}</div>
                </div>
                <div>
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Signing Date</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtSignature.signingDate}</div>
                </div>
                <div className="md:col-span-2">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Verification Status</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtSignature.verified}</div>
                </div>
              </div>
            </div>

            {vtSignature.signersDetails && vtSignature.signersDetails.length > 0 && (
              <ExpandableCard title="Certificate Chain">
                <div className="space-y-2">
                  {vtSignature.signersDetails.map((cert, i) => (
                    <div key={i} className="border border-gray-200 dark:border-gray-700 rounded p-3 text-xs">
                      <div className="font-semibold">{cert.name}</div>
                      <div className="text-gray-600 dark:text-gray-400 mt-1">
                        Valid: {cert.valid_from} - {cert.valid_to}
                      </div>
                    </div>
                  ))}
                </div>
              </ExpandableCard>
            )}
          </div>
        )}

        {/* IDS TAB */}
        {tab === "ids" && vtIDS && (
          <div className="space-y-3">
            {vtIDS.map((r, i) => (
              <div key={i} className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="flex items-center justify-between mb-2">
                  <div className="font-semibold text-gray-900 dark:text-gray-100">{r.category}</div>
                  <SeverityBadge level={r.severity} />
                </div>
                <div className="text-sm text-gray-700 dark:text-gray-300 mb-2">{r.message}</div>
                <div className="text-xs text-gray-500">Source: {r.source}</div>
              </div>
            ))}
          </div>
        )}

        {/* ADDITIONAL TAB */}
        {tab === "additional" && vtAdditional && (
          <div className="space-y-3">
            {vtAdditional.detectItEasy && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-sm font-semibold mb-2">DetectItEasy</div>
                <div className="text-xs">
                  <div><strong>File Type:</strong> {vtAdditional.detectItEasy.filetype}</div>
                  {vtAdditional.detectItEasy.values?.map((v, i) => (
                    <div key={i} className="mt-1">{v.name} {v.version && `v${v.version}`} ({v.type})</div>
                  ))}
                </div>
              </div>
            )}

            {vtAdditional.trid && vtAdditional.trid.length > 0 && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-sm font-semibold mb-2">TrID File Types</div>
                {vtAdditional.trid.map((t, i) => (
                  <div key={i} className="text-xs flex justify-between py-1">
                    <span>{t.file_type}</span>
                    <span className="font-semibold">{t.probability.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid md:grid-cols-2 gap-3">
              {vtAdditional.ssdeep && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">SSDEEP</div>
                  <div className="text-xs text-gray-900 dark:text-gray-100 font-mono break-all">{vtAdditional.ssdeep}</div>
                </div>
              )}
              {vtAdditional.reputation !== undefined && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Reputation</div>
                  <div className="text-sm text-gray-900 dark:text-gray-100">{vtAdditional.reputation}</div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STRINGS TAB */}
        {tab === "strings" && (
          <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-900 dark:bg-gray-950">
            {strings.length ? (
              <pre className="text-xs text-gray-300 whitespace-pre-wrap break-words font-mono">
                {strings.join("\n")}
              </pre>
            ) : (
              <div className="text-center py-4">
                <div className="text-sm font-medium text-gray-400">
                  No strings captured
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
