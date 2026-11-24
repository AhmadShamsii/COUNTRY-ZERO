import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

const UPDATED = 'November 24, 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-xl text-[var(--text)]">{title}</h2>
      {children}
    </section>
  );
}

/** Privacy policy. Written in plain English to match what the game actually stores (see supabase/migrations). */
export default function PrivacyPage() {
  return (
    <article dir="ltr" lang="en" className="mx-auto max-w-2xl space-y-6 px-4 py-10 leading-relaxed text-[var(--muted)]">
      <header className="space-y-1">
        <h1 className="font-display text-3xl text-[var(--text)]">Privacy Policy</h1>
        <p className="text-sm">Last updated: {UPDATED}</p>
      </header>

      <p>
        Country Zero is a free daily geography game. We collect as little as we can: only what the game needs to work, to
        keep your progress and to make the game better. We do not sell your data, we do not show ads and we do not use
        third-party advertising or tracking cookies.
      </p>

      <Section title="What we collect">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Guest play.</strong> When you first play, we create an anonymous guest account so your games and
            score can be saved. It has no name or email attached.
          </li>
          <li>
            <strong>Account (optional).</strong> If you sign up, we store your email address, a securely hashed password
            and the display name you choose. Your display name can appear on the public leaderboard.
          </li>
          <li>
            <strong>Game data.</strong> Your games, answers, scores, times, streaks, language, time zone and settings.
          </li>
          <li>
            <strong>Usage events.</strong> Simple events such as "game started", "language changed" or "results shared",
            linked to your guest or account id or to a random id stored in your browser. We use them to count players
            and improve the game. We also note which site sent you to us, if any.
          </li>
          <li>
            <strong>Messages you send us.</strong> Feedback, contact messages and "should something else count?"
            reports, plus the contact details you choose to include.
          </li>
          <li>
            <strong>Technical logs.</strong> Our hosting and database providers keep standard server logs (such as IP
            address, browser type and time of request) for security and reliability.
          </li>
        </ul>
      </Section>

      <Section title="Cookies and local storage">
        <p>
          We do not use advertising or analytics cookies. Your browser's local storage keeps your sign-in session, a
          random id, and your language, theme and sound settings, so the game works and remembers you. Clearing your
          browser data removes them (and a guest's progress with them).
        </p>
      </Section>

      <Section title="How we use it">
        <p>
          To run the game, save your progress, show leaderboards and statistics, answer your messages, prevent abuse and
          cheating, and understand which features people use. Our legal basis is providing the service you asked for and
          our legitimate interest in running and improving it.
        </p>
      </Section>

      <Section title="Who we share it with">
        <p>We share data only with the services that run Country Zero for us:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Supabase (database and sign-in), with servers in India.</li>
          <li>Cloudflare (website hosting and delivery).</li>
          <li>An email provider, only to send account emails and to deliver your messages to us.</li>
        </ul>
        <p>We may also disclose data if the law requires it.</p>
      </Section>

      <Section title="How long we keep it">
        <p>
          We keep account and game data while your account exists. Guest accounts that are not used for a long time may
          be deleted. Usage events and messages are kept only as long as they are useful, and logs are kept for a short
          time by our providers.
        </p>
      </Section>

      <Section title="Your choices and rights">
        <p>
          You can play without an account. You can ask us to see, correct, export or delete your data at any time
          through the <Link to="/" className="underline">Contact</Link> form on the home page. Depending on where you
          live (for example under the GDPR or CCPA), you may also have the right to object or to complain to your data
          protection authority.
        </p>
      </Section>

      <Section title="Children">
        <p>
          Country Zero is suitable for all ages but is not directed at children under 13, and we do not knowingly collect
          personal data from them. If you believe a child has given us personal data, contact us and we will delete it.
        </p>
      </Section>

      <Section title="Security">
        <p>
          Data is sent over encrypted connections, passwords are hashed, and access to stored data is restricted by
          database rules. No system is perfectly secure, but we work to protect your information.
        </p>
      </Section>

      <Section title="Changes">
        <p>
          If we change this policy we will update the date above. Important changes will be shown in the game.
        </p>
      </Section>

      <p>
        <Link to="/" className="underline">Back to the game</Link>
      </p>
    </article>
  );
}
