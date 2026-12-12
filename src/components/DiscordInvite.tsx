import { useTranslation } from 'react-i18next';
import { isPortal } from '@/lib/portal';

/** Invite link for the Kliminate Discord companion bot (discord-bot/): daily post, server board, streaks. */
export const DISCORD_BOT_INVITE = 'https://discord.com/oauth2/authorize?client_id=1580635916769296424&scope=bot+applications.commands&permissions=19456';

/** "Add Kliminate to your Discord": a server that adds the bot gets the puzzle posted every day (Ahmad 2026-12-10). */
function DiscordInviteImpl({ className = '', label }: { className?: string; label?: string }) {
  const { t } = useTranslation();
  return (
    <a href={DISCORD_BOT_INVITE} target="_blank" rel="noreferrer noopener" className={className} data-testid="discord-invite">
      {label ?? t('discord.add')}
    </a>
  );
}

/** Hidden in portal builds: portals forbid links to the game elsewhere. */
export const DiscordInvite = (isPortal ? () => null : DiscordInviteImpl) as typeof DiscordInviteImpl;
