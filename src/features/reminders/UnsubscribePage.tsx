import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { buttonClass, Card } from "@/components/ui";
import { rpc } from "@/services/api";

/** One-click opt-out from the win-back email link (migration 097). Works without signing in: the link is signed. */
export default function UnsubscribePage() {
  const { t } = useTranslation();
  const [q] = useSearchParams();
  const [state, setState] = useState<"busy" | "done" | "bad">("busy");
  useEffect(() => {
    const u = q.get("u");
    const tok = q.get("t");
    if (!u || !tok) return setState("bad");
    rpc("winback_unsubscribe", { p_user: u, p_token: tok }, z.boolean()).then(
      (ok) => setState(ok ? "done" : "bad"),
      () => setState("bad"),
    );
  }, [q]);
  return (
    <div className="mx-auto max-w-md p-4">
      <Card data-testid="unsubscribe">
        <h1 className="mb-2 font-display text-2xl">
          {t("winback.unsubTitle")}
        </h1>
        <p className="text-sm">
          {state === "busy"
            ? "…"
            : state === "done"
              ? t("winback.unsubDone")
              : t("winback.unsubBad")}
        </p>
        <Link to="/" className={buttonClass("primary", "md", "mt-4")}>
          {t("winback.home")}
        </Link>
      </Card>
    </div>
  );
}
