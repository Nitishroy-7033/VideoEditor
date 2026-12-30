// The choice of a bundle at the top of the settings of a recording and of a stream. One click sets both.
import { Icon } from '../../components/Icon';
import { Button } from '../../editor/ui';
import { BUNDLES, bundleOf, type BundleId, type LivePart, type RecordPart } from './bundles';

const ICON: Record<BundleId, string> = { light: 'down', balanced: 'adjust', smooth: 'speed', studio: 'star' };

/** `onAuto`: picks what fits this computer and this internet. */
export function BundlePicker({ record, live, onPick, onAuto }: { record: Pick<RecordPart, 'size' | 'fps' | 'quality'>; live: LivePart; onPick(id: BundleId): void; onAuto?(): void }) {
  const now = bundleOf(record, live);
  return (
    <div className="bundles">
      <div className="cards cards--2" role="radiogroup" aria-label="Bundle">
        {BUNDLES.map((b) => (
          <button key={b.id} type="button" role="radio" aria-checked={now === b.id} className={`card-btn${now === b.id ? ' is-active' : ''}`} onClick={() => onPick(b.id)}>
            <Icon name={ICON[b.id]} />{b.name}<small>{b.hint}</small>
          </button>
        ))}
      </div>
      <div className="bundles__foot">
        <span className="hint">{now === 'custom' ? 'Custom: you changed a setting below.' : 'Sets the recording and the stream together. Change any detail below.'}</span>
        {onAuto && <Button icon="wand" onClick={onAuto}>Pick for me</Button>}
      </div>
    </div>
  );
}
