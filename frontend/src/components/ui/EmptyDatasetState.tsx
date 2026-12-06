"use client";

import Link from "next/link";

interface EmptyDatasetStateProps {
  title: string;
  description: string;
  error?: string | null;
}

export default function EmptyDatasetState({
  title,
  description,
  error,
}: EmptyDatasetStateProps) {
  return (
    <div className="max-w-2xl mx-auto my-12 glass-card rounded-2xl p-8 border border-white/10 text-center space-y-5">
      <div className="w-16 h-16 mx-auto rounded-2xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary">
        <span className="material-symbols-outlined text-3xl">cloud_upload</span>
      </div>
      <div>
        <h3 className="font-display text-xl font-bold text-on-surface">{title}</h3>
        <p className="font-body text-sm text-on-surface-variant mt-2">{description}</p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-error/10 border border-error/30 text-error text-xs font-mono text-left">
          {error}
        </div>
      )}

      <div className="pt-2">
        <Link
          href="/dashboard/upload"
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-on-primary font-label text-sm font-semibold hover:brightness-110 transition-all shadow-[0_0_20px_rgba(124,58,237,0.3)]"
        >
          <span className="material-symbols-outlined text-lg">upload_file</span>
          Upload a Dataset
        </Link>
      </div>
    </div>
  );
}
