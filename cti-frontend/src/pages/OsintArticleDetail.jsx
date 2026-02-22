// src/pages/OsintArticleDetail.jsx — FINAL FIXED VERSION
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { GET, buildApiUrl, readToken, resolveThumbUrl } from "../services/api";
import ThumbnailUploader from "../components/ThumbnailUploader";

/**
 * OSINT Article Detail Page (Hybrid + Structured)
 * - FIXED: Normalize thumbnail using resolveThumbUrl()
 * - FIXED: Render html from article.html (Hybrid)
 * - FIXED: Render html from article.article (Structured)
 * - FIXED: Regenerate Thumbnail path correction
 * - FIXED: Upload thumbnail cache-bust
 */

function classNames(...xs) {
  return xs.filter(Boolean).join(" ");
}

// Normalize & pick thumbnail
function pickThumb(article) {
  if (!article) return "";
  const raw =
    article.thumbnail_url ||
    article.thumbnail ||
    article.cover_url ||
    article.image_url ||
    article.cover_image ||
    article.banner_url ||
    "";
  return resolveThumbUrl(raw);
}

// Fetch article
function useArticle(id) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchOne = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const json = await GET(`/api/osint/articles/${encodeURIComponent(id)}`);

      // Normalize thumbnail
      const normalized = {
        ...json,
        thumbnail_url: resolveThumbUrl(pickThumb(json)),
      };

      setData(normalized);
    } catch (e) {
      setError(e?.message || String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) fetchOne();
  }, [fetchOne]);

  return { data, loading, error, refetch: fetchOne, setData };
}

