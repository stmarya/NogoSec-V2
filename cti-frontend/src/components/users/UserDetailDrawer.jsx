
import React, { useEffect } from "react";
import ReactDOM from "react-dom";
import Badge from "../ui/Badge";
import { format } from "date-fns";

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

function PortalDrawer({ open, onClose, children }) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const node = document.getElementById("drawer-root") || document.body;

  if (!open) return null;

  return ReactDOM.createPortal(
    <>
      <div
        className="fixed inset-0 z-[1001] bg-black/25 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />
      <div className="fixed inset-y-0 right-0 z-[1002] w-full max-w-lg transform overflow-y-auto bg-white shadow-2xl transition-transform duration-300 dark:bg-gray-800 dark:text-gray-100">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          ✕
        </button>
        {children}
      </div>
    </>,
    node
  );
}

export default function UserDetailDrawer({ user, open, onClose }) {
  if (!user) return null;

  return (
    <PortalDrawer open={open} onClose={onClose}>
      <div className="p-6">
        <h2 className="text-xl font-bold mb-1">User Details</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          System ID: {user.id}
        </p>

        <div className="space-y-6">
          {/* Identity Section */}
          <section>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">
              Identity
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-gray-400">Username</label>
                <div className="font-medium text-lg">{user.username}</div>
              </div>
              <div>
                <label className="block text-xs text-gray-400">Email</label>
                <div className="text-gray-800 dark:text-gray-200">{user.email}</div>
              </div>
              <div>
                <label className="block text-xs text-gray-400">Full Name</label>
                <div className="text-gray-800 dark:text-gray-200">{user.name || "-"}</div>
              </div>
            </div>
          </section>

          <hr className="border-gray-100 dark:border-gray-700" />

          {/* Role & Status */}
          <section>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-3">
              Access Control
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-400 mb-1">Role</label>
                <Badge variant={user.role === 'admin' ? 'purple' : 'gray'}>
                   {user.role}
                </Badge>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Status</label>
                <Badge variant={user.is_active !== false ? 'success' : 'error'}>
                   {user.is_active !== false ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            </div>
             {user.is_superuser && (
                  <div className="mt-3">
                      <Badge variant="warning">Superuser</Badge>
                  </div>
              )}
          </section>

          <hr className="border-gray-100 dark:border-gray-700" />

          {/* Timestamps */}
          <section className="text-sm text-gray-500">
             <div className="flex justify-between py-1">
                 <span>Created At:</span>
                 <span className="font-mono">{user.created_at ? format(new Date(user.created_at), 'yyyy-MM-dd HH:mm') : '-'}</span>
             </div>
             <div className="flex justify-between py-1">
                 <span>Last Login:</span>
                 <span className="font-mono">{user.last_login ? format(new Date(user.last_login), 'yyyy-MM-dd HH:mm') : 'Never'}</span>
             </div>
          </section>
        </div>

        <div className="mt-8 pt-4 border-t dark:border-gray-700">
           <button
             onClick={onClose}
             className="w-full rounded-lg bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
           >
             Close
           </button>
        </div>
      </div>
    </PortalDrawer>
  );
}
