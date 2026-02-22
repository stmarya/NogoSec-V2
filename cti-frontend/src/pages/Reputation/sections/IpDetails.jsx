// src/pages/Reputation/sections/IpDetails.jsx
import React from "react";
import Badge from "../../../components/common/Badge";
import { flagEmoji } from "../../../utils/geo";

export default function IpDetails({ ipDetails, res }) {
  if (!ipDetails) return null;
  const { detections = {}, ports = [] } = ipDetails;

  return (
    <div className="p-4 border-t rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700/40 bg-white dark:bg-gray-800">
      <div className="text-base font-semibold mb-2">IP Details</div>

      <div className="grid md:grid-cols-3 gap-4">
        <div className="border rounded-xl p-3">
          <div className="text-xs opacity-60">IP Address</div>
          <div className="font-semibold">{ipDetails.ip}</div>
        </div>
        <div className="border rounded-xl p-3">
          <div className="text-xs opacity-60">Status</div>
          <div className="font-semibold">
            {ports.length ? "Online (ports open)" : "Unknown"}
          </div>
        </div>
        <div className="border rounded-xl p-3">
          <div className="text-xs opacity-60">Country</div>
          <div className="font-semibold flex items-center gap-2">
            <span>{flagEmoji(ipDetails.cc)}</span>
            <span>{ipDetails.country || "-"}</span>
            <span className="text-xs opacity-60">{ipDetails.cc || ""}</span>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4 mt-3">
        <div className="border rounded-xl p-3">
          <div className="text-xs opacity-60 mb-2">Detection</div>
          <div className="flex flex-wrap gap-2">
            {[
              ["VPN", detections?.vpn],
              ["Proxy", detections?.proxy],
              ["TOR", detections?.tor],
              ["Hosting IP", detections?.hosting],
              ["Mobile IP", detections?.mobile],
              ["CDN IP", detections?.cdn],
              ["Real IP", detections?.real_ip],
            ].map(([k, v]) => (
              <Badge
                key={k}
                tone={v === true ? "bad" : v === false ? "good" : "default"}
              >
                {k}: {v === true ? "Yes" : v === false ? "No" : "-"}
              </Badge>
            ))}
          </div>
        </div>

        <div className="border rounded-xl p-3">
          <div className="text-xs opacity-60 mb-2">Current Open Ports</div>
          {ports.length ? (
            <div className="flex flex-wrap gap-2">
              {ports.map((p) => (
                <span
                  key={p}
                  className="text-xs px-2 py-0.5 rounded bg-neutral-100"
                >
                  {p}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-sm opacity-60">No data</div>
          )}
        </div>
      </div>
    </div>
  );
}
