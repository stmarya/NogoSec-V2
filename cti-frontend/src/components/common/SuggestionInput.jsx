import React, { useState, useEffect, useRef } from "react";

export default function SuggestionInput({ 
  label, 
  value, 
  onChange, 
  onSelect, // (item) => ...
  fetcher,  // async (query) => [{ label, key, ... }]
  placeholder,
  disabled
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapperRef = useRef(null);

  // Close on click outside
  useEffect(() => {
    const fn = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setShow(false);
      }
    };
    document.addEventListener("mousedown", fn);
    return () => document.removeEventListener("mousedown", fn);
  }, []);

  // Debounced fetch
  useEffect(() => {
    if (!show || disabled || !fetcher) return;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetcher(value);
        setSuggestions(res || []);
      } catch (e) {
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [value, show, fetcher, disabled]);

  return (
    <div className="relative mb-1" ref={wrapperRef}>
      {label && <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label}</label>}
      <input
        className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setShow(true);
        }}
        onFocus={() => setShow(true)}
        placeholder={placeholder}
        disabled={disabled}
      />
      
      {show && (suggestions.length > 0 || loading) && (
        <div className="absolute z-50 w-full mt-1 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-lg max-h-48 overflow-auto">
          {loading && <div className="p-2 text-xs text-gray-500">Loading...</div>}
          {!loading && suggestions.map((item, i) => (
            <button
              key={i}
              className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 dark:hover:bg-blue-900/20 text-gray-700 dark:text-gray-200"
              onClick={() => {
                onChange(item.label); // Update input text
                if (onSelect) onSelect(item);
                setShow(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
