// cti-frontend/src/components/assets/AssetForm.jsx
// FINAL — strict combobox selection, supports submitting, safe errors via toUserMessage, edit prefill.

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import api, { toUserMessage } from "../../services/api";
import { getAllProducts, normalizeProduct } from "../../services/eolService";

// util kecil
const cls = (...xs) => xs.filter(Boolean).join(" ");
const IS_DEV = process.env.NODE_ENV !== "production";

function devError(...args) {
  if (IS_DEV) console.error(...args);
}

function useDebounced(val, delay = 300) {
  const [v, setV] = useState(val);
  useEffect(() => {
    const t = setTimeout(() => setV(val), delay);
    return () => clearTimeout(t);
  }, [val, delay]);
  return v;
}

function Dropdown({
  open,
  items,
  onSelect,
  highlightIndex,
  setHighlightIndex,
  maxHeight = 240,
  disabled = false,
}) {
  if (!open || disabled) return null;

  if (!items?.length) {
    return (
      <div className="absolute z-20 mt-1 w-full rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-500 shadow-lg dark:border-gray-800 dark:bg-gray-950 dark:text-gray-400">
        No suggestions
      </div>
    );
  }

  return (
    <div
      className="absolute z-20 mt-1 w-full overflow-auto rounded-xl border border-gray-200 bg-white shadow-lg dark:border-gray-800 dark:bg-gray-950"
      style={{ maxHeight }}
      role="listbox"
    >
      {items.map((it, i) => (
        <button
          key={`${it.key ?? it.label}-${i}`}
          type="button"
          className={cls(
            "block w-full text-left px-3 py-2 text-sm transition",
            i === highlightIndex
              ? "bg-gray-100 dark:bg-gray-900"
              : "bg-white hover:bg-gray-50 dark:bg-gray-950 dark:hover:bg-gray-900"
          )}
          onMouseEnter={() => setHighlightIndex(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            onSelect(it);
          }}
          role="option"
          aria-selected={i === highlightIndex}
        >
          <div className="font-medium text-gray-900 dark:text-gray-100">
            {it.label}
          </div>
          {it.sub && (
            <div className="text-[12px] text-gray-500 dark:text-gray-400">
              {it.sub}
            </div>
          )}
        </button>
      ))}
    </div>
  );
}

