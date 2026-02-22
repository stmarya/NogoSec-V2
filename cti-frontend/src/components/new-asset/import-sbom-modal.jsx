"use client"

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog"
import { Button } from "./ui/button"
import { Upload, FileText, CheckCircle2, AlertCircle } from "lucide-react"
import { useState } from "react"
import { Progress } from "./ui/progress"



export function ImportSbomModal({ open, onOpenChange }) {
  const [file, setFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)

  const handleUpload = async () => {
    if (!file) return

    setUploading(true)
    setProgress(0)

    // Simulate upload progress
    const interval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval)
          setUploading(false)
          setResult({ success: true, message: "247 packages imported successfully" })
          return 100
        }
        return prev + 10
      })
    }, 200)
  }

  const reset = () => {
    setFile(null)
    setProgress(0)
    setResult(null)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        onOpenChange(open)
        if (!open) reset()
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import SBOM</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {!file && !result && (
            <div className="border-2 border-dashed rounded-lg p-12 text-center">
              <Upload className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="font-medium mb-2">Upload SBOM File</h3>
              <p className="text-sm text-muted-foreground mb-4">Supports SPDX and CycloneDX formats</p>
              <Button asChild>
                <label>
                  <input
                    type="file"
                    className="sr-only"
                    accept=".json,.xml,.spdx,.cdx"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                  Choose File
                </label>
              </Button>
            </div>
          )}

          {file && !result && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-4 rounded-lg border">
                <FileText className="h-8 w-8 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{file.name}</div>
                  <div className="text-sm text-muted-foreground">{(file.size / 1024).toFixed(2)} KB</div>
                </div>
              </div>

              {uploading && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span>Uploading...</span>
                    <span>{progress}%</span>
                  </div>
                  <Progress value={progress} />
                </div>
              )}

              <div className="flex gap-2">
                <Button variant="outline" onClick={reset} disabled={uploading}>
                  Cancel
                </Button>
                <Button onClick={handleUpload} disabled={uploading} className="flex-1">
                  Import
                </Button>
              </div>
            </div>
          )}

          {result && (
            <div className="space-y-4">
              <div
                className={`flex items-start gap-3 p-4 rounded-lg border ${
                  result.success
                    ? "bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900"
                    : "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900"
                }`}
              >
                {result.success ? (
                  <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400 mt-0.5" />
                )}
                <div className="flex-1">
                  <h4 className="font-medium mb-1">{result.success ? "Import Successful" : "Import Failed"}</h4>
                  <p className="text-sm text-muted-foreground">{result.message}</p>
                </div>
              </div>

              <Button onClick={() => onOpenChange(false)} className="w-full">
                Close
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
