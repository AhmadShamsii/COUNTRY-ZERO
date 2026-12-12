import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { api, type AttemptView } from "@/services/api";
import { linkPlayOf } from "@/features/challenges/shared";
import { squares } from "./shareCard";
import { ShareButton } from "./ShareButton";
import { isPortal } from '@/lib/portal';

/** Who did better: more rounds reached first, then the higher score (same rule as the percentile). */
export function compareResults(
  me: { rounds: number; score: number },
  them: { rounds: number; score: number },
): 1 | 0 | -1 {
  if (me.rounds !== them.rounds) return me.rounds > them.rounds ? 1 : -1;
  if (me.score !== them.score) return me.score > them.score ? 1 : -1;
  return 0;
}

/** After a game started from a friend's link: "You 72 vs Sam 87", both grids, and who won. */
export function useFriendResult(a: AttemptView) {
  const shareId = a.status === "in_progress" ? null : linkPlayOf(a.id);
  const q = useQuery({
    queryKey: ["share-public", shareId],
    queryFn: () => api.sharePublic(shareId!),
    enabled: !!shareId,
    staleTime: 60_000,
  });
  const d = q.data && !('retired' in q.data) ? q.data : null;
  const s = d?.sharer;
  return s && d?.challenge_id === a.challenge_id ? s : null;
}

function FriendCompareImpl({ a }: { a: AttemptView }) {
  const { t } = useTranslation();
  const s = useFriendResult(a);
  if (!s) return null;
  const name = s.name || t("link.friend");
  const mine = { rounds: a.history.length, score: a.score ?? 0 };
  const verdict = compareResults(mine, {
    rounds: s.rounds_played,
    score: s.score,
  });
  const row = (
    who: string,
    score: number,
    max: number,
    grid: string,
    win: boolean,
    testId: string,
  ) => (
    <div
      className={clsx(
        "flex items-center justify-between gap-2 rounded-xl px-3 py-1.5",
        win && "bg-[var(--gold)]/15",
      )}
      data-testid={testId}
    >
      <span className="min-w-0 truncate font-bold">{who}</span>
      <span className="shrink-0 text-sm tracking-wider" aria-hidden>
        {grid}
      </span>
      <span className="cz-num shrink-0 text-lg">
        {score}
        <span className="text-xs text-[var(--muted)]">/{max}</span>
      </span>
    </div>
  );
  return (
    <div
      className="relative mt-3 space-y-1 rounded-2xl bg-[var(--chip)] p-2 text-start"
      data-testid="friend-compare"
    >
      {row(
        t("compare.you"),
        mine.score,
        a.starting_points,
        squares(
          a.history.map((h) => h.points_lost),
          a.round_count,
          a.status === "lost",
        ),
        verdict > 0,
        "compare-me",
      )}
      {row(
        name,
        s.score,
        s.starting_points,
        squares(s.strip, a.round_count, s.status === "lost"),
        verdict < 0,
        "compare-them",
      )}
      <p
        className="pt-1 text-center text-sm font-extrabold"
        data-testid="compare-verdict"
      >
        {verdict > 0
          ? t("compare.youWin", { name })
          : verdict < 0
            ? t("compare.theyWin", { name })
            : t("compare.tie", { name })}
      </p>
    </div>
  );
}

/** When the game came from a friend's link, Share becomes "Send a rematch" with a one-line taunt on top. */
export function useRematch(
  a: AttemptView,
): { label: string; prefix: string } | null {
  const { t } = useTranslation();
  const s = useFriendResult(a);
  if (!s) return null;
  const v = compareResults(
    { rounds: a.history.length, score: a.score ?? 0 },
    { rounds: s.rounds_played, score: s.score },
  );
  const mine = `${a.score ?? 0}/${a.starting_points}`;
  const theirs = `${s.score}/${s.starting_points}`;
  return {
    label: t("compare.rematch"),
    prefix:
      v > 0
        ? `I beat you, ${mine} vs ${theirs}. Rematch?`
        : v < 0
          ? `You won this one, ${theirs} vs my ${mine}. Rematch?`
          : `We tied at ${mine}. Rematch?`,
  };
}

/** Share button that turns into "Send a rematch" after a game from a friend's link. */
function RematchShareButtonImpl({
  a,
  ...rest
}: {
  a: AttemptView;
  autoFocus?: boolean;
  size?: "lg" | "xl";
}) {
  const rematch = useRematch(a);
  return (
    <ShareButton
      a={a}
      {...rest}
      label={rematch?.label}
      prefix={rematch?.prefix}
    />
  );
}

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const FriendCompare = (isPortal ? () => null : FriendCompareImpl) as typeof FriendCompareImpl;

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const RematchShareButton = (isPortal ? () => null : RematchShareButtonImpl) as typeof RematchShareButtonImpl;
