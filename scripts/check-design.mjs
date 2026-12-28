// Finds code that does not follow the design system. Run: npm run check:design. The rules are explained in DESIGN.md.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOKENS = 'src/design/tokens.css';
const CONTROLS = 'src/editor/ui.tsx';
const ICONS = 'src/components/Icon.tsx';
/** The only places for styles. A new style file would escape from the system. */
const STYLES = [TOKENS, 'src/design/index.css', 'src/design/base.css', 'src/design/components.css', 'src/design/motion.css', 'src/design/gallery.css', 'src/styles/editor.css', 'src/site/site.css'];
/** Colors in here are content of a video (texts, filters, green screen), not the look of the app. */
const CONTENT = ['src/data/', 'src/engine/', 'src/model/'];
/** These cannot read CSS, so they repeat the color of the page. */
const COPIES = ['index.html', 'public/popout.html', 'electron/main.cjs', 'capacitor.config.ts'];

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(\s*[\d.]|\bcolor\(\s*[a-z]/i;
const NAMES = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate
  coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgr[ae]y darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid
  darkred darksalmon darkseagreen darkslateblue darkslategr[ae]y darkturquoise darkviolet deeppink deepskyblue dimgr[ae]y dodgerblue firebrick floralwhite
  forestgreen fuchsia gainsboro ghostwhite gold goldenrod gr[ae]y green greenyellow honeydew hotpink indianred indigo ivory khaki lavender lavenderblush
  lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgr[ae]y lightgreen lightpink lightsalmon lightseagreen lightskyblue
  lightslategr[ae]y lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
  mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab
  orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategr[ae]y snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.trim().split(/\s+/);
const NAMED = new RegExp(`(?<![\\w-])(?:${NAMES.join('|')})(?![\\w-])`, 'i');
/** Places where a word can be a color. In others it is a name, for example of an animation. */
const COLORED = /^--|color|background|border|shadow|outline|fill|stroke|filter|decoration/;
const STYLE_FILE = /\.(?:css|scss|sass|less|styl)(?:\?.*)?$/;
const OTHER_ICONS = /^(?:lucide|react-icons|@heroicons|@phosphor-icons|phosphor-react|@tabler\/icons|@radix-ui\/react-icons|@fortawesome|@mui\/icons|feather-icons|react-feather)/;
const LOADS_STYLES = { 'src/main.tsx': /^(?:\.\/design\/index|dockview-react\/dist\/styles\/dockview)\.css$/, 'src/design/main.tsx': /^\.\/index\.css$/, 'src/design/gallery.tsx': /^\.\/(?:gallery\.css|tokens\.css\?raw)$/, 'src/site/main.tsx': /^(?:\.\.\/design\/index|\.\/site)\.css$/ };
/** Looks that belong in a class. Places and sizes (left, width, transform) may be calculated in the code. */
const LOOKS = /^(?:color|background(?:Color)?|font(?:Size|Family|Weight)?|lineHeight|letterSpacing|padding\w*|margin\w*|gap|rowGap|columnGap|border\w*|outline\w*|boxShadow|textShadow|fill|stroke)$/;
const INSTEAD = { range: '<Range> or <SliderRow>', checkbox: '<Switch> or <SwitchRow>', radio: '<Segmented>', color: '<ColorField>' };

const blank = (text) => text.replace(/[^\n]/g, ' ');
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, blank);
const lineOf = (text, at) => text.slice(0, at).split('\n').length;

/** Every declaration of a style file, with its line. */
function* declarations(css) {
  for (const m of css.matchAll(/(?<=[{;]\s*)(--[\w-]+|[a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) yield { name: m[1], value: m[2].trim(), at: m.index };
}

export function checkCss(file, source, known) {
  const css = noComments(source);
  const found = [];
  const say = (at, text) => found.push(`${file}:${lineOf(css, at)} ${text}`);
  for (const m of css.matchAll(/var\((--[\w-]+)/g)) {
    if (!known.has(m[1])) say(m.index, `${m[1]} does not exist. Use a token from ${TOKENS}`);
  }
  if (file === TOKENS) return found;
  for (const { name, value, at } of declarations(css)) {
    // Only the name of a token goes away. The fallback in var(--name, #fff) is a raw value like any other.
    const bare = value.replace(/var\(\s*--[\w-]+|url\([^)]*\)/g, '');
    if (COLOR.test(bare) || (COLORED.test(name) && NAMED.test(bare))) say(at, `raw color in "${name}: ${value}". Use a color token`);
    if (name === 'font-size' && !/^(var\(--type-[\w-]+\)|inherit)$/.test(value)) say(at, `"font-size: ${value}". Use var(--type-...)`);
    if (name === 'font' && value !== 'inherit' && (!/var\(--type-/.test(value) || /\d(px|r?em)/.test(bare))) say(at, `"font: ${value}". Use var(--type-...) and var(--font...)`);
    if (name === 'font-family' && !/^(var\(--font|inherit)/.test(value)) say(at, `"font-family: ${value}". Use var(--font) or var(--font-mono)`);
    if (/^border(-\w+)*-radius$/.test(name) && /(?<![\w.])(?!0\b)[\d.]+(px|r?em)/.test(bare)) say(at, `"${name}: ${value}". Use var(--radius-...)`);
    // 32 and 36 pixels are the room for the grab button of a panel (Dock.tsx), not a step of the space scale.
    if (/^(padding|gap|row-gap|column-gap)/.test(name) && /(?<![\w.-])(?!0(?![.\d]))[\d.]+(px|r?em)/.test(bare.replace(/(?<![\w.-])3[26]px/g, ''))) say(at, `"${name}: ${value}". Use var(--space-...)`);
    // One or two pixels, and less than nothing, put a thing in its exact place.
    if (/^margin/.test(name) && /(?<![\w.-])(?:(?:[3-9]|[1-9]\d+)(?:\.\d+)?px|(?!0r?em)[\d.]+r?em)/.test(bare)) say(at, `"${name}: ${value}". Use var(--space-...)`);
  }
  return found;
}

/** The fixed values an expression can have: a literal, both sides of a condition, the second side of ?? and ||. */
function literals(node) {
  if (!node) return [];
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return [node];
  if (ts.isPrefixUnaryExpression(node)) return literals(node.operand);
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isBinaryExpression(node) && /^(\|\||\?\?|&&)$/.test(node.operatorToken.getText())) return [...literals(node.left), ...literals(node.right)];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isJsxExpression(node)) return literals(node.expression);
  return [];
}

/** The whole class names of a className. Of a template only the words that stand alone are sure. */
function classWords(node) {
  if (node && (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node))) return classWords(node.expression);
  if (node && ts.isConditionalExpression(node)) return [...classWords(node.whenTrue), ...classWords(node.whenFalse)];
  const split = (text) => text.split(/\s+/).filter(Boolean);
  if (!node || !ts.isTemplateExpression(node)) return literals(node).flatMap((l) => split(l.text));
  const words = [];
  let before = node.head.text;
  let open = false; // the text before continues a word that began in ${...}
  for (const span of [...node.templateSpans, null]) {
    const after = span?.literal.text ?? '';
    const alone = (text, first, last) => split(text).filter((_, i, all) => !(first && i === 0 && !/^\s/.test(text)) && !(last && i === all.length - 1 && !/\s$/.test(text)));
    words.push(...alone(before, open, !!span));
    if (span && (/\s$/.test(before) || (!before && !open)) && (!after || /^\s/.test(after))) words.push(...classWords(span.expression));
    before = after;
    open = true;
  }
  return words;
}

export function checkCode(file, source, known) {
  const found = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const say = (node, text) => found.push(`${file}:${lineOf(source, node.getStart())} ${text}`);
  const content = CONTENT.some((c) => file.startsWith(c));
  const looks = new Set(); // names of objects that are given to style={...}

  const load = (node, name) => {
    if (STYLE_FILE.test(name) && !LOADS_STYLES[file]?.test(name)) say(node, `import of ${name}. Styles are loaded only by src/design/index.css`);
    if (OTHER_ICONS.test(name) && file !== ICONS) say(node, `icons come from <Icon>. Add the new one to ${ICONS}`);
  };
  const look = (node, name, value) => {
    const fixed = LOOKS.test(name) && literals(value).find((l) => !/^(0|none|inherit|transparent|)$/.test(l.text));
    if (fixed && !COLOR.test(fixed.text)) say(node, `fixed inline style "${name}: ${fixed.text}". Use a class`); // a raw color is told by itself
  };
  const lookObject = (node) => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return lookObject(node.expression);
    if (ts.isConditionalExpression(node)) { lookObject(node.whenTrue); lookObject(node.whenFalse); }
    if (ts.isIdentifier(node)) looks.add(node.text);
    if (!ts.isObjectLiteralExpression(node)) return;
    for (const p of node.properties) {
      if (ts.isPropertyAssignment(p)) look(p, p.name.text ?? '', p.initializer);
      if (ts.isSpreadAssignment(p)) lookObject(p.expression);
    }
  };
  const attribute = (node) => {
    const name = node.name.getText();
    const tag = node.parent.parent.tagName.getText();
    if (name === 'style' && node.initializer?.expression) lookObject(node.initializer.expression);
    if (name === 'type' && tag === 'input' && file !== CONTROLS) for (const l of literals(node.initializer)) if (INSTEAD[l.text]) say(node, `<input type="${l.text}">. Use ${INSTEAD[l.text]} from ${CONTROLS}`);
    if (name === 'icon' || (name === 'name' && tag === 'Icon')) for (const l of literals(node.initializer)) if (!known.icons.has(l.text)) say(node, `icon "${l.text}" is not in ${ICONS}`);
    if (name === 'className') for (const w of classWords(node.initializer)) if (!known.classes.has(w)) say(node, `class "${w}" has no style`);
  };
  const walk = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) load(node, node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText() === 'require') && node.arguments[0]?.text) load(node, node.arguments[0].text);
    if (!content && (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node))) {
      const raw = node.text.match(COLOR);
      if (raw) say(node, `raw color ${raw[0]}. Use a class with a color token, or put content colors in src/data/catalog.ts`);
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (tag === 'select' && file !== CONTROLS) say(node, `<select>. Use <Select> from ${CONTROLS}`);
      if (tag === 'style') say(node, '<style>. Put it in src/design/components.css or src/styles/editor.css');
    }
    if (ts.isJsxAttribute(node)) attribute(node);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left)
      && ts.isPropertyAccessExpression(node.left.expression) && node.left.expression.name.text === 'style') look(node, node.left.name.text, node.right);
    ts.forEachChild(node, walk);
  };
  walk(tree);
  const constants = (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer && (looks.has(node.name.getText()) || /CSSProperties/.test(node.type?.getText() ?? ''))) lookObject(node.initializer);
    ts.forEachChild(node, constants);
  };
  constants(tree);
  return found;
}

