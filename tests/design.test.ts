import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-ignore a plain script without types
import { check, checkCode, checkCss } from '../scripts/check-design.mjs';

const known = new Set(['--line', '--space-8']);
const css = (text: string): string[] => checkCss('src/design/components.css', text, known);
const code = (text: string): string[] => checkCode('src/editor/New.tsx', text, { classes: new Set(['btn', 'ibtn']), icons: new Set(['play']) });

test('design: the code of the app follows the system', () => assert.deepEqual(check(), []));

test('design: values outside the tokens are found in styles', () => {
  for (const bad of ['color: #fff', 'color: white', 'background: rgba(0, 0, 0, .5)', 'border: 1px solid red', 'font-size: 13px', 'font: 12px Arial', 'font-family: Arial',
    'border-radius: 8px', 'padding: 8px 12px', 'gap: 6px', 'color: var(--nothing)', 'color: crimson', 'color: var(--line, #fff)', 'filter: drop-shadow(0 0 2px black)',
    '--mine: red', 'color: color(display-p3 1 0 0)', 'padding: 1.5em', 'padding: 100px', 'padding: 32px 7px', 'margin: 13px', 'margin-top: 1rem']) assert.equal(css(`.a { ${bad}; }`).length, 1, bad);
  for (const good of ['color: var(--line)', 'border: 1px solid var(--line)', 'padding: var(--space-8) 0', 'border-radius: 50%', 'width: 14px', 'white-space: nowrap', 'margin: -5px 0 0 1px', 'padding: 0 36px 0 0', 'margin: 0 auto', 'animation: tan 1s'])
    assert.deepEqual(css(`.a { ${good}; }`), [], good);
  assert.deepEqual(css('/* color: #fff; */'), []);
});

test('design: own controls, colors, icons and classes are found in code', () => {
  for (const bad of ["const a = '#FF0000';", '<select>', '<input type="range" />', '<input type="checkbox" />', "import { X } from 'lucide-react';", "import './own.css';",
    '<p style={{ color: "red" }} />', '<p style={{ padding: 8 }} />', '<Icon name="nothing" />', '<IconButton icon="nothing" />', '<p className="invented" />', "<p className={`btn invented ${n}`} />", "<p className={on ? 'invented' : 'btn'} />",
    "<input type='range' />", '<input type={"checkbox"} />', "import s from './own.module.scss';", "import { FaPlay } from 'react-icons/fa';", "import Play from 'lucide-react/dist/esm/icons/play';",
    "<style>{'.a { top: 0 }'}</style>", "<p style={{ color: on ? 'red' : x }} />", '<p style={{ fontSize: big ? 20 : size }} />', "const s = { padding: 8 }; const a = <p style={s} />;", "el.style.background = 'white';",
    '<Icon size={14} name="nothing" />', '<IconButton label="Go" icon="nothing" />', '<><input accept="video/*,image/*" /><select /></> /* end */'])
    assert.equal(code(bad).length, 1, bad);
  for (const good of ['<p style={{ left: x, width }} />', '<Icon name="play" />', '<p className="btn" />', '<p className={`btn btn--${kind}`} />', '// a note about #123456', 'const a = `rgb(${r}, ${g}, ${b})`;', "<p className={`btn ${on ? 'ibtn' : ''}`} />", '<p style={{ color: item.color, padding: 0 }} />'])
    assert.deepEqual(code(good), [], good);
  assert.equal(checkCode('src/engine/new.ts', "import './own.css'; const red = '#FF0000';", { classes: new Set(), icons: new Set() }).length, 1, 'plain code files are checked too');
});
