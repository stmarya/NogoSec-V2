// cti-frontend/src/components/assets/AddAssetModal.jsx
// FINAL — Refactor + Safe error handling via toUserMessage (no leak), submit state, better modal UX.

import React, { useCallback, useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom";
import AssetForm from "./AssetForm.jsx";
import api, { toUserMessage } from "../../services/api";

const IS_DEV = process.env.NODE_ENV !== "production";

function devError(...args) {
  if (IS_DEV) console.error(...args);
}

function ensureModalRoot() {
  let node = document.getElementById("modal-root");
  if (node) return node;
  node = document.createElement("div");
  node.id = "modal-root";
  document.body.appendChild(node);
  return node;
}

function useBodyScrollLock(lock) {
  useEffect(() => {
    if (!lock) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [lock]);
}

function PortalModal({ open, onClose, title, children, disableClose = false }) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !disableClose) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, disableClose]);

  if (!open) return null;

  const node = ensureModalRoot();

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (disableClose) return;
        if (e.target === e.currentTarget) onClose?.();
      }}
      aria-modal="true"
      role="dialog"
    >
      <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl dark:bg-gray-950 dark:border dark:border-gray-800">
        <div className="flex items-center justify-between border-b px-5 py-3 dark:border-gray-800">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {title}
          </h2>
          <button
            type="button"
            onClick={() => !disableClose && onClose?.()}
            disabled={disableClose}
            className="rounded-lg px-2 py-1 text-gray-500 hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed dark:text-gray-400 dark:hover:bg-gray-900"
            title={disableClose ? "Sedang menyimpan…" : "Close"}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="max-h-[80vh] overflow-auto p-5">{children}</div>
      </div>
    </div>,
    node,
  );
}

export default function AddAssetModal({
  open,
  onClose,
  initialValues = null,
  onSaved,
}) {
  const isEdit = Boolean(initialValues?.id);

  const [saving, setSaving] = useState(false);
  const [uiError, setUiError] = useState("");

  useEffect(() => {
    if (open) setUiError("");
  }, [open, isEdit]);

  const title = useMemo(() => (isEdit ? "Edit Asset" : "Add Asset"), [isEdit]);

  const handleSubmit = useCallback(
    async (payload) => {
      if (saving) return;

      setSaving(true);
      setUiError("");

      try {
        let asset;
        if (isEdit) {
          asset = await api.assets.update(initialValues, payload);
        } else {
          asset = await api.assets.create(payload);
        }

        const assetRef = {
          id:
            asset?.id ||
            asset?.asset_id ||
            asset?.data?.id ||
            initialValues?.id ||
            null,
          uuid:
            asset?.uuid ||
            asset?.asset_uuid ||
            asset?.data?.uuid ||
            initialValues?.uuid ||
            null,
        };

        // Refresh vulnerabilities — fail-soft
        let refresh = null;
        if (assetRef.id || assetRef.uuid) {
          try {
            refresh = await api.assets.refresh(assetRef);
          } catch (e) {
            devError("[AddAssetModal] refresh vulns failed:", e);
          }
        }

        onSaved?.(asset, refresh);
        onClose?.();
      } catch (err) {
        devError("[AddAssetModal] save failed:", err);
        setUiError(
          toUserMessage(err, "Gagal menyimpan asset. Silakan coba lagi."),
        );
      } finally {
        setSaving(false);
      }
    },
    [saving, isEdit, initialValues?.id, onSaved, onClose, initialValues],
  );

  return (
    <PortalModal
      open={open}
      onClose={() => {
        if (!saving) onClose?.();
      }}
      title={title}
      disableClose={saving}
    >
      {uiError ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          {uiError}
        </div>
      ) : null}

      <AssetForm
        mode={isEdit ? "edit" : "create"}
        initialValues={initialValues || {}}
        onSubmit={handleSubmit}
        onCancel={() => {
          if (!saving) onClose?.();
        }}
        submitting={saving} // kalau AssetForm belum pakai, aman (prop ignored)
      />
    </PortalModal>
  );
}
