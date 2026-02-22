// src/components/QuickActionsModal.jsx
import React, { useEffect, useMemo, useState } from "react";
import api from "../../services/api";

export default function QuickActionsModal({ asset, onClose }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    // reset state ketika pindah asset
    setNote("");
    setMsg("");
    setBusy(false);
  }, [asset?.id]);

  const assetName = asset?.name || asset?.id || "Asset";
  const vendor = asset?.vendor || "-";
  const product = asset?.product || "-";
  const version = asset?.version || "-";

  const messageText = useMemo(() => {
    const noteLine = note ? `\nNote: ${note}` : "";
    return `[ASSET] ${assetName}\nVendor: ${vendor}\nProduct: ${product}\nVersion: ${version}${noteLine}`;
  }, [assetName, vendor, product, version, note]);

  if (!asset) return null;

  const run = async (fn, label) => {
    setBusy(true);
    setMsg("");
    try {
      await fn();
      setMsg(`${label} berhasil dikirim.`);
    } catch (e) {
      setMsg(`${label} gagal: ${e?.message || "unknown error"}`);
    } finally {
      setBusy(false);
    }
  };

  const createTicket = () =>
    run(
      () =>
        api.actions.createTicket(asset.id, {
          title: `Patch request for ${assetName}`,
          severity: "High",
          description:
            note || `Please patch ${vendor} ${product} ${version}`.trim(),
        }),
      "Create Ticket"
    );

  const requestPatch = () =>
    run(() => api.actions.requestPatch(asset.id, { note }), "Request Patch");

  const sendTelegram = () =>
    run(
      () =>
        api.actions.sendSummary("telegram", {
          message: messageText,
          asset_id: asset.id,
        }),
      "Telegram"
    );

  const sendWhatsapp = () =>
    run(
      () =>
        api.actions.sendSummary("whatsapp", {
          message: messageText,
          asset_id: asset.id,
        }),
      "WhatsApp"
    );

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="absolute inset-x-0 top-12 mx-auto w-[95%] md:w-[680px] rounded-2xl overflow-hidden shadow-2xl">
        <div className="bg-white dark:bg-gray-950 border dark:border-gray-800">
          <div className="p-4 border-b dark:border-gray-800 flex items-center justify-between">
            <h3 className="text-lg font-semibold">
              Quick Actions — {assetName}
            </h3>
            <button
              onClick={onClose}
              className="px-2 py-1 rounded-lg border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
            >
              Close
            </button>
          </div>

          <div className="p-4 space-y-3">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="Catatan (opsional)"
              className="w-full px-3 py-2 rounded-xl border dark:border-gray-700 bg-white dark:bg-gray-950"
            />

            <div className="flex flex-wrap gap-2">
              <button
                onClick={createTicket}
                disabled={busy}
                className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                Create Ticket
              </button>

              <button
                onClick={requestPatch}
                disabled={busy}
                className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                Request Patch
              </button>

              <button
                onClick={sendTelegram}
                disabled={busy}
                className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                Send Telegram
              </button>

              <button
                onClick={sendWhatsapp}
                disabled={busy}
                className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                Send WhatsApp
              </button>
            </div>

            {msg && (
              <div className="text-sm mt-1 p-2 rounded-lg bg-gray-50 dark:bg-gray-900 border dark:border-gray-800">
                {msg}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
