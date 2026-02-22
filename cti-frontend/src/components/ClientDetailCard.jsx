import React from "react";
import Badge from "./Badge"; // komponen kecil untuk label severity

export default function ClientDetailCard({ client, assets }) {
  return (
    <div className="rounded-lg shadow-lg bg-white dark:bg-gray-800 p-4">
      <h3 className="font-semibold text-lg mb-2">
        {client} ({assets.length})
      </h3>
      <ul className="space-y-2 max-h-60 overflow-y-auto">
        {assets.map((a) => (
          <li key={a.name} className="flex justify-between items-center">
            <div>
              <p className="font-medium">
                {a.name}{" "}
                <span className="text-sm text-gray-500">v{a.version}</span>
              </p>
              <div className="flex space-x-2 mt-1">
                {a.cves.length > 0 ? (
                  a.cves.map((c) => (
                    <Badge key={c.id} severity={c.severity}>
                      {c.id}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-gray-400">No CVE</span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