export default function OsintArticleDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: article, loading, error, refetch, setData } = useArticle(id);
  const [regenBusy, setRegenBusy] = useState(false);

  // Created At
  const created = useMemo(() => {
    if (!article?.created_at) return "";
    try {
      return new Date(article.created_at).toLocaleString();
    } catch {
      return "";
    }
  }, [article?.created_at]);

  // Reading time estimation
  const readingTime = useMemo(() => {
    const html = article?.html || article?.article || article?.body || "";
    if (!html) return null;
    const words = html
      .replace(/<[^>]+>/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    return `${Math.max(1, Math.ceil(words.length / 200))} min read`;
  }, [article]);

  // HTML content priority:
  // 1. Hybrid html
  // 2. Structured article
  // 3. Legacy body
  const safeHtml = useMemo(() => {
    const html = article?.html || article?.article || article?.body || "";
    return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  }, [article]);

  const thumbUrl = useMemo(() => pickThumb(article), [article]);
  const effectiveThumb = thumbUrl ? `${thumbUrl}?t=${Date.now()}` : "";

  // Regenerate thumbnail
  const onRegenerate = async () => {
    if (!article) return;
    setRegenBusy(true);

    try {
      const body = {
        category_override: article.category || "OSINT",
        seed_override: `${article.category || "OSINT"}::${article.title}`,
      };

      const token = readToken() || "";
      const res = await fetch(
        buildApiUrl(
          `/api/osint/articles/${encodeURIComponent(article.id)}/thumbnail/regenerate`,
        ),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: token ? `Bearer ${token}` : "",
          },
          body: JSON.stringify(body),
        },
      );

      if (!res.ok) throw new Error(`Regenerate failed: ${res.status}`);

      const fresh = await res.json();

      const newUrl = resolveThumbUrl(
        fresh.thumbnail_url ||
          fresh.url ||
          fresh.public_url ||
          pickThumb(fresh),
      );

      if (newUrl) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                thumbnail_url: newUrl,
              }
            : prev,
        );
      }
    } catch (e) {
      alert(e?.message || String(e));
    } finally {
      setRegenBusy(false);
    }
  };

  // Handle thumbnail uploaded
  const handleUploaded = (newUrl) => {
    const normalized = resolveThumbUrl(newUrl);
    setData((prev) => (prev ? { ...prev, thumbnail_url: normalized } : prev));
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      alert("Link copied!");
    } catch {}
  };

  // ============================= LOADING =============================

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="max-w-4xl mx-auto">
          <div className="aspect-video w-full rounded-2xl bg-gray-200 dark:bg-gray-800 animate-pulse mb-6" />
          <div className="h-8 w-3/4 bg-gray-200 dark:bg-gray-800 rounded mb-3 animate-pulse" />
          <div className="h-4 w-1/2 bg-gray-200 dark:bg-gray-800 rounded mb-6 animate-pulse" />
        </div>
      </div>
    );
  }

  // ============================= ERROR =============================

  if (error || !article) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="max-w-2xl mx-auto p-4 border rounded-2xl bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
          <div className="font-semibold mb-1">Failed to load article</div>
          <div className="text-sm mb-3">{String(error || "Not found")}</div>
          <button
            onClick={() => navigate(-1)}
            className="px-4 py-2 rounded-xl bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900"
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  // ============================= VIEW =============================

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto">
        {/* Thumbnail */}
        <div className="relative rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 mb-6">
          {effectiveThumb ? (
            <img
              src={effectiveThumb}
              alt={article.title}
              className="aspect-video w-full object-cover"
            />
          ) : (
            <div className="aspect-video w-full bg-gradient-to-br from-gray-200 to-gray-300 dark:from-gray-800 dark:to-gray-900 flex items-center justify-center">
              <span className="text-gray-500 dark:text-gray-400">
                No thumbnail
              </span>
            </div>
          )}

          <div className="absolute top-3 left-3 flex gap-2">
            <span className="text-xs px-2 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
              {article.category || "General"}
            </span>

            {article.is_top && (
              <span className="text-xs px-2 py-1 rounded-full bg-amber-500 text-white">
                TOP
              </span>
            )}
          </div>
        </div>

        {/* Title */}
        <div className="flex items-start gap-4 flex-wrap">
          <h1 className="text-2xl md:text-3xl font-semibold flex-1">
            {article.title || article.headline || article.original_title}
          </h1>

          {/* Action buttons */}
          <div className="flex flex-col items-stretch gap-2">
            <button
              onClick={copyLink}
              className="px-3 py-1.5 rounded-xl border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-sm"
            >
              Copy Link
            </button>

            <button
              onClick={onRegenerate}
              disabled={regenBusy}
              className={classNames(
                "px-3 py-1.5 rounded-xl text-sm",
                regenBusy
                  ? "bg-gray-300 text-gray-600 cursor-not-allowed"
                  : "bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 hover:opacity-90",
              )}
            >
              {regenBusy ? "Generating…" : "Regenerate Thumbnail"}
            </button>

            <ThumbnailUploader
              articleId={String(article.id)}
              initialUrl={thumbUrl}
              onUploaded={handleUploaded}
              maxSizeMB={5}
              className="mt-1"
            />
          </div>
        </div>

        {/* Meta */}
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600 dark:text-gray-300 mt-2 mb-6">
          {created && <span>{created}</span>}
          {readingTime && (
            <>
              <span>•</span>
              <span>{readingTime}</span>
            </>
          )}
        </div>

        {/* Summary */}
        {article.summary && (
          <div className="p-4 rounded-xl bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 mb-6">
            <div className="text-sm text-gray-600 dark:text-gray-300 mb-1">
              Summary
            </div>
            <div className="text-gray-800 dark:text-gray-100">
              {article.summary}
            </div>
          </div>
        )}

        {/* Body */}
        <article className="prose dark:prose-invert max-w-none prose-img:rounded-xl prose-a:text-indigo-600 dark:prose-a:text-indigo-300">
          {/* eslint-disable-next-line react/no-danger */}
          <div dangerouslySetInnerHTML={{ __html: safeHtml }} />
        </article>

        {/* Footer Actions */}
        <div className="mt-10 flex justify-between">
          <button
            onClick={() => navigate(-1)}
            className="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            ← Back
          </button>

          <button
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500"
          >
            Back to Top ↑
          </button>
        </div>

        {/* Debug */}
        <div className="mt-6 text-xs text-gray-500 dark:text-gray-400">
          <div>ID: {article.id}</div>
        </div>
      </div>
    </div>
  );
}
