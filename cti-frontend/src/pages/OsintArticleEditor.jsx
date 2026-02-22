// src/pages/OsintArticleEditor.jsx — FINAL FIXED VERSION
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import DOMPurify from "dompurify";

import { GET, apiPatch, API_BASE, resolveThumbUrl } from "../services/api";

// Markdown + CodeMirror
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import { marked } from "marked";

// ---- Marked Config (HYBRID MODE) ----
marked.setOptions({
  breaks: true,
  gfm: true,
});

/**
 * HYBRID + STRUCTURED OSINT EDITOR
 * This file ONLY handles editing.
 */

// =============== TENANT HEADER =================
// =============== TENANT HEADER =================
// (Headers handled automatically by api.js)

export default function OsintArticleEditor() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [article, setArticle] = useState(null);
  const [mode, setMode] = useState("structured");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");

  // =========================================================
  // LOAD ARTICLE
  // =========================================================
  const loadArticle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const json = await GET(`/api/osint/articles/${encodeURIComponent(id)}`);

      // Normalize thumbnail URL
      const normalized = {
        ...json,
        thumbnail_url: resolveThumbUrl(json.thumbnail_url),
      };

      setArticle(normalized);
      setMode(normalized.mode || (normalized.html ? "hybrid" : "structured"));
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadArticle();
  }, [loadArticle]);

  // =========================================================
  // HYBRID HTML PREVIEW
  // =========================================================
  const hybridHtmlPreview = useMemo(() => {
    if (!article?.markdown) return "";
    return DOMPurify.sanitize(marked(article.markdown));
  }, [article?.markdown]);

  // =========================================================
  // FIELD HELPERS
  // =========================================================
  const updateField = (k, v) => setArticle((p) => ({ ...p, [k]: v }));

  const updateListField = (key, index, value) => {
    setArticle((prev) => {
      const arr = [...(prev[key] || [])];
      arr[index] = value;
      return { ...prev, [key]: arr };
    });
  };

  const addListItem = (key, defaultValue) => {
    setArticle((prev) => ({
      ...prev,
      [key]: [...(prev[key] || []), defaultValue],
    }));
  };

  const removeListItem = (key, index) => {
    setArticle((prev) => {
      const arr = [...(prev[key] || [])];
      arr.splice(index, 1);
      return { ...prev, [key]: arr };
    });
  };

  // =========================================================
  // SAVE → PATCH /api/osint/articles/:id
  // =========================================================
  const onSave = async () => {
    if (!article) return;

    setSaving(true);
    setError("");

    try {
      const payload = {};

      if (mode === "hybrid") {
        payload.headline = article.headline || "";
        payload.markdown = article.markdown || "";
        payload.html = hybridHtmlPreview || "";
      } else {
        payload.article = article.article || "";
        payload.impacts = article.impacts || [];
        payload.mitigations = article.mitigations || [];
        payload.stats = article.stats || [];
        payload.glossary = article.glossary || [];
      }

      payload.summary = article.summary || null;
      payload.category = article.category || null;
      payload.is_top = !!article.is_top;
      payload.language = article.language || "id";
      payload.status = "draft";

      // FIXED: Correct apiPatch usage (headers handled by api.js)
      await apiPatch(
        `/api/osint/articles/${encodeURIComponent(article.id)}`,
        payload,
      );

      alert("Draft saved.");
      await loadArticle();
    } catch (err) {
      alert("Failed to save: " + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  // =========================================================
  // PUBLISH → POST /api/osint/articles/:id/publish
  // =========================================================
  const onPublish = async () => {
    if (!article) return;
    if (!window.confirm("Publish this article?")) return;

    setPublishing(true);

    try {
      // FIXED: Use POST helper for auto headers
      const json = await POST(
        `/api/osint/articles/${encodeURIComponent(article.id)}/publish`,
      );

      // Normalize thumbnail after publish
      setArticle({
        ...json,
        thumbnail_url: resolveThumbUrl(json.thumbnail_url),
      });

      alert("Published successfully.");
    } catch (err) {
      alert(err?.message || String(err));
    } finally {
      setPublishing(false);
    }
  };

  // =========================================================
  // LOADING STATES
  // =========================================================
  if (loading) {
    return (
      <div className="p-6 text-center text-gray-500 dark:text-gray-300">
        Loading editor...
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="p-6 text-center text-red-600 dark:text-red-300">
        Failed to load article: {String(error || "Not found")}
      </div>
    );
  }

  // =========================================================
  // RENDER EDITOR
  // =========================================================
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto">
      {/* HEADER */}
      <div className="flex justify-between mb-6">
        <h1 className="text-2xl font-semibold">
          Edit Article — {article.headline || article.title}
        </h1>

        <button
          onClick={() => navigate(-1)}
          className="px-4 py-2 rounded-xl border bg-white dark:bg-gray-800 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-900"
        >
          ← Back
        </button>
      </div>

      {/* MODE BADGE */}
      <div className="mb-6">
        {mode === "hybrid" ? (
          <span className="px-3 py-1 text-xs rounded-full bg-purple-600 text-white">
            HYBRID MODE
          </span>
        ) : (
          <span className="px-3 py-1 text-xs rounded-full bg-blue-600 text-white">
            STRUCTURED MODE
          </span>
        )}
      </div>

      {/* HYBRID MODE */}
      {mode === "hybrid" && (
        <>
          <div className="mb-6">
            <label className="block text-sm font-medium mb-1">Headline</label>
            <input
              value={article.headline || ""}
              onChange={(e) => updateField("headline", e.target.value)}
              className="w-full rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <div className="text-sm font-medium mb-1">Markdown</div>
              <CodeMirror
                value={article.markdown || ""}
                height="600px"
                theme={oneDark}
                extensions={[markdown()]}
                onChange={(v) => updateField("markdown", v)}
                className="rounded-lg overflow-hidden border dark:border-gray-700"
              />
            </div>

            <div>
              <div className="text-sm font-medium mb-1">Preview</div>
              <div
                className="prose dark:prose-invert max-w-none border rounded-lg p-4 bg-white dark:bg-gray-900 dark:border-gray-700"
                dangerouslySetInnerHTML={{ __html: hybridHtmlPreview }}
              />
            </div>
          </div>
        </>
      )}

      {/* STRUCTURED MODE */}
      {mode !== "hybrid" && (
        <>
          <div className="mb-6">
            <label className="block text-sm font-medium mb-1">
              Article HTML
            </label>
            <textarea
              value={article.article || ""}
              onChange={(e) => updateField("article", e.target.value)}
              rows={12}
              className="w-full rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
            />
          </div>

          <StructuredFieldsEditor
            article={article}
            updateListField={updateListField}
            addListItem={addListItem}
            removeListItem={removeListItem}
          />
        </>
      )}

      {/* SUMMARY + CATEGORY */}
      <div className="mt-10 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <label className="block text-sm font-medium">Summary</label>
          <textarea
            value={article.summary || ""}
            onChange={(e) => updateField("summary", e.target.value)}
            rows={4}
            className="w-full rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">Category</label>
          <input
            value={article.category || ""}
            onChange={(e) => updateField("category", e.target.value)}
            className="w-full rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
          />

          <div className="flex items-center gap-2 mt-4">
            <input
              type="checkbox"
              checked={!!article.is_top}
              onChange={(e) => updateField("is_top", e.target.checked)}
            />
            <span className="text-sm">TOP Article</span>
          </div>
        </div>
      </div>

      {/* ACTION BUTTONS */}
      <div className="mt-10 flex gap-3">
        <button
          onClick={onSave}
          disabled={saving}
          className="px-5 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save Draft"}
        </button>

        {article.status !== "published" && (
          <button
            onClick={onPublish}
            disabled={publishing}
            className="px-5 py-2 rounded-xl bg-green-600 text-white hover:bg-green-500 disabled:opacity-60"
          >
            {publishing ? "Publishing…" : "Publish"}
          </button>
        )}

        <button
          onClick={() => navigate(-1)}
          className="px-5 py-2 rounded-xl border hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// ======================================================================
// STRUCTURED FIELDS EDITOR
// ======================================================================
function StructuredFieldsEditor({
  article,
  updateListField,
  addListItem,
  removeListItem,
}) {
  return (
    <div className="space-y-10">
      <ListEditor
        title="Impacts"
        items={article.impacts || []}
        onChange={(i, v) => updateListField("impacts", i, v)}
        onAdd={() => addListItem("impacts", "")}
        onRemove={(i) => removeListItem("impacts", i)}
      />

      <ListEditor
        title="Mitigations"
        items={article.mitigations || []}
        onChange={(i, v) => updateListField("mitigations", i, v)}
        onAdd={() => addListItem("mitigations", "")}
        onRemove={(i) => removeListItem("mitigations", i)}
      />

      <ListPairEditor
        title="Stats"
        items={article.stats || []}
        onChange={(i, v) => updateListField("stats", i, v)}
        onAdd={() => addListItem("stats", { label: "", value: "" })}
        onRemove={(i) => removeListItem("stats", i)}
      />

      <ListPairEditor
        title="Glossary"
        items={article.glossary || []}
        onChange={(i, v) => updateListField("glossary", i, v)}
        onAdd={() => addListItem("glossary", { term: "", definition: "" })}
        onRemove={(i) => removeListItem("glossary", i)}
      />
    </div>
  );
}

// ======================================================================
// BASIC LIST EDITOR
// ======================================================================
function ListEditor({ title, items, onChange, onAdd, onRemove }) {
  return (
    <div>
      <div className="text-lg font-semibold mb-3">{title}</div>

      <div className="space-y-3">
        {items.map((v, i) => (
          <div key={i} className="flex gap-2">
            <input
              value={v}
              onChange={(e) => onChange(i, e.target.value)}
              className="flex-1 rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
            />

            <button
              onClick={() => onRemove(i)}
              className="px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-500"
            >
              ✕
            </button>
          </div>
        ))}

        <button
          onClick={onAdd}
          className="px-3 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-gray-300"
        >
          + Add {title}
        </button>
      </div>
    </div>
  );
}

// ======================================================================
// LABEL + VALUE EDITOR
// ======================================================================
function ListPairEditor({ title, items, onChange, onAdd, onRemove }) {
  return (
    <div>
      <div className="text-lg font-semibold mb-3">{title}</div>

      <div className="space-y-3">
        {items.map((item, i) => (
          <div key={i} className="grid grid-cols-1 lg:grid-cols-5 gap-3">
            <input
              value={item.label || item.term || ""}
              onChange={(e) =>
                onChange(i, {
                  ...item,
                  label: e.target.value,
                  term: e.target.value,
                })
              }
              className="lg:col-span-2 rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
            />

            <input
              value={item.value || item.definition || ""}
              onChange={(e) =>
                onChange(i, {
                  ...item,
                  value: e.target.value,
                  definition: e.target.value,
                })
              }
              className="lg:col-span-2 rounded-lg border px-3 py-2 dark:bg-gray-900 dark:border-gray-700"
            />

            <button
              onClick={() => onRemove(i)}
              className="px-3 py-2 bg-red-600 text-white rounded-lg hover:bg-red-500"
            >
              ✕
            </button>
          </div>
        ))}

        <button
          onClick={onAdd}
          className="px-3 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-gray-300"
        >
          + Add {title}
        </button>
      </div>
    </div>
  );
}
