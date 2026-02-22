// src/pages/Logout.jsx
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useRBAC } from "../context/RBACContext";

import { apiLogout } from "../services/auth";

function clearCookie(name) {
  try {
    document.cookie = `${name}=; Max-Age=0; path=/; samesite=lax`;
    document.cookie = `${name}=; Max-Age=0; path=/; domain=${window.location.hostname}; samesite=lax`;
  } catch {}
}

export default function Logout() {
  const navigate = useNavigate();
  const { refreshRBAC } = useRBAC();
  useEffect(() => {
    // 1. Panggil server-side logout (async)
    // Kita wrap dalam async IIFE, tapi tidak masalah jika navigate jalan duluan
    // karena local token akan dihapus oleh apiLogout().
    // Namun idealnya kita tunggu sebentar atau fire-and-forget.
    const doLogout = async () => {
      try {
        await apiLogout();
      } catch {
        /* ignore */
      }
      
      // 2. Extra cleanup (just in case apiLogout missed something inside auth.js helpers)
      const keys = [
        "access_token",
        "token",
        "token_type",
        "authed_at",
        "expires_at",
      ];
      keys.forEach((k) => {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
      });
      ["access_token", "refresh_token", "session"].forEach(clearCookie);

      // 3. Reset RBAC context
      if (typeof window !== "undefined") {
        refreshRBAC();
      }

      // 4. Force Redirect ke Login
      navigate("/login", { replace: true });
    };

    doLogout();
  }, [navigate, refreshRBAC]);


  return null;
}
