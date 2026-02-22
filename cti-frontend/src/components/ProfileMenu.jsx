// cti-frontend/src/components/ProfileMenu.jsx
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ProfileSettingsModal from "./ProfileSettingsModal";
import { logout } from "../services/auth";
import { useRBAC } from "../context/RBACContext";

function initials(nameOrEmail = "") {
  const s = (nameOrEmail || "").trim();
  if (!s) return "U";
  const parts = s.includes(" ")
    ? s.split(" ").filter(Boolean)
    : [s.split("@")[0]];
  const a = (parts[0] || "U")[0];
  const b = (parts[1] || "")[0] || "";
  return (a + b).toUpperCase();
}

export default function ProfileMenu({ className = "" }) {
  const nav = useNavigate();
  const { rbac } = useRBAC(); // ✅ Gunakan single source of truth

  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("account");
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  // Ambil data user dari context (aman, sudah handle refresh token dll)
  const user = rbac?.user || {};
  const displayName = user.name || user.email || "Account";
  const displayEmail = user.email || "";

  // close when clicking outside
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (
        !menuRef.current ||
        menuRef.current.contains(e.target) ||
        btnRef.current?.contains(e.target)
      )
        return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const openSettings = (tab = "account") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setOpen(false);
  };

  return (
    <>
      {/* Avatar button */}
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        title={displayEmail || displayName}
        className={
          "inline-flex h-9 w-9 items-center justify-center rounded-full bg-gray-200 dark:bg-gray-700 text-sm font-semibold " +
          className
        }
      >
        {initials(displayName)}
      </button>

      {/* Popover */}
      {open && (
        <div
          ref={menuRef}
          className="absolute right-2 top-12 z-50 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-xl"
        >
          <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800">
            <div className="text-sm font-semibold truncate">{displayName}</div>
            {displayEmail && (
              <div className="text-xs opacity-70 truncate">{displayEmail}</div>
            )}
          </div>

          <div className="py-1">
            <Item onClick={() => openSettings("account")}>Profile</Item>
            <Item onClick={() => nav("/requests")}>Requests</Item>
            <Item onClick={() => nav("/activities")}>Activities</Item>
            <Item onClick={() => openSettings("account")}>Contact details</Item>
            <Sep />
            <Item onClick={() => openSettings("tenants")}>Tenants & Roles</Item>
            <Item onClick={() => openSettings("notifications")}>
              Notification settings
            </Item>
            <Sep />
            <Item
              danger
              onClick={async () => {
                try {
                  await logout();
                } catch {}
                window.location.replace("/login");
              }}
            >
              Sign out
            </Item>
          </div>
        </div>
      )}

      {/* Settings modal */}
      <ProfileSettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

function Item({ children, onClick, danger = false }) {
  return (
    <button
      onClick={onClick}
      className={
        "w-full text-left px-4 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800 " +
        (danger ? "text-red-600" : "text-gray-800 dark:text-gray-100")
      }
    >
      {children}
    </button>
  );
}
function Sep() {
  return <div className="my-1 h-px bg-gray-100 dark:bg-gray-800" />;
}
