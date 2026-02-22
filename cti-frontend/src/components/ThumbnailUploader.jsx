// src/components/ThumbnailUploader.jsx — HYBRID READY FINAL
import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import { apiUpload, API_BASE } from "../services/api";
import { getToken } from "../services/auth";

/**
 * Manual Thumbnail Uploader
 * - Upload to: POST /osint/articles/:id/thumbnail/upload
 * - Uses multipart/form-data
 * - Browser preview + cache busting
 */

export default function ThumbnailUploader({
  articleId,
  initialUrl = "",
  onUploaded,
  accept = "image/png,image/jpeg,image/webp",
  maxSizeMB = 5,
  className = "",
}) {
  const inputRef = useRef(null);
  const [preview, setPreview] = useState(initialUrl || "");
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");

  const openPicker = () => {
    setErr("");
    inputRef.current?.click();
  };

  const handleFile = async (e) => {
    setErr("");
    const file = e?.target?.files?.[0];
    if (!file) return;

    // Validate type
    const okTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!okTypes.includes(file.type)) {
      setErr("File harus PNG, JPG, atau WEBP.");
      e.target.value = "";
      return;
    }

    // Validate size
    const limit = maxSizeMB * 1024 * 1024;
    if (file.size > limit) {
      setErr(`Ukuran maksimal ${maxSizeMB}MB.`);
      e.target.value = "";
      return;
    }

    // Local preview
    try {
      const blobUrl = URL.createObjectURL(file);
      setPreview(blobUrl);
    } catch {}

    // Prepare upload
    const form = new FormData();
    form.append("file", file);

    setUploading(true);

    try {
      // OVERRIDE endpoint (tanpa /api)
      const url = `/osint/articles/${encodeURIComponent(
        articleId,
      )}/thumbnail/upload`;

      // Override headers for token
      const token = getToken();

      const res = await apiUpload(url, form, {
        Authorization: `Bearer ${token}`,
      });

      // BE response format fallback
      const rawUrl =
        res?.thumbnail_url || res?.url || res?.public_url || preview;

      // Cache busting
      const finalUrl = rawUrl ? `${rawUrl}?t=${Date.now()}` : rawUrl;

      if (finalUrl) {
        setPreview(finalUrl);
        onUploaded?.(finalUrl);
      }

      if (inputRef.current) inputRef.current.value = "";
    } catch (error) {
      console.error("Upload thumbnail gagal:", error);
      setErr(
        error?.response?.data?.detail ||
          error?.message ||
          "Gagal mengunggah thumbnail.",
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {/* Thumbnail preview */}
      {preview ? (
        <img
          src={preview}
          alt="thumbnail"
          className="h-12 w-20 object-cover rounded-md border border-gray-200 dark:border-gray-700"
        />
      ) : (
        <div className="h-12 w-20 rounded-md border border-dashed border-gray-300 dark:border-gray-700 flex items-center justify-center text-xs text-gray-400">
          no image
        </div>
      )}

      <div className="flex flex-col">
        <div className="flex items-center">
          <button
            onClick={openPicker}
            type="button"
            disabled={uploading}
            className={`px-3 py-2 rounded-md text-sm font-medium ${
              uploading
                ? "bg-gray-300 dark:bg-gray-700 text-gray-600 cursor-not-allowed"
                : "bg-emerald-600 hover:bg-emerald-700 text-white"
            }`}
          >
            {uploading ? "Uploading..." : "Upload Thumbnail"}
          </button>
        </div>

        {err ? (
          <p className="mt-1 text-xs text-red-500">{err}</p>
        ) : (
          <p className="mt-1 text-[11px] text-gray-500">
            PNG/JPG/WEBP • max {maxSizeMB}MB
          </p>
        )}

        <input
          ref={inputRef}
          type="file"
          accept={accept}
          onChange={handleFile}
          className="hidden"
        />
      </div>
    </div>
  );
}

ThumbnailUploader.propTypes = {
  articleId: PropTypes.string.isRequired,
  initialUrl: PropTypes.string,
  onUploaded: PropTypes.func,
  accept: PropTypes.string,
  maxSizeMB: PropTypes.number,
  className: PropTypes.string,
};
