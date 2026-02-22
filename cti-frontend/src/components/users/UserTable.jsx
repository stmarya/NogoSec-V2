import React from "react";
import Badge from "../ui/Badge";
import { 
    PencilSquareIcon, 
    TrashIcon, 
    EyeIcon 
} from "@heroicons/react/24/outline";

export default function UserTable({
  items = [],
  loading = false,
  loadingOverlay = false,
  page = 1,
  size = 10,
  total = 0,
  onPageChange,
  onSizeChange,
  onView,
  onEdit,
  onDelete,
}) {
  const totalPages = Math.max(1, Math.ceil((total || 0) / (size || 10)));
  const goto = (p) => {
    if (p < 1 || p > totalPages) return;
    onPageChange?.(p);
  };

  const showInitialSkeleton = loading && items.length === 0;

  return (
    <div
      className="relative overflow-hidden rounded-xl bg-white shadow-sm dark:bg-gray-800"
      role="region"
      aria-label="User Table"
    >
      {/* Loading Overlay */}
      {loadingOverlay && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/50 dark:bg-gray-900/50">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
        </div>
      )}

      {/* Pagination Controls */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="text-sm opacity-70">
          Showing <span className="font-medium">{items.length}</span> of{" "}
          <span className="font-medium">{total}</span>
        </div>
        <div className="flex items-center gap-2">
            <span className="text-sm opacity-70">Rows:</span>
          <select
            value={size}
            onChange={(e) => onSizeChange?.(Number(e.target.value))}
            className="rounded-md bg-gray-100 px-2 py-1 text-sm outline-none dark:bg-gray-700"
          >
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            <button
              onClick={() => goto(page - 1)}
              disabled={page <= 1}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-gray-100 hover:bg-gray-200 disabled:opacity-40 dark:bg-gray-700 dark:hover:bg-gray-600"
            >
              ◀
            </button>
            <span className="px-2 text-sm">{page} / {totalPages}</span>
            <button
              onClick={() => goto(page + 1)}
              disabled={page >= totalPages}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-gray-100 hover:bg-gray-200 disabled:opacity-40 dark:bg-gray-700 dark:hover:bg-gray-600"
            >
              ▶
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full text-sm text-left">
          <thead className="bg-gray-50 text-gray-700 dark:bg-gray-900/50 dark:text-gray-200">
            <tr>
              <th className="px-4 py-3 font-semibold">Username / Email</th>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {showInitialSkeleton ? (
               Array.from({ length: 5 }).map((_, i) => (
                 <tr key={i} className="animate-pulse">
                   <td className="px-4 py-4" colSpan={5}>
                     <div className="h-4 w-1/2 rounded bg-gray-200 dark:bg-gray-700" />
                   </td>
                 </tr>
               ))
            ) : items.length === 0 ? (
                <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-gray-500">
                        No users found.
                    </td>
                </tr>
            ) : (
                items.map((user) => (
                    <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                        <td className="px-4 py-3">
                            <div className="font-medium text-gray-900 dark:text-white">{user.username}</div>
                            <div className="text-xs text-gray-500">{user.email}</div>
                        </td>
                        <td className="px-4 py-3">{user.name || "-"}</td>
                        <td className="px-4 py-3">
                            <Badge variant={user.role === 'admin' ? 'purple' : 'gray'}>
                                {user.role || "viewer"}
                            </Badge>
                        </td>
                        <td className="px-4 py-3">
                            <Badge variant={user.is_active !== false ? 'success' : 'error'}>
                                {user.is_active !== false ? 'Active' : 'Inactive'}
                            </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                                <button
                                    onClick={() => onView?.(user)}
                                    className="p-1 text-gray-500 hover:text-blue-600"
                                    title="View"
                                >
                                    <EyeIcon className="h-4 w-4" />
                                </button>
                                <button
                                    onClick={() => onEdit?.(user)}
                                    className="p-1 text-gray-500 hover:text-green-600"
                                    title="Edit"
                                >
                                    <PencilSquareIcon className="h-4 w-4" />
                                </button>
                                <button
                                    onClick={() => onDelete?.(user)}
                                    className="p-1 text-gray-500 hover:text-red-600"
                                    title="Delete"
                                >
                                    <TrashIcon className="h-4 w-4" />
                                </button>
                            </div>
                        </td>
                    </tr>
                ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
