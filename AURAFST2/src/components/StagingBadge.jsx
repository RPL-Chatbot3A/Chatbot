import React from "react";

const isStaging =
  String(import.meta.env.VITE_APP_ENV || "")
    .trim()
    .toLowerCase() === "staging";

/**
 * Badge indikator environment STAGING.
 * Hanya tampil jika VITE_APP_ENV bernilai "staging".
 */
export const StagingBadge = () => {
  if (!isStaging) return null;

  return (
    <span
      className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0"
      title="Environment Staging"
    >
      STAGING
    </span>
  );
};

export default StagingBadge;
