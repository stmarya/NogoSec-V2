// src/pages/Reputation/sections/DomainDetailsPanel.jsx
import React from "react";
import { FaGlobe, FaCalendar, FaCertificate, FaShieldAlt } from "react-icons/fa";

export default function DomainDetailsPanel({ domainData }) {
  if (!domainData) return null;
  const {
    domain,
    registrar,
    registration_date,
    expiration_date,
    dns_records = {},
    reputation,
    blacklists = [],
    related_ips = [],
    ssl_certificate = {},
  } = domainData;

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
              <FaGlobe className={`text-${reputationColor}-600 dark:text-${reputationColor}-400`} />
            </div>
            <div>
              <div className="text-lg font-bold text-gray-900 dark:text-gray-100">{domain}</div>
              {registrar && (
                <div className="text-sm text-gray-600 dark:text-gray-400">{registrar}</div>
              )}
            </div>
          </div>
          <div className={`px-3 py-1.5 rounded-lg text-sm font-medium bg-${reputationColor}-100 dark:bg-${reputationColor}-900/30 text-${reputationColor}-700 dark:text-${reputationColor}-300 border border-${reputationColor}-200 dark:border-${reputationColor}-800`}>
            {reputation || "Unknown"}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* Registration Info */}
        <div className="grid md:grid-cols-2 gap-4">
          {registration_date && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                <FaCalendar className="text-xs" />
                Registration Date
              </div>
              <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
                {registration_date}
              </div>
            </div>
          )}
          {expiration_date && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                <FaCalendar className="text-xs" />
                Expiration Date
              </div>
              <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
                {expiration_date}
              </div>
            </div>
          )}
        </div>

        {/* DNS Records */}
        {Object.keys(dns_records).length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              DNS Records
            </div>
            <div className="space-y-2">
              {Object.entries(dns_records).map(([k, v]) => (
                <div key={k} className="flex items-start gap-3 px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase min-w-[60px]">
                    {k}:
                  </span>
                  <span className="text-sm text-gray-900 dark:text-gray-100 break-all">
                    {Array.isArray(v) ? v.join(", ") : v}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SSL Certificate */}
        {ssl_certificate?.issuer && (
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              <FaCertificate className="text-xs" />
              SSL Certificate
            </div>
            <div className="px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-900 dark:text-gray-100">{ssl_certificate.issuer}</span>
                <span className={`text-xs px-2 py-1 rounded ${ssl_certificate.valid ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300' : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300'}`}>
                  {ssl_certificate.valid ? "Valid" : "Invalid"}
                </span>
              </div>
            </div>
          </div>
        )}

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

        {/* Related IPs */}
        {related_ips.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Related IP Addresses
            </div>
            <div className="flex flex-wrap gap-2">
              {related_ips.map((ip) => (
                <span key={ip} className="px-3 py-1.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-lg text-sm font-mono">
                  {ip}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
