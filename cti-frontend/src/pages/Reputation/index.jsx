// src/pages/Reputation/index.jsx
import React, { useState, useEffect, useCallback } from "react";
import useAutoSearchFromURL from "../../hooks/useAutoSearchFromURL";
import useIntelReputation from "./hooks/useIntelReputation";

// Sections (harus default export di masing-masing file):
import LookupForm from "./sections/LookupForm";
import SummaryStrip from "./sections/SummaryStrip";
import IpDetails from "./sections/IpDetails";
import IpDetailsPanel from "./sections/IpDetailsPanel";
import HashDetailsPanel from "./sections/HashDetailsPanel";
import DomainDetailsPanel from "./sections/DomainDetailsPanel";
import UrlDetailsPanel from "./sections/UrlDetailsPanel";
import ProviderGrid from "./sections/ProviderGrid";
import HashDetailsTabs from "./sections/HashDetailsTabs";
import IpDetailsTabs from "./sections/IpDetailsTabs";
import HistoryTable from "./sections/HistoryTable";
import HistoryViewDrawer from "./sections/HistoryViewDrawer";
import DiagnosticsDrawer from "./sections/DiagnosticsDrawer";

// Named exports untuk skeletons:
import {
  SkeletonRing,
  SkeletonCard,
} from "../../components/reputation/Skeletons";

export default function ReputationPage() {
  const s = useIntelReputation();
  const [viewRow, setViewRow] = useState(null);
  // Integrasi auto search dari URL
  const handleSearch = useCallback(
    (q) => {
      s.setValue(q);
      s.setMode("lookup");
      s.lookup();
    },
    [s]
  );
  const { q: incomingQ } = useAutoSearchFromURL(handleSearch);
  useEffect(() => {
    if (incomingQ && incomingQ !== s.value) s.setValue(incomingQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingQ]);

  return (
    <div className="min-h-screen w-full bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <div className="p-4 space-y-6">
        <LookupForm
          mode={s.mode}
          setMode={s.setMode}
          value={s.value}
          setValue={s.setValue}
          typ={s.typ}
          setTyp={s.setTyp}
          guess={s.guess}
          typeOptions={s.typeOptions}
          onLookup={s.lookup}
          onUpload={s.upload}
          loading={s.loading}
          err={s.err}
          onDismissError={s.clearError}
          onDiagnostics={s.diagnostics}
          diagLoading={s.diagLoading}
          onFileChange={s.setFile}
        />

        {s.loading && !s.res && (
          <div className="grid md:grid-cols-3 gap-4">
            <SkeletonCard />
            <div className="flex items-center justify-center">
              <SkeletonRing />
            </div>
            <SkeletonCard />
          </div>
        )}

        {s.res && (
          <>
            <SummaryStrip
              res={s.res}
              aggStats={s.aggStats}
              vtStats={s.vtStats}
              onResubmit={() => (s.mode === "lookup" ? s.lookup() : s.upload())}
            />
            {s.res?.observable?.type === "hash" && (
              <HashDetailsPanel hashData={s.res?.hash_details} />
            )}
            {s.res?.observable?.type === "domain" && (
              <DomainDetailsPanel domainData={s.res?.domain_details} />
            )}
            {s.res?.observable?.type === "ip" && (
              <IpDetailsTabs 
                vtAttr={s.vtAttr}
                ipDetails={s.ipDetails}
              />
            )}
            {s.res?.observable?.type === "url" && (
              <UrlDetailsPanel urlData={s.res?.url_details} />
            )}
            {/* ProviderGrid dan HashDetailsTabs tetap ditampilkan jika relevan */}
            <ProviderGrid
              reports={s.reportsSorted}
              onRefresh={() => (s.mode === "lookup" ? s.lookup() : s.upload())}
            />
            {s.res?.observable?.type === "hash" && (
              <HashDetailsTabs
                rowsMetadata={s.rowsMetadata}
                extracted={s.extracted}
                strings={s.strings}
                vtAttr={s.vtAttr}
                vtDetections={s.vtDetections}
                vtSandbox={s.vtSandbox}
                vtSigma={s.vtSigma}
                vtYara={s.vtYara}
                vtPEInfo={s.vtPEInfo}
                vtSignature={s.vtSignature}
                vtIDS={s.vtIDS}
                vtAdditional={s.vtAdditional}
              />
            )}
          </>
        )}

        <HistoryTable
          rows={s.history}
          loading={s.loadingHistory && !s.hasHistoryLoadedOnce.current}
          page={s.historyPage}
          size={s.historySize}
          total={s.historyTotal}
          knownTotal={s.historyKnownTotal}
          hasMore={s.historyHasMore}
          onPageChange={s.setHistoryPage}
          onSizeChange={(n) => {
            s.setHistorySize(n);
            s.setHistoryPage(1);
          }}
          onSelect={({ value, type }) => {
            s.setValue(value);
            s.setTyp(type);
            s.setMode("lookup");
            s.lookup();
          }}
          onRowView={(row) => setViewRow(row)}
        />

        <HistoryViewDrawer
          open={!!viewRow}
          item={viewRow}
          onClose={() => setViewRow(null)}
        />

        <DiagnosticsDrawer
          open={s.diagOpen}
          onClose={() => s.setDiagOpen(false)}
          diag={s.diag}
          loading={s.diagLoading}
        />
      </div>
    </div>
  );
}