const read = (file) => readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
const filesIn = (dir) => readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile()).map((f) => relative(ROOT, join(f.parentPath, f.name)).replaceAll('\\', '/'));

export function check() {
  const files = filesIn('src');
  const sheets = files.filter((f) => STYLE_FILE.test(f));
  const code = files.filter((f) => /\.tsx?$/.test(f));
  const css = sheets.map((f) => noComments(read(f))).join('\n');
  const ts = code.map(read).join('\n');
  // Custom properties are defined in a style file, or set by the code for one element.
  const vars = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...ts.matchAll(/['"](--[\w-]+)['"]/g)].map((m) => m[1]));
  const classes = new Set([...css.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]));
  const icons = new Set([...read(ICONS).split('const ICONS')[1].split('};')[0].matchAll(/(\w+):/g)].map((m) => m[1]));

  const found = [
    ...sheets.filter((f) => !STYLES.includes(f)).map((f) => `${f}:1 new style file. Put shared controls in src/design/components.css and places in src/styles/editor.css`),
    ...sheets.flatMap((f) => checkCss(f, read(f), vars)),
    ...code.flatMap((f) => checkCode(f, read(f), { classes, icons })),
  ];
  const page = read(TOKENS).match(/--app:\s*(#\w+)/)[1];
  for (const file of COPIES) for (const m of read(file).matchAll(/#[0-9a-f]{6}\b/gi)) if (m[0] !== page) found.push(`${file}:1 ${m[0]} has to be ${page}, the --app color of ${TOKENS}`);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = check();
  if (found.length) {
    console.error(`${found.join('\n')}\n\n${found.length} place${found.length > 1 ? 's do' : ' does'} not follow the design system. See DESIGN.md.`);
    process.exit(1);
  }
  console.log('The code follows the design system.');
}
