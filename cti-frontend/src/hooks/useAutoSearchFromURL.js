// src/hooks/useAutoSearchFromURL.js
import { useEffect } from "react";
import { useLocation } from "react-router-dom";

export default function useAutoSearchFromURL(runSearch, opts = {}) {
  const { once = true } = opts;
  const { search } = useLocation();

  // helper ambil param dari URL
  const get = (key) => new URLSearchParams(search).get(key) || "";

  useEffect(() => {
    const q = get("q");
    const auto = get("auto");
    if (auto === "1" && q) {
      runSearch(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, once]); // panggil lagi jika URL berubah

  // expose nilai q jika perlu sync ke input
  return {
    q: new URLSearchParams(search).get("q") || "",
    auto: new URLSearchParams(search).get("auto") === "1",
  };
}
