export const DEFAULT_MIX = [0.86, 0.57, 0.72] as const;
export const AUDIO_VERSION = 1;
export const SETTINGS_KEY = "hold-edition-settings";

// Apply old switches only to records which have never had per-channel levels.
// A saved zero may be intentional, so recovery is always a player's choice.
export function audioPreferences(saved: {
  audioVersion?: number;
  sound?: unknown;
  profile?: unknown;
  mix?: unknown;
  ambient?: unknown;
  fx?: unknown;
}) {
  const levels = Array.isArray(saved.mix) ? saved.mix : null;
  const mix = DEFAULT_MIX.map((normal, i) => {
    if (!levels && !saved.audioVersion && (i === 0 ? saved.fx : saved.ambient) === false) return 0;
    const value = levels?.[i];
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : normal;
  });
  return {
    audioVersion: AUDIO_VERSION,
    sound: saved.sound !== false,
    profile: saved.profile === 1 || saved.profile === 2 ? saved.profile : 0,
    mix,
    // Older editions should read the migrated levels without re-applying a mute.
    fx: true,
    ambient: true,
  };
}