function Combobox({
  label,
  placeholder,
  value,
  setValue,
  selected,
  setSelected,
  fetchItems,
  disabled = false,
  required = false,
  help,
  error,
  onAfterSelect,
  autoFocus = false,
  submitting = false,
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hi, setHi] = useState(-1);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const q = useDebounced(value, 300);

  // Fetch on focus even with empty query
  useEffect(() => {
    let active = true;

    if (!fetchItems || disabled || submitting) {
      setItems([]);
      setLoading(false);
      return;
    }

    // Fetch when opened OR when query changes (and has been opened at least once)
    const shouldFetch = open || (hasLoadedOnce && q);
    
    if (!shouldFetch) {
      return;
    }

    setLoading(true);
    fetchItems(q || "")
      .then((arr) => {
        if (active) {
          setItems(arr || []);
          if (open) setHasLoadedOnce(true);
        }
      })
      .catch((e) => {
        devError("[Combobox] fetchItems failed:", e);
        if (active) setItems([]);
      })
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [q, fetchItems, disabled, submitting, open, hasLoadedOnce]);

  useEffect(() => {
    if (!open) setHi(-1);
  }, [open]);

  const onKey = (e) => {
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHi((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      if (hi >= 0 && hi < items.length) {
        e.preventDefault();
        const it = items[hi];
        setSelected?.(it);
        setValue?.(it.label);
        setOpen(false);
        onAfterSelect?.(it);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const effectivePlaceholder =
    selected?.label && !value ? selected.label : placeholder;

  return (
    <div className="mb-4">
      <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </label>

      <div className="relative">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSelected?.(null);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKey}
          disabled={disabled || submitting}
          placeholder={effectivePlaceholder}
          className={cls(
            "w-full rounded-xl border px-3 py-2 outline-none",
            "dark:bg-gray-950 dark:text-gray-100",
            disabled || submitting
              ? "bg-gray-100 text-gray-500 dark:bg-gray-900"
              : "bg-white",
            error
              ? "border-red-400"
              : "border-gray-300 focus:ring-2 ring-blue-200 dark:border-gray-800 dark:focus:ring-gray-700"
          )}
          autoFocus={autoFocus}
        />

        {loading && (
          <div className="pointer-events-none absolute right-3 top-2.5 text-xs text-gray-400">
            loading…
          </div>
        )}

        <Dropdown
          open={open}
          items={items}
          onSelect={(it) => {
            setSelected?.(it);
            setValue?.(it.label);
            setOpen(false);
            onAfterSelect?.(it);
          }}
          highlightIndex={hi}
          setHighlightIndex={setHi}
          disabled={disabled || submitting}
        />
      </div>

      {help && !error && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{help}</p>
      )}
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

export default function AssetForm({
  initialValues = {},
  onSubmit,
  onCancel,
  mode = "create",
  submitting = false,
}) {
  // known products for spell check
  const [knownProducts, setKnownProducts] = useState(new Set());
  useEffect(() => {
    getAllProducts().then(list => setKnownProducts(new Set(list)));
  }, []);

  const isProductKnown = (name) => {
    if (!name) return false;
    const slug = normalizeProduct(name);
    return knownProducts.has(slug);
  };

  // basic fields
  const [name, setName] = useState(initialValues.name || "");
  const [environment, setEnvironment] = useState(
    initialValues.environment || "Prod"
  );
  const [criticality, setCriticality] = useState(
    initialValues.criticality || "High"
  );
  const [internetFacing, setInternetFacing] = useState(
    Boolean(initialValues.internet_facing)
  );
  const [owner, setOwner] = useState(initialValues.owner || "");
  const [description, setDescription] = useState(
    initialValues.description || ""
  );

  // vendor/product/version comboboxes (strict)
  const [vendorInput, setVendorInput] = useState(
    initialValues.vendor ? String(initialValues.vendor) : ""
  );
  const [vendorSel, setVendorSel] = useState(
    initialValues.vendor
      ? {
          label: String(initialValues.vendor),
          key: String(initialValues.vendor).toLowerCase(),
        }
      : null
  );

  const [productInput, setProductInput] = useState(
    initialValues.product ? String(initialValues.product) : ""
  );
  const [productSel, setProductSel] = useState(
    initialValues.product
      ? {
          label: String(initialValues.product),
          key: String(initialValues.product).toLowerCase(),
          part: initialValues?.part || "a",
        }
      : null
  );

  // version can be manual string (optional)
  const [versionInput, setVersionInput] = useState(
    initialValues.version ? String(initialValues.version) : ""
  );

  // errors
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");

  // Keep form synced when switching editItem quickly
  const initSigRef = useRef("");
  useEffect(() => {
    const sig = `${initialValues?.id || ""}::${initialValues?.name || ""}::${
      initialValues?.vendor || ""
    }::${initialValues?.product || ""}::${initialValues?.version || ""}`;
    if (initSigRef.current === sig) return;
    initSigRef.current = sig;

    setName(initialValues.name || "");
    setEnvironment(initialValues.environment || "Prod");
    setCriticality(initialValues.criticality || "High");
    setInternetFacing(Boolean(initialValues.internet_facing));
    setOwner(initialValues.owner || "");
    setDescription(initialValues.description || "");

    const v = initialValues.vendor ? String(initialValues.vendor) : "";
    const p = initialValues.product ? String(initialValues.product) : "";
    const ver = initialValues.version ? String(initialValues.version) : "";

    setVendorInput(v);
    setVendorSel(v ? { label: v, key: v.toLowerCase() } : null);

    setProductInput(p);
    setProductSel(
      p
        ? { label: p, key: p.toLowerCase(), part: initialValues?.part || "a" }
        : null
    );

    setVersionInput(ver);

    setErrors({});
    setFormError("");
  }, [initialValues]);

  // fetchers
  const fetchVendors = useMemo(
    () => async (q) => {
      const rows = await api.suggest.vendors(q);
      return (rows || []).map((r) => {
        if (typeof r === "string") return { label: r, key: r.toLowerCase() };
        return { label: r.label, key: r.key };
      });
    },
    []
  );

  const fetchProducts = useMemo(
    () => async (q) => {
      if (!vendorSel?.key) return [];
      const rows = await api.suggest.products(vendorSel.key, q);
      return (rows || []).map((r) => {
        if (typeof r === "string") {
          return { label: r, key: r.toLowerCase(), part: "a" };
        }
        return {
          label: r.label,
          key: r.key,
          part: r.part || "a",
        };
      });
    },
    [vendorSel]
  );

  const fetchVersions = useMemo(
    () => async (q) => {
      if (!vendorSel?.key || !productSel?.key) return [];
      const rows = await api.suggest.versions(vendorSel.key, productSel.key, q);
      return (rows || []).map((r) => {
        if (typeof r === "string") return { label: r, key: r };
        return { label: r.label, key: r.label };
      });
    },
    [vendorSel, productSel]
  );

  // reset product/version when vendor changes
  const prevVendorKeyRef = useRef(vendorSel?.key || "");
  useEffect(() => {
    const prev = prevVendorKeyRef.current;
    const next = vendorSel?.key || "";
    if (prev === next) return;
    prevVendorKeyRef.current = next;

    setProductInput("");
    setProductSel(null);
    setVersionInput("");
  }, [vendorSel?.key]);

  // compute CPEs to be saved
  const cpeWildcard = useMemo(() => {
    if (!vendorSel?.key || !productSel?.key) return null;
    const part = productSel.part || "a";
    return `cpe:2.3:${part}:${vendorSel.key}:${productSel.key}:*:*:*:*:*:*:*`;
  }, [vendorSel, productSel]);

  const cpeWithVersion = useMemo(() => {
    if (!vendorSel?.key || !productSel?.key || !versionInput) return null;
    const part = productSel.part || "a";
    return `cpe:2.3:${part}:${vendorSel.key}:${productSel.key}:${versionInput}:*:*:*:*:*:*`;
  }, [vendorSel, productSel, versionInput]);

  // strict validation
  const validate = useCallback(() => {
    const e = {};
    if (!name?.trim()) e.name = "Name is required";
    if (!vendorSel?.key) e.vendor = "Pilih vendor dari suggestion";
    if (!productSel?.key) e.product = "Pilih product dari suggestion";
    setErrors(e);
    return Object.keys(e).length === 0;
  }, [name, vendorSel, productSel]);

  const handleSubmit = useCallback(
    async (e) => {
      e.preventDefault();
      if (submitting) return;

      setFormError("");
      if (!validate()) return;

      const payload = {
        name: name.trim(),
        vendor: vendorSel.key,
        product: productSel.key,
        version: versionInput || null,
        environment,
        internet_facing: internetFacing,
        criticality,
        owner,
        description,
        identifiers: [
          ...(cpeWildcard
            ? [{ type: "cpe23", value: cpeWildcard, confidence: 0.9 }]
            : []),
          ...(cpeWithVersion
            ? [{ type: "cpe23", value: cpeWithVersion, confidence: 1.0 }]
            : []),
        ],
      };

      try {
        if (onSubmit) {
          await onSubmit(payload);
          return;
        }

        // fallback mandiri
        const created = await api.assets.create(payload);
        const id = created?.id || created?.asset_id || created?.data?.id;
        if (id) {
          try {
            await api.assets.refresh(id);
          } catch (err) {
            devError("[AssetForm] refresh failed:", err);
          }
        }
      } catch (err) {
        devError("[AssetForm] save failed:", err);
        setFormError(
          toUserMessage(err, "Gagal menyimpan asset. Silakan coba lagi.")
        );
      }
    },
    [
      submitting,
      validate,
      name,
      vendorSel,
      productSel,
      versionInput,
      environment,
      internetFacing,
      criticality,
      owner,
      description,
      cpeWildcard,
      cpeWithVersion,
      onSubmit,
    ]
  );

  return (
    <form onSubmit={handleSubmit} className="p-2">
      {formError ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
          {formError}
        </div>
      ) : null}

      {/* Basic */}
      <div className="mb-4">
        <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
          Asset Name <span className="text-red-500">*</span>
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. nginx-web-01"
          disabled={submitting}
          className={cls(
            "w-full rounded-xl border px-3 py-2 outline-none",
            "dark:bg-gray-950 dark:text-gray-100 dark:border-gray-800",
            submitting
              ? "bg-gray-100 text-gray-500 dark:bg-gray-900"
              : "bg-white",
            errors.name
              ? "border-red-400"
              : "border-gray-300 focus:ring-2 ring-blue-200 dark:focus:ring-gray-700"
          )}
        />
        {errors.name && (
          <p className="mt-1 text-xs text-red-500">{errors.name}</p>
        )}
      </div>

      {/* Vendor / Product / Version */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Combobox
          label="Vendor"
          placeholder="Type vendor name…"
          value={vendorInput}
          setValue={setVendorInput}
          selected={vendorSel}
          setSelected={setVendorSel}
          fetchItems={fetchVendors}
          required
          help="Mulai mengetik untuk melihat suggestion. Harus pilih salah satu."
          error={errors.vendor}
          autoFocus
          submitting={submitting}
        />

        <Combobox
          label="Product"
          placeholder={vendorSel ? "Type product name…" : "Select vendor first"}
          value={productInput}
          setValue={setProductInput}
          selected={productSel}
          setSelected={setProductSel}
          fetchItems={vendorSel ? fetchProducts : null}
          required
          disabled={!vendorSel}
          help="Harus pilih salah satu dari daftar."
          error={errors.product}
          submitting={submitting}
          onAfterSelect={(it) => {
            if (it?.part) {
              setProductSel((p) => (p ? { ...p, part: it.part } : it));
            }
          }}
        />
        {productSel?.label && (
           <div className="-mt-3 mb-4 text-xs">
             {isProductKnown(productSel.label) ? (
               <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                 ✓ Recognized by EOL Database
               </span>
             ) : (
               <span className="text-amber-500 font-medium flex items-center gap-1">
                 ⚠ Unknown to EOL Database (Check spelling)
               </span>
             )}
           </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Combobox
          label="Version (optional)"
          placeholder={productSel ? "Type version…" : "Select product first"}
          value={versionInput}
          setValue={setVersionInput}
          selected={
            versionInput ? { label: versionInput, key: versionInput } : null
          }
          setSelected={(it) => setVersionInput(it?.label || "")}
          fetchItems={vendorSel && productSel ? fetchVersions : null}
          disabled={!productSel}
          help="Jika versi tidak ada di daftar, ketik manual."
          submitting={submitting}
        />

        <div className="mb-4">
          <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
            Environment
          </label>
          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
            disabled={submitting}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
          >
            <option>Prod</option>
            <option>UAT</option>
            <option>Dev</option>
          </select>
        </div>

        <div className="mb-4">
          <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
            Criticality
          </label>
          <select
            value={criticality}
            onChange={(e) => setCriticality(e.target.value)}
            disabled={submitting}
            className="w-full rounded-xl border border-gray-300 px-3 py-2 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
          >
            <option>High</option>
            <option>Medium</option>
            <option>Low</option>
          </select>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-3">
        <input
          id="internetFacing"
          type="checkbox"
          checked={internetFacing}
          onChange={(e) => setInternetFacing(e.target.checked)}
          disabled={submitting}
          className="h-4 w-4 rounded border-gray-300"
        />
        <label
          htmlFor="internetFacing"
          className="text-sm text-gray-700 dark:text-gray-200"
        >
          Internet-facing
        </label>
      </div>

      <div className="mb-4">
        <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
          Owner (optional)
        </label>
        <input
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          placeholder="e.g. ops-team"
          disabled={submitting}
          className="w-full rounded-xl border border-gray-300 px-3 py-2 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
        />
      </div>

      <div className="mb-6">
        <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-200">
          Description (optional)
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          disabled={submitting}
          className="w-full rounded-xl border border-gray-300 px-3 py-2 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100"
        />
      </div>

      {/* preview identifiers */}
      <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-600 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300">
        <div className="font-medium mb-1">Identifiers to be saved</div>
        <ul className="list-disc pl-5">
          {cpeWildcard ? (
            <li className="font-mono break-all">{cpeWildcard}</li>
          ) : (
            <li className="italic text-gray-400">
              CPE wildcard will appear after vendor & product selected
            </li>
          )}
          {cpeWithVersion && (
            <li className="font-mono break-all">{cpeWithVersion}</li>
          )}
        </ul>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="rounded-xl border border-gray-300 px-4 py-2 text-gray-700 disabled:opacity-60 disabled:cursor-not-allowed dark:border-gray-800 dark:text-gray-200"
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={submitting}
          className="rounded-xl bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {submitting
            ? "Saving..."
            : mode === "edit"
            ? "Save Changes"
            : "Create Asset"}
        </button>
      </div>
    </form>
  );
}
