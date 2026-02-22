import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import UserForm from "./UserForm.jsx";
import { users } from "../../services/users";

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

function PortalModal({ open, onClose, title, children }) {
  useBodyScrollLock(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const node =
    document.getElementById("modal-root") ||
    (() => {
      const el = document.createElement("div");
      el.id = "modal-root";
      document.body.appendChild(el);
      return el;
    })();

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      aria-modal="true"
      role="dialog"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl dark:bg-gray-800 dark:text-white">
        <div className="flex items-center justify-between border-b px-5 py-3 dark:border-gray-700">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            ✕
          </button>
        </div>
        <div className="max-h-[80vh] overflow-auto p-5">{children}</div>
      </div>
    </div>,
    node
  );
}

export default function AddUserModal({
  open,
  onClose,
  initialValues = null,
  onSuccess,
}) {
  const isEdit = Boolean(initialValues?.id);

  const handleSubmit = async (payload) => {
    try {
      if (isEdit) {
        await users.update(initialValues.id, payload);
      } else {
        await users.create(payload);
      }
      onSuccess?.();
      onClose?.();
    } catch (err) {
      console.error(err);
      alert(err?.message || "Failed to save user");
    }
  };

  return (
    <PortalModal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit User" : "Add New User"}
    >
      <UserForm
        mode={isEdit ? "edit" : "create"}
        initialValues={initialValues || {}}
        onSubmit={handleSubmit}
        onCancel={onClose}
      />
    </PortalModal>
  );
}
