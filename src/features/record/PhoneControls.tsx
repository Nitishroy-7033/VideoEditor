// The camera of a phone, steered from OneClick. When the phone locks is in usePhoneAir of liveTools.ts.
import type { LivePhone } from '../../editor/liveTools';
import { Button, Note, Row, Section, Segmented, Select, SliderRow, SwitchRow } from '../../editor/ui';
import type { Editor } from '../../editor/useEditor';

/** The controls of the camera of one phone, in Properties. */
export function PhoneControls({ ed, phone, busy }: { ed: Editor; phone: LivePhone; /** A recording runs. */ busy: boolean }) {
  const steer = (c: Parameters<Editor['live']['steerLive']>[1]) => ed.live.steerLive(phone.id, c);
  const cam = phone.camera;
  const off = !phone.on;
  return (
    <Section title="Phone camera">
      {phone.held && (
        <Note role="status">
          {phone.name} is paused on the phone. <Button icon="play" onClick={() => ed.live.airLive(phone.id, true)}>Resume</Button>
        </Note>
      )}
      {phone.onlyLocked && (
        <Note role="status">
          This version of CreatorCam sends its picture only while the phone is locked. Update CreatorCam on the phone to get a preview without the lock.{' '}
          <Button icon={phone.onAir ? 'unlock' : 'lock'} disabled={off || busy} onClick={() => ed.live.airLive(phone.id, !phone.onAir)}>{phone.onAir ? 'Unlock phone' : 'Lock and show'}</Button>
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
