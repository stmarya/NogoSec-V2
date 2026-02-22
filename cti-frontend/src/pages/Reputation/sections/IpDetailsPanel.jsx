// src/pages/Reputation/sections/IpDetailsPanel.jsx
import React from "react";
import { FaMapMarkerAlt, FaServer, FaShieldAlt } from "react-icons/fa";

export default function IpDetailsPanel({ ipData }) {
  if (!ipData) return null;
  const {
    ip,
    country,
    city,
    asn,
    detections = {},
    open_ports = [],
    reputation,
    blacklists = [],
    activity = [],
    related_threats = [],
  } = ipData;

  const reputationColor = 
    reputation === "malicious" ? "red" :
    reputation === "suspicious" ? "orange" : "green";

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg bg-${reputationColor}-100 dark:bg-${reputationColor}-900/30`}>
              <FaServer className={`text-${reputationColor}-600 dark:text-${reputationColor}-400`} />
            </div>
            <div>
              <div className="text-lg font-bold text-gray-900 dark:text-gray-100">{ip}</div>
              <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                <FaMapMarkerAlt className="text-xs" />
                {country} {city && `· ${city}`}
              </div>
            </div>
          </div>
          <div className={`px-3 py-1.5 rounded-lg text-sm font-medium bg-${reputationColor}-100 dark:bg-${reputationColor}-900/30 text-${reputationColor}-700 dark:text-${reputationColor}-300 border border-${reputationColor}-200 dark:border-${reputationColor}-800`}>
            {reputation || "Unknown"}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* ASN Info */}
        {asn && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              ASN Information
            </div>
            <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
              {asn}
            </div>
          </div>
        )}

        {/* Detections */}
        {Object.keys(detections).length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Detections
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(detections).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{k}</span>
                  <span className={`text-xs px-2 py-1 rounded ${v ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-400'}`}>
                    {v ? "Detected" : "Clean"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Open Ports */}
        <div>
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
            Open Ports
          </div>
          <div className="flex flex-wrap gap-2">
            {open_ports.length > 0 ? (
              open_ports.map((p) => (
                <span key={p} className="px-3 py-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg text-sm font-medium">
                  {p}
                </span>
              ))
            ) : (
              <span className="text-sm text-gray-500 dark:text-gray-400">No open ports detected</span>
            )}
          </div>
        </div>

        {/* Blacklists */}
        {blacklists.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2">
              <FaShieldAlt className="text-red-500" />
              <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">
                Blacklists
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {blacklists.map((b) => (
                <span key={b} className="px-3 py-1.5 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-lg text-sm font-medium border border-red-200 dark:border-red-800">
                  {b}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Related Threats */}
        {related_threats.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Related Threats
            </div>
            <div className="flex flex-wrap gap-2">
              {related_threats.map((t) => (
                <span key={t} className="px-3 py-1.5 bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 rounded-lg text-sm">
                  {t}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
