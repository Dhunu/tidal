"use client";

import { useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActivityCheck } from "@/lib/model";
import { api, errorMessage } from "@/lib/ui";
import { cn } from "@/lib/utils";

/** Checks the whole chain on the server and reports the result. */
export function VerifyButton() {
  const [result, setResult] = useState<ActivityCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function verify() {
    setBusy(true);
    setError(null);
    try {
      setResult(await api<ActivityCheck>("/api/activity/verify"));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2 text-xs">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={verify}
        disabled={busy}
      >
        <ShieldCheck />
        Verify chain
      </Button>
      {result && (
        <span
          className={cn(
            "flex items-center gap-1",
            result.intact ? "text-muted-foreground" : "text-[#f07590]",
          )}
          role="status"
        >
          {result.intact ? (
            <>Chain verified: {result.total} entries intact</>
          ) : (
            <>
              <ShieldAlert className="size-3.5" /> Chain broken at entry #
              {result.brokenAt}
            </>
          )}
        </span>
      )}
      {error && <span className="text-[#f07590]">{error}</span>}
    </div>
  );
}
