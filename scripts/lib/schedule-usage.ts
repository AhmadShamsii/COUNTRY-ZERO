/** Reads which questions each scheduled day uses (for the question cooldown, scripts/lib/cooldown.ts). */
import type pg from 'pg';
import type { DayRounds } from './cooldown';

export interface ScheduledDay {
  date: string;
  challengeId: string;
  mode: string;
  continent: string | null;
  hidden: string;
  seed: string | null;
  dayStatus: string;
  questionIds: string[];
}

export async function loadScheduledDays(db: pg.Client, from: string, to: string): Promise<ScheduledDay[]> {
  const { rows } = await db.query(
    `select s.schedule_date::text as date, c.id as "challengeId", c.mode::text as mode, c.continent::text as continent,
            c.hidden_country_id as hidden, c.seed as seed, coalesce(d.status::text, 'draft') as "dayStatus",
            array_agg(v.question_id::text order by r.round_no) as "questionIds"
     from public.schedule_slots s
     join public.challenges c on c.id = s.challenge_id
     join public.challenge_rounds r on r.challenge_id = c.id
     join public.question_versions v on v.id = r.question_version_id
     left join public.schedule_days d on d.schedule_date = s.schedule_date
     where s.schedule_date between $1::date and $2::date
     group by 1, 2, 3, 4, 5, 6, 7 order by 1`,
    [from, to],
  );
  return rows as ScheduledDay[];
}

export const toDayRounds = (days: readonly ScheduledDay[]): DayRounds => new Map(days.map((d) => [d.date, d.questionIds]));
