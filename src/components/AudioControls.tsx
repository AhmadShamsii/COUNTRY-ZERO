import { useTranslation } from 'react-i18next';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useAudio } from '@/lib/audio';

/**
 * Compact audio controls for the top bar: a speaker button that mutes or unmutes everything at once,
 * and a small menu with separate music and sound-effect switches and volumes. Keyboard accessible.
 */
export function AudioControls() {
  const { t } = useTranslation();
  const muted = useAudio((s) => s.muted);
  const music = useAudio((s) => s.music);
  const effects = useAudio((s) => s.effects);
  const musicVolume = useAudio((s) => s.musicVolume);
  const effectsVolume = useAudio((s) => s.effectsVolume);
  const achievementSounds = useAudio((s) => s.achievementSounds);
  const set = useAudio((s) => s.set);
  const toggleMute = useAudio((s) => s.toggleMute);
  const label = muted ? t('audio.unmute') : t('audio.mute');
  return (
    <div className="flex items-center rounded-xl ring-1 ring-fg/15" data-testid="audio-controls">
      <button
        type="button"
        onClick={toggleMute}
        aria-pressed={!muted}
        aria-label={label}
        title={label}
        className="grid h-8 w-8 place-items-center rounded-s-xl sm:h-9 sm:w-9 text-[var(--text)] hover:bg-fg/10"
        data-testid="sound-toggle"
        data-muted={muted ? '1' : '0'}
      >
        <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 5 6 9H2v6h4l5 4V5z" />
          {muted ? <path d="m22 9-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />}
        </svg>
      </button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="grid h-8 w-5 place-items-center rounded-e-xl sm:h-9 sm:w-6 border-s border-fg/15 text-[var(--muted)] hover:bg-fg/10" aria-label={t('audio.settings')} data-testid="audio-menu">
          <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
            <path d="M1 3h8L5 8z" />
          </svg>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 space-y-1 rounded-2xl bg-[var(--panel-solid)] p-3 text-sm text-[var(--text)] shadow-xl ring-1 ring-fg/15">
            <DropdownMenu.CheckboxItem
              checked={!muted}
              onCheckedChange={() => toggleMute()}
              onSelect={(e) => e.preventDefault()}
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 font-semibold outline-none data-[highlighted]:bg-fg/10"
              data-testid="audio-all"
            >
              {t('audio.all')} <Switch on={!muted} />
            </DropdownMenu.CheckboxItem>
            <DropdownMenu.CheckboxItem
              checked={music}
              onCheckedChange={(v) => set({ music: v })}
              onSelect={(e) => e.preventDefault()}
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 outline-none data-[highlighted]:bg-fg/10"
              data-testid="audio-music"
            >
              {t('audio.music')} <Switch on={music} />
            </DropdownMenu.CheckboxItem>
            <Volume label={t('audio.musicVolume')} value={musicVolume} disabled={!music || muted} onChange={(v) => set({ musicVolume: v })} />
            <DropdownMenu.CheckboxItem
              checked={effects}
              onCheckedChange={(v) => set({ effects: v })}
              onSelect={(e) => e.preventDefault()}
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 outline-none data-[highlighted]:bg-fg/10"
              data-testid="audio-effects"
            >
              {t('audio.effects')} <Switch on={effects} />
            </DropdownMenu.CheckboxItem>
            <Volume label={t('audio.effectsVolume')} value={effectsVolume} disabled={!effects || muted} onChange={(v) => set({ effectsVolume: v })} />
            <DropdownMenu.CheckboxItem
              checked={achievementSounds}
              onCheckedChange={(v) => set({ achievementSounds: v })}
              onSelect={(e) => e.preventDefault()}
              className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-2 outline-none data-[highlighted]:bg-fg/10"
              data-testid="audio-achievements"
            >
              {t('audio.achievements')} <Switch on={achievementSounds} />
            </DropdownMenu.CheckboxItem>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative inline-block h-5 w-9 rounded-full transition ${on ? 'bg-[var(--primary)]' : 'bg-fg/20'}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'start-[1.1rem]' : 'start-0.5'}`} />
    </span>
  );
}

function Volume({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (v: number) => void }) {
  return (
    <label className={`flex items-center gap-2 px-2 pb-1 text-xs text-[var(--muted)] ${disabled ? 'opacity-50' : ''}`}>
      <span className="w-14 shrink-0">{label}</span>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={Math.round(value * 100)}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        onKeyDown={(e) => e.stopPropagation()}
        className="w-full accent-[var(--primary)]"
      />
    </label>
  );
}
