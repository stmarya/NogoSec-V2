// src/pages/Reputation/sections/IpDetailsTabs.jsx
import React, { useState } from "react";
import { 
  FaGlobe, FaShieldAlt, FaNetworkWired, FaFileAlt, FaServer, FaInfoCircle 
} from "react-icons/fa";

// Severity Badge Component
function SeverityBadge({ level }) {
  const configs = {
    malicious: { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-700 dark:text-red-300', border: 'border-red-200 dark:border-red-800' },
    suspicious: { bg: 'bg-orange-100 dark:bg-orange-900/30', text: 'text-orange-700 dark:text-orange-300', border: 'border-orange-200 dark:border-orange-800' },
    harmless: { bg: 'bg-green-100 dark:bg-green-900/30', text: 'text-green-700 dark:text-green-300', border: 'border-green-200 dark:border-green-800' },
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

export default function IpDetailsTabs({ vtAttr = null, ipDetails = null }) {
  const tabs = [
    { id: "overview", label: "Overview", icon: FaGlobe },
    { id: "profile", label: "Profile", icon: FaInfoCircle }, // New Profile Tab
    { id: "network", label: "Network Info", icon: FaNetworkWired },
    { id: "whois", label: "WHOIS", icon: FaFileAlt },
    { id: "rdap", label: "RDAP", icon: FaServer },
  ];

  const [tab, setTab] = useState(tabs[0]?.id || "overview");

  // Parse detection results
  const detections = vtAttr?.last_analysis_results ? 
    Object.entries(vtAttr.last_analysis_results).map(([name, data]) => ({
      name,
      category: data.category || 'undetected',
      result: data.result,
      method: data.method,
    })) : [];

  const malicious = detections.filter(d => d.category === 'malicious');
  const suspicious = detections.filter(d => d.category === 'suspicious');
  const harmless = detections.filter(d => d.category === 'harmless');
  const undetected = detections.filter(d => d.category === 'undetected');

  // Helper for boolean badges
  const BoolBadge = ({ label, val, invert=false }) => {
      if (val === undefined || val === null) return null;
      const isBad = invert ? !val : val;
      const color = isBad ? "bg-red-100 text-red-700 border-red-200" : "bg-green-100 text-green-700 border-green-200";
      return (
          <div className={`flex items-center justify-between p-2 rounded border ${color}`}>
              <span className="font-medium text-xs">{label}</span>
              <span className="font-bold text-xs">{val ? "YES" : "NO"}</span>
          </div>
      );
  };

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
            {/* IP Risk & Location - Prioritize ipDetails */}
            <div className="grid md:grid-cols-2 gap-3">
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Country</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 flex items-center gap-2">
                  <span className="text-2xl">{ipDetails?.country_code || vtAttr?.country === 'NL' ? '🇳🇱' : '🌍'}</span>
                  {ipDetails?.country || vtAttr?.country} 
                  {ipDetails?.region && <span className="text-gray-500">({ipDetails.region})</span>}
                </div>
              </div>
              
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Network / ASN</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">
                    {ipDetails?.asn || vtAttr?.asn} 
                    {ipDetails?.isp && <div className="text-xs text-gray-500 mt-1">{ipDetails.isp}</div>}
                </div>
              </div>

               {/* Fraud Score from IPQS */}
              {ipDetails?.score !== undefined && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Fraud / Risk Score</div>
                  <div className={`text-2xl font-bold ${ipDetails.score > 75 ? 'text-red-600' : (ipDetails.score > 50 ? 'text-orange-500' : 'text-green-600')}`}>
                    {ipDetails.score} <span className="text-sm text-gray-400 font-normal">/ 100</span>
                  </div>
                </div>
              )}
              
              {/* Fallback to VT Reputation if no fraud score or just to show */}
              {vtAttr?.reputation !== undefined && !ipDetails?.score && (
                <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                   <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">VT Reputation</div>
                   <div className={`text-2xl font-bold ${vtAttr.reputation < 0 ? 'text-red-600' : 'text-green-600'}`}>
                     {vtAttr.reputation}
                   </div>
                </div>
              )}

              {/* Threat Types Badges */}
              {(ipDetails?.threat_types?.length > 0) && (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                      <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Threat Indicators</div>
                      <div className="flex flex-wrap gap-2">
                          {ipDetails.threat_types.map(t => (
                              <span key={t} className="px-2 py-1 bg-red-100 text-red-700 border border-red-200 rounded text-xs font-bold uppercase">{t}</span>
                          ))}
                      </div>
                  </div>
              )}
            </div>

            {/* Quick Profile Indicators */}
            {ipDetails && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <BoolBadge label="VPN" val={ipDetails.vpn || ipDetails.active_vpn} />
                    <BoolBadge label="Proxy" val={ipDetails.proxy} />
                    <BoolBadge label="Tor" val={ipDetails.tor || ipDetails.active_tor} />
                    <BoolBadge label="Mobile" val={ipDetails.is_mobile} invert={true} />
                    <BoolBadge label="Crawler" val={ipDetails.is_crawler} invert={true} />
                    <BoolBadge label="Bot" val={ipDetails.bot_status || ipDetails.is_bot} />
                    <BoolBadge label="Recent Abuse" val={ipDetails.recent_abuse} />
                </div>
            )}
            
            {/* VT Stats (Existing) */}
            {vtAttr?.last_analysis_stats && (
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">VirusTotal Stats</div>
                <div className="grid grid-cols-4 gap-3">
                  <div className="text-center">
                    <div className="text-2xl font-bold text-red-600 dark:text-red-400">{vtAttr.last_analysis_stats.malicious}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400">Malicious</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">{vtAttr.last_analysis_stats.suspicious}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400">Suspicious</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-green-600 dark:text-green-400">{vtAttr.last_analysis_stats.harmless}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400">Harmless</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-gray-600 dark:text-gray-400">{vtAttr.last_analysis_stats.undetected}</div>
                    <div className="text-xs text-gray-600 dark:text-gray-400">Undetected</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PROFILE TAB (New Detailed Info) */}
        {tab === "profile" && ipDetails && (
            <div className="space-y-4">
                 <div className="grid md:grid-cols-2 gap-4">
                    <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                        <h3 className="text-sm font-bold mb-3 border-b pb-2">Location Data</h3>
                        <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-gray-500">Continent</span>
                                <span>{ipDetails.continent} ({ipDetails.continent_code})</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Country</span>
                                <span>{ipDetails.country} ({ipDetails.country_code || ipDetails.cc})</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Region</span>
                                <span>{ipDetails.region} ({ipDetails.region_code})</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">City</span>
                                <span>{ipDetails.city}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-gray-500">Coordinates</span>
                                <span className="font-mono text-xs">{ipDetails.latitude}, {ipDetails.longitude}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Timezone</span>
                                <span>{ipDetails.timezone}</span>
                            </div>
                        </div>
                    </div>

                    <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                        <h3 className="text-sm font-bold mb-3 border-b pb-2">Infrastructure & Risk</h3>
                         <div className="space-y-2 text-sm">
                            <div className="flex justify-between">
                                <span className="text-gray-500">ISP</span>
                                <span>{ipDetails.isp}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Organization</span>
                                <span>{ipDetails.organization}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">ASN</span>
                                <span>{ipDetails.asn}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Hostname</span>
                                <span className="font-mono text-xs break-all">{ipDetails.hostname || ipDetails.host}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Connection Type</span>
                                <span>{ipDetails.connection_type || "N/A"}</span>
                            </div>
                             <div className="flex justify-between">
                                <span className="text-gray-500">Abuse Velocity</span>
                                <span>{ipDetails.abuse_velocity || "N/A"}</span>
                            </div>
                        </div>
                    </div>
                </div>
                
                {/* JSON Dump for debugging if requested */}
                <details className="border border-gray-200 dark:border-gray-700 rounded-lg">
                    <summary className="px-4 py-2 bg-gray-50 dark:bg-gray-900/50 cursor-pointer text-xs font-mono">Raw Profile Data</summary>
                    <pre className="p-4 text-xs overflow-auto max-h-40">{JSON.stringify(ipDetails, null, 2)}</pre>
                </details>
            </div>
        )}

        {/* DETECTIONS TAB */}
        {tab === "detections" && (
          <div className="space-y-4">
            {/* Stats Grid */}
            <div className="grid grid-cols-4 gap-3">
              <div className="border border-red-200 dark:border-red-800 rounded-lg p-4 bg-red-50 dark:bg-red-900/20">
                <div className="text-2xl font-bold text-red-700 dark:text-red-300">{malicious.length}</div>
                <div className="text-xs font-medium text-red-600 dark:text-red-400">Malicious</div>
              </div>
              <div className="border border-orange-200 dark:border-orange-800 rounded-lg p-4 bg-orange-50 dark:bg-orange-900/20">
                <div className="text-2xl font-bold text-orange-700 dark:text-orange-300">{suspicious.length}</div>
                <div className="text-xs font-medium text-orange-600 dark:text-orange-400">Suspicious</div>
              </div>
              <div className="border border-green-200 dark:border-green-800 rounded-lg p-4 bg-green-50 dark:bg-green-900/20">
                <div className="text-2xl font-bold text-green-700 dark:text-green-300">{harmless.length}</div>
                <div className="text-xs font-medium text-green-600 dark:text-green-400">Harmless</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-2xl font-bold text-gray-700 dark:text-gray-300">{undetected.length}</div>
                <div className="text-xs font-medium text-gray-600 dark:text-gray-400">Undetected</div>
              </div>
            </div>

            {/* Malicious Detections */}
            {malicious.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2 flex items-center gap-2">
                  <SeverityBadge level="malicious" />
                  Malicious Detections ({malicious.length})
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {malicious.map((v, i) => (
                    <div key={i} className="border border-red-200 dark:border-red-800 rounded p-3 bg-red-50 dark:bg-red-900/10">
                      <div className="flex items-center justify-between">
                        <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{v.name}</div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{v.method}</span>
                      </div>
                      <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">{v.result || 'Detected'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Suspicious Detections */}
            {suspicious.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2 flex items-center gap-2">
                  <SeverityBadge level="suspicious" />
                  Suspicious Detections ({suspicious.length})
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {suspicious.map((v, i) => (
                    <div key={i} className="border border-orange-200 dark:border-orange-800 rounded p-3 bg-orange-50 dark:bg-orange-900/10">
                      <div className="flex items-center justify-between">
                        <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{v.name}</div>
                        <span className="text-xs text-gray-500 dark:text-gray-400">{v.method}</span>
                      </div>
                      <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">{v.result || 'Suspicious'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* All Vendors Summary */}
            <details className="border border-gray-200 dark:border-gray-700 rounded-lg">
              <summary className="px-4 py-3 bg-gray-50 dark:bg-gray-900/50 cursor-pointer font-semibold text-sm text-gray-900 dark:text-gray-100">
                All Vendors ({detections.length})
              </summary>
              <div className="p-4 space-y-2 max-h-96 overflow-y-auto">
                {detections.map((v, i) => (
                  <div key={i} className="flex items-center justify-between p-2 border border-gray-200 dark:border-gray-700 rounded">
                    <span className="text-sm text-gray-900 dark:text-gray-100">{v.name}</span>
                    <SeverityBadge level={v.category} />
                  </div>
                ))}
              </div>
            </details>
          </div>
        )}

        {/* NETWORK INFO TAB */}
        {tab === "network" && (
          <div className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Network Range</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">{vtAttr?.network || "N/A"}</div>
              </div>

              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">ASN</div>
                <div className="text-sm text-gray-900 dark:text-gray-100">AS{vtAttr?.asn || ipDetails?.asn?.replace("AS", "")}</div>
              </div>

              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50 md:col-span-2">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">AS Owner</div>
                <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr?.as_owner || ipDetails?.isp}</div>
              </div>

              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Country</div>
                <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr?.country || ipDetails?.country}</div>
              </div>
              
              {ipDetails?.timezone && (
                 <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Timezone</div>
                    <div className="text-sm text-gray-900 dark:text-gray-100">{ipDetails.timezone}</div>
                 </div>
              )}
              
              {ipDetails?.latitude && (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Coordinates</div>
                    <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">{ipDetails.latitude}, {ipDetails.longitude}</div>
                 </div>
              )}
            </div>
            
            {/* VT Specific Network Info */}
             {vtAttr && (
                <>
                {vtAttr.continent && (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Continent</div>
                    <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr.continent}</div>
                  </div>
                )}

                 {vtAttr.rdap?.cidr0_cidrs && vtAttr.rdap.cidr0_cidrs.length > 0 && (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">CIDR Blocks</div>
                    <div className="space-y-1">
                      {vtAttr.rdap.cidr0_cidrs.map((cidr, i) => (
                        <div key={i} className="text-sm text-gray-900 dark:text-gray-100 font-mono">
                          {cidr.v4prefix}/{cidr.length}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                </>
             )}
          </div>
        )}

        {/* WHOIS TAB */}
        {tab === "whois" && vtAttr?.whois && (
          <div className="space-y-4">
            {vtAttr.whois_date && (
              <div className="text-xs text-gray-500 dark:text-gray-400">
                Last Updated: {new Date(vtAttr.whois_date * 1000).toLocaleString()}
              </div>
            )}
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-900 dark:bg-gray-950">
              <pre className="text-xs text-gray-300 whitespace-pre-wrap break-words font-mono">
                {vtAttr.whois}
              </pre>
            </div>
          </div>
        )}

        {/* RDAP TAB */}
        {tab === "rdap" && vtAttr?.rdap && (
          <div className="space-y-4">
            {/* Basic RDAP Info */}
            <div className="grid md:grid-cols-2 gap-3">
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Handle</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">{vtAttr.rdap.handle}</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Type</div>
                <div className="text-sm text-gray-900 dark:text-gray-100">{vtAttr.rdap.type}</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Start Address</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">{vtAttr.rdap.start_address}</div>
              </div>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 bg-gray-50 dark:bg-gray-900/50">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">End Address</div>
                <div className="text-sm text-gray-900 dark:text-gray-100 font-mono">{vtAttr.rdap.end_address}</div>
              </div>
            </div>

            {/* Entities */}
            {vtAttr.rdap.entities && vtAttr.rdap.entities.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Entities</div>
                <div className="space-y-2">
                  {vtAttr.rdap.entities.map((entity, i) => (
                    <div key={i} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 bg-gray-50 dark:bg-gray-900/50">
                      <div className="font-semibold text-sm text-gray-900 dark:text-gray-100">{entity.handle}</div>
                      <div className="text-xs text-gray-600 dark:text-gray-400 mt-1">
                        Roles: {entity.roles?.join(', ')}
                      </div>
                      {entity.vcard_array && entity.vcard_array.find(v => v.name === 'fn') && (
                        <div className="text-xs text-gray-600 dark:text-gray-400">
                          {entity.vcard_array.find(v => v.name === 'fn').values[0]}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Events */}
            {vtAttr.rdap.events && vtAttr.rdap.events.length > 0 && (
              <div>
                <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">Events</div>
                <div className="space-y-1">
                  {vtAttr.rdap.events.map((event, i) => (
                    <div key={i} className="flex justify-between text-sm p-2 border border-gray-200 dark:border-gray-700 rounded">
                      <span className="text-gray-900 dark:text-gray-100 capitalize">{event.event_action.replace('_', ' ')}</span>
                      <span className="text-gray-600 dark:text-gray-400">{new Date(event.event_date).toLocaleDateString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
