// A phone as a source: it locks on its live screen only while a recording or a stream runs, and OneClick steers its camera.
import { useEffect } from 'react';
import type { LivePhone } from '../../editor/liveTools';
import { Button, Note, Row, Section, Segmented, Select, SliderRow, SwitchRow } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';
import type { Record_ } from './useRecord';

/** The phones on the layers of this recording. */
const usedPhones = (ed: Editor, rec: Record_) => ed.studio.sources.filter((s) => s.phone && rec.tracks.some((t) => t.source?.device === s.id)).map((s) => s.phone!);

/**
 * Before the start, the phone only sends its picture and stays free. When the recording or the stream starts, it locks on
 * its live screen, so nothing on it changes the picture by accident. After the end it is free again.
 */
export function usePhoneAir(ed: Editor, rec: Record_, busy: boolean) {
  const ids = usedPhones(ed, rec).filter((p) => p.on).map((p) => p.id).join(',');
  useEffect(() => {
    const list = ids ? ids.split(',') : [];
    for (const id of list) ed.live.airLive(id, busy);
    return () => { if (busy) for (const id of list) ed.live.airLive(id, false); };
  }, [busy, ids]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The controls of the camera of one phone, in Properties. */
export function PhoneControls({ ed, phone, busy }: { ed: Editor; phone: LivePhone; /** A recording or a stream runs. */ busy: boolean }) {
  const steer = (c: Parameters<Editor['live']['steerLive']>[1]) => ed.live.steerLive(phone.id, c);
  const cam = phone.camera;
  const off = !phone.on;
  return (
    <Section title="Phone camera">
      {busy && phone.held && (
        <Note role="status">
          {phone.name} is paused on the phone. <Button icon="play" onClick={() => ed.live.airLive(phone.id, true)}>Resume</Button>
        </Note>
      )}
      <Row label="Camera">
        <Segmented label="Camera of the phone" options={['back', 'front'] as const} render={(v) => (v === 'front' ? 'Front' : 'Back')}
          value={phone.front ? 'front' : 'back'} onChange={(facing) => !off && steer({ facing })} />
      </Row>
      {cam ? (
        <>
          {cam.maxZoom !== undefined && cam.maxZoom > 1 && (
            <SliderRow label="Zoom" min={10} max={Math.round(cam.maxZoom * 10)} value={Math.round((cam.zoom ?? 1) * 10)} normal={10} onChange={(v) => steer({ zoom: v / 10 })} />
          )}
          <SliderRow label="Brightness" min={-100} max={100} value={Math.round((cam.ev ?? 0) * 100)} normal={0} onChange={(v) => steer({ ev: v / 100 })} />
          {!!cam.wbChoices?.length && (
            <Row label="White balance"><Select label="White balance of the phone" value={cam.wb ?? cam.wbChoices[0]} options={cam.wbChoices.map((w) => [w, w] as const)} onChange={(wb) => steer({ wb })} /></Row>
          )}
          {!!cam.filters?.length && (
            <Row label="Look"><Select label="Look of the phone" value={cam.filter ?? cam.filters[0].value} options={cam.filters.map((f) => [f.value, f.label] as const)} onChange={(filter) => steer({ filter })} /></Row>
          )}
          <SwitchRow label="Lock focus" on={!!cam.focusLocked} onChange={(focusLock) => steer({ focusLock })} />
        </>
      ) : (
        <p className="hint">Open the camera in CreatorCam to steer zoom, brightness and the look from here.</p>
      )}
    </Section>
  );
}
