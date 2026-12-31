// Bundles of settings: one choice sets the recording and the stream together. Pure, so it can be tested without a screen.

export type BundleId = 'light' | 'balanced' | 'smooth' | 'studio';
/** What a bundle sets of a recording. `size` 0: as large as the source. */
export interface RecordPart { size: 0 | 720 | 1080 | 1440 | 2160; fps: 24 | 30 | 50 | 60; quality: 'standard' | 'high' | 'best' | 'custom' }
/** What a bundle sets of a stream. Without `size` and `fps`: those of the quality. */
export interface LivePart { quality: 'easy' | 'good' | 'smooth' | 'sharp'; size?: 720 | 1080 | 1440 | 2160; fps?: 30 | 60; mbit?: number }

export interface Bundle { id: BundleId; name: string; hint: string; record: Pick<RecordPart, 'size' | 'fps' | 'quality'>; live: LivePart }
export const BUNDLES: readonly Bundle[] = [
  { id: 'light', name: 'Light', hint: 'For a slow computer or slow internet. 720p, 30 frames', record: { size: 720, fps: 30, quality: 'standard' }, live: { quality: 'easy' } },
  { id: 'balanced', name: 'Balanced', hint: 'Sharp and safe for most streams. 1080p, 30 frames', record: { size: 1080, fps: 30, quality: 'high' }, live: { quality: 'good' } },
  { id: 'smooth', name: 'Smooth', hint: 'For games and fast moves. 1080p, 60 frames', record: { size: 1080, fps: 60, quality: 'high' }, live: { quality: 'smooth' } },
  { id: 'studio', name: 'Studio', hint: 'The best picture. Recording as large as the source, stream in 1440p', record: { size: 0, fps: 60, quality: 'best' }, live: { quality: 'smooth', size: 1440, fps: 60 } },
];

/** What is changed when a bundle is chosen. The rest of the settings stays. */
export function applyBundle(id: BundleId): { record: Bundle['record']; live: Required<Pick<LivePart, 'quality'>> & Pick<LivePart, 'size' | 'fps' | 'mbit'> & { chosen: true } } {
  const b = BUNDLES.find((x) => x.id === id)!;
  return { record: { ...b.record }, live: { quality: b.live.quality, size: b.live.size, fps: b.live.fps, mbit: undefined, chosen: true } };
}

/** The bundle that the settings are now, or "custom" when any part differs from all of them. */
export function bundleOf(record: Pick<RecordPart, 'size' | 'fps' | 'quality'>, live: LivePart): BundleId | 'custom' {
  const found = BUNDLES.find((b) => b.record.size === record.size && b.record.fps === record.fps && b.record.quality === record.quality
    && b.live.quality === live.quality && b.live.size === live.size && b.live.fps === live.fps && live.mbit === undefined);
  return found?.id ?? 'custom';
}
