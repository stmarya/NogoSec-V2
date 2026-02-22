// src/components/DeviceTable.jsx
import React, { useState } from "react";
import { ResponsiveContainer, LineChart, Line } from "recharts";

const deviceData = [
  {
    health: "Good",
    name: "EAST-VMX",
    machineType: "Nexus 7004",
    vendor: "Meraki Networks",
    responseTime: [20, 22, 19, 25, 21, 23, 20],
    packetLoss: 4,
  },
  {
    health: "Moderate",
    name: "DEN-2960",
    machineType: "Catalyst 37xx Stack",
    vendor: "Cisco",
    responseTime: [30, 28, 32, 35, 31, 33, 30],
    packetLoss: 7,
  },
  {
    health: "Bad",
    name: "EAST-3850",
    machineType: "Meraki MX64",
    vendor: "Velocloud Networks",
    responseTime: [40, 45, 42, 50, 43, 48, 44],
    packetLoss: 9,
  },
  {
    health: "Good",
    name: "WEST-RPI",
    machineType: "Colubris MSM765",
    vendor: "Palo Alto Networks",
    responseTime: [25, 27, 24, 28, 26, 29, 25],
    packetLoss: 5,
  },
];

export default function DeviceTable() {
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 3;

  const filteredData = deviceData.filter((device) =>
    device.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalPages = Math.ceil(filteredData.length / itemsPerPage);
  const paginatedData = filteredData.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  return (
    <div className="bg-white dark:bg-gray-800 p-6 rounded shadow-md text-gray-900 dark:text-gray-200 transition-colors duration-300">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-xl font-semibold">Network Device</h3>
        <input
          type="text"
          placeholder="Search by name..."
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value);
            setCurrentPage(1);
          }}
          className="bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-gray-200 px-3 py-1 rounded"
        />
      </div>
      <div className="overflow-x-auto w-full">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-white dark:bg-gray-800">
            <tr className="border-b border-gray-300 dark:border-gray-700">
              <th className="p-2">Health</th>
              <th className="p-2">Name</th>
              <th className="p-2">Machine Type</th>
              <th className="p-2">Vendor</th>
              <th className="p-2 min-w-[150px]">Response Time</th>
              <th className="p-2 text-right">Packet Loss</th>
              <th className="p-2 min-w-[120px] text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {paginatedData.map((device, index) => (
              <tr
                key={index}
                className="border-b border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <td className="p-2">
                  <span
                    className={`px-2 py-0.5 rounded font-semibold text-xs ${
                      device.health === "Good"
                        ? "bg-green-600 text-green-100"
                        : device.health === "Moderate"
                        ? "bg-yellow-500 text-yellow-100"
                        : "bg-red-600 text-red-100"
                    }`}
                  >
                    {device.health}
                  </span>
                </td>
                <td className="p-2">{device.name}</td>
                <td className="p-2">{device.machineType}</td>
                <td className="p-2">{device.vendor}</td>
                <td className="p-2 w-40 min-w-[150px]">
                  <ResponsiveContainer width="100%" height={40}>
                    <LineChart
                      data={device.responseTime.map((v, i) => ({
                        index: i,
                        value: v,
                      }))}
                    >
                      <Line
                        type="monotone"
                        dataKey="value"
                        stroke="#38bdf8"
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </td>
                <td className="p-2 text-right">
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded h-2">
                    <div
                      className="bg-red-500 h-2 rounded"
                      style={{ width: `${device.packetLoss}%` }}
                    ></div>
                  </div>
                  <span className="text-xs ml-2">{device.packetLoss}%</span>
                </td>
                <td className="p-2 flex gap-2 min-w-[120px] justify-end">
                  <button
                    className="h-8 px-2 bg-blue-500 text-white rounded text-xs hover:bg-blue-600 transition-colors"
                    onClick={() => alert(`View ${device.name}`)}
                  >
                    View
                  </button>
                  <button
                    className="h-8 px-2 bg-yellow-500 text-white rounded text-xs hover:bg-yellow-600 transition-colors"
                    onClick={() => alert(`Edit ${device.name}`)}
                  >
                    Edit
                  </button>
                  <button
                    className="h-8 px-2 bg-red-500 text-white rounded text-xs hover:bg-red-600 transition-colors"
                    onClick={() => alert(`Delete ${device.name}`)}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Pagination */}
      <div className="flex justify-center items-center gap-4 mt-4">
        <button
          onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
          disabled={currentPage === 1}
          className="px-3 py-1 bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-gray-200 rounded disabled:opacity-50"
        >
          Previous
        </button>
        <span>
          Page {currentPage} of {totalPages}
        </span>
        <button
          onClick={() =>
            setCurrentPage((prev) => Math.min(prev + 1, totalPages))
          }
          disabled={currentPage === totalPages}
          className="px-3 py-1 bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-gray-200 rounded disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}
