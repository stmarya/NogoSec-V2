import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ServerIcon,
  CpuChipIcon,
  ArrowLeftIcon,
  GlobeAltIcon,
  CubeIcon,
} from "@heroicons/react/24/outline";
import { agentService } from "../services/agent";
import AgentSoftwareTable from "../components/AgentSoftwareTable";

export default function AgentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [agent, setAgent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchAgent = async () => {
      try {
        setLoading(true);
        const data = await agentService.getById(id);
        setAgent(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchAgent();
  }, [id]);

  if (loading)
    return (
      <div className="p-8 text-center text-gray-500">Loading details...</div>
    );
  if (error)
    return <div className="p-8 text-center text-red-500">Error: {error}</div>;
  if (!agent)
    return <div className="p-8 text-center text-gray-500">Agent not found</div>;

  const metadata = agent.metadata || {};
  const inventory = agent.recent_inventory || [];

  // Find latest full_scan
  const fullScan = inventory.find(
    (i) => i.inventory_type === "full_scan",
  )?.data;
  const softwareList = fullScan?.software?.items || [];
  const softwareTotal =
    Number(fullScan?.software?.total_count) || softwareList.length;
  const hardware = fullScan?.hardware || {};
  const network = fullScan?.network || {};

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-20">
      {/* Header */}
      <div className="flex items-center gap-4">
        <button
          onClick={() => navigate("/agents")}
          className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors"
        >
          <ArrowLeftIcon className="w-5 h-5 text-gray-500" />
        </button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <ServerIcon className="w-8 h-8 text-blue-600" />
            {agent.hostname}
          </h1>
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span
              className={`w-2 h-2 rounded-full ${agent.status === "active" ? "bg-green-500" : "bg-gray-400"}`}
            ></span>
            {agent.status.toUpperCase()}
            <span>•</span>
            <span>ID: {agent.agent_id}</span>
          </div>
        </div>
      </div>

      {/* Overview Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* System Info */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-6">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <CpuChipIcon className="w-5 h-5 text-purple-500" />
            System Information
          </h2>
          <div className="space-y-3">
            <InfoRow
              label="OS"
              value={`${agent.os_type} ${agent.os_version}`}
            />
            <InfoRow label="Platform" value={agent.platform} />
            <InfoRow label="Agent Version" value={`v${agent.agent_version}`} />
            <InfoRow label="IP Address" value={agent.ip_address} />
            <InfoRow
              label="Last Seen"
              value={
                agent.last_seen
                  ? new Date(agent.last_seen).toLocaleString()
                  : "Never"
              }
            />
          </div>
        </div>

        {/* Hardware Specs (Summary) */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-6">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <CubeIcon className="w-5 h-5 text-orange-500" />
            Hardware Summary
          </h2>
          <div className="space-y-3">
            <InfoRow
              label="CPU Model"
              value={hardware.cpu_model || metadata.cpu_model || "-"}
            />
            <InfoRow
              label="CPU Cores"
              value={hardware.cpu_cores || metadata.cpu_cores || "-"}
            />
            <InfoRow
              label="Total RAM"
              value={
                hardware.memory?.total_gb
                  ? `${hardware.memory.total_gb} GB`
                  : metadata.total_memory_gb
                    ? `${metadata.total_memory_gb} GB`
                    : "-"
              }
            />
            <InfoRow
              label="Hostname Source"
              value={metadata.hostname_source || "-"}
            />
          </div>
        </div>
      </div>

      {/* Detailed Hardware & Network */}
      {fullScan && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-6">
            <h2 className="text-lg font-semibold mb-4">Disk Usage</h2>
            <div className="space-y-4">
              {hardware.disks?.map((d, i) => (
                <div key={i} className="text-sm">
                  <div className="flex justify-between mb-1">
                    <span className="font-medium">
                      {d.mountpoint || d.device}
                    </span>
                    <span className="text-gray-500">
                      {d.used_gb} / {d.total_gb} GB
                    </span>
                  </div>
                  <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500"
                      style={{ width: `${d.percent_used}%` }}
                    />
                  </div>
                </div>
              ))}
              {(!hardware.disks || hardware.disks.length === 0) && (
                <p className="text-gray-500 text-sm">No disk info available.</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-6">
            <h2 className="text-lg font-semibold mb-4">Network Interfaces</h2>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {Object.entries(network).map(([name, cachedAddrs], i) => (
                <div
                  key={i}
                  className="border-b border-gray-100 dark:border-gray-800 pb-2 last:border-0"
                >
                  <div className="font-medium text-sm text-gray-800 dark:text-gray-200">
                    {name}
                  </div>
                  <div className="text-xs text-gray-500">
                    {cachedAddrs.map((a, j) => (
                      <div key={j}>
                        {a.family === "2"
                          ? "IPv4"
                          : a.family === "23"
                            ? "IPv6"
                            : "Other"}
                        : {a.address}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              {Object.keys(network).length === 0 && (
                <p className="text-gray-500 text-sm">
                  No network info available.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Software Inventory Table */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-200 dark:border-gray-800 p-6">
        <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
          <GlobeAltIcon className="w-5 h-5 text-blue-500" />
          Installed Software
          <span className="text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 px-2 py-0.5 rounded-full ml-2">
            {softwareTotal} items
          </span>
        </h2>

        {softwareList.length > 0 ? (
          <AgentSoftwareTable items={softwareList} />
        ) : (
          <div className="text-center py-8 text-gray-500">
            {fullScan
              ? "No software found in latest scan."
              : "No inventory data available yet."}
          </div>
        )}
      </div>
    </div>
  );
}

function InfoRow({ label, value }) {
  return (
    <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2 last:border-0">
      <span className="text-gray-500 text-sm">{label}</span>
      <span
        className="text-gray-900 dark:text-gray-200 font-medium text-sm truncate max-w-[200px]"
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
