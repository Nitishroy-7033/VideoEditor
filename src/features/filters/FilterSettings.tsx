// The filters of one source in the record view: its voice and its colors in the scene that is shown.
import { PlugList } from '../../editor/plugList';
import { newEffect } from '../../model/effects';
import { Button, Row, Section, Select, SliderRow, SwitchRow } from '../../editor/ui';
import { usePlugins } from '../../editor/usePlugins';
import { isOnCard } from '../../engine/fx';
import { offered, plugged } from '../../model/plugins';
import { listed } from '../../model/plugs';
import type { PictureFilter, SourceFilters, VoiceFilter } from '../../model/project';
import { isPlain, isQuiet, LOOKS, NO_PICTURE, NO_VOICE, strengthOf, voiceOf, VOICES, type VoiceKind } from './filters';

export function FilterSettings({ picture, sound, filters, onChange }: {
  picture: boolean; sound: boolean; filters?: SourceFilters; onChange(next: SourceFilters | undefined): void;
}) {
  usePlugins();
  const voice = filters?.voice ?? NO_VOICE;
  const colors = filters?.picture ?? NO_PICTURE;
  /** Nothing is kept for a part that changes nothing. */
  const put = (next: SourceFilters) => {
    const kept = { ...(!isQuiet(next.voice) && { voice: next.voice }), ...(!isPlain(next.picture) && { picture: next.picture }), ...(next.effects && { effects: next.effects }), ...(next.plugs && { plugs: next.plugs }) };
    onChange(Object.keys(kept).length ? kept : undefined);
  };
  const setVoice = (v: Partial<VoiceFilter>) => put({ ...filters, voice: { ...voice, ...v } });
  const setColors = (p: Partial<PictureFilter>) => put({ ...filters, picture: { ...colors, ...p } });
  const amount = (label: string, key: Exclude<keyof PictureFilter, 'look'>, tone?: 'temp') => (
    <SliderRow label={label} value={colors[key]} normal={0} tone={tone} onChange={(v) => setColors({ [key]: v })} />
  );
  /** Background blur comes from a plugin, because it needs to find the person. */
  const blur = [...plugged.effects.keys()].find((k) => k.includes('background-blur'));
  const own = strengthOf(voice);
  const normal = strengthOf({ ...voice, denoise: undefined, gate: undefined, press: undefined, limit: undefined });
  const strength = (label: string, key: keyof typeof own) => (
    <SliderRow label={label} min={0} max={100} value={own[key]} normal={normal[key]} onChange={(v) => setVoice({ [key]: v === normal[key] ? undefined : v })} />
  );
  return (
    <>
      {sound && (
        <Section title="Voice" onReset={isQuiet(filters?.voice) ? undefined : () => put({ ...filters, voice: undefined })}>
          <Row label="Preset"><Select label="Voice preset" value={voice.preset} options={VOICES} onChange={(k) => setVoice({ ...voiceOf(k as VoiceKind), denoise: undefined, gate: undefined, press: undefined, limit: undefined })} /></Row>
          <SwitchRow label="Noise removal" on={voice.noise} onChange={(noise) => setVoice({ noise })} />
          {voice.noise && strength('Strength', 'denoise')}
          {voice.noise && strength('Quiet gate', 'gate')}
          <SwitchRow label="Low cut" on={voice.low} onChange={(low) => setVoice({ low })} />
          <SwitchRow label="Even level" on={voice.even} onChange={(even) => setVoice({ even })} />
          {voice.even && strength('Compressor', 'press')}
          {voice.even && strength('Limiter', 'limit')}
          <SwitchRow label="Clear voice" on={voice.clear} onChange={(clear) => setVoice({ clear })} />
        </Section>
      )}
      {picture && (
        <Section title="Colors" onReset={isPlain(filters?.picture) ? undefined : () => put({ ...filters, picture: undefined })}>
          <Row label="Look" tools onReset={colors.look === NO_PICTURE.look ? undefined : () => setColors({ look: NO_PICTURE.look })}><Select label="Look" value={colors.look} options={LOOKS} onChange={(look) => setColors({ look })} /></Row>
          {amount('Brightness', 'brightness')}
          {amount('Contrast', 'contrast')}
          {amount('Saturation', 'saturation')}
          {amount('Warmth', 'warmth', 'temp')}
        </Section>
      )}
      {picture && (
        <Section title="Effects" closed={!filters?.effects} onReset={filters?.effects && (() => put({ ...filters, effects: undefined }))}>
          <div className="recview__acts">
            {!filters?.effects?.some((e) => e.kind === 'key') && <Button icon="wand" onClick={() => put({ ...filters, effects: [...(filters?.effects ?? []), newEffect('key')] })}>Green screen</Button>}
            {blur && !filters?.effects?.some((e) => e.kind === blur) && <Button icon="person" onClick={() => put({ ...filters, effects: [...(filters?.effects ?? []), newEffect(blur)] })}>Blur background</Button>}
          </div>
          <PlugList kind="effects" list={filters?.effects ?? []} addLabel="Add an effect" only={isOnCard} onChange={(effects) => put({ ...filters, effects: listed(effects) })} />
        </Section>
      )}
      {sound && (!!offered('sounds').length || filters?.plugs) && (
        <Section title="Sound plugins" closed={!filters?.plugs} onReset={filters?.plugs && (() => put({ ...filters, plugs: undefined }))}>
          <PlugList kind="sounds" list={filters?.plugs ?? []} addLabel="Add a sound effect" onChange={(plugs) => put({ ...filters, plugs: listed(plugs) })} />
        </Section>
      )}
    </>
  );
}
