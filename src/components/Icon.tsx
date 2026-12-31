// The icons of the app: Lucide (ISC license). Only the ones in this list end up in the build.
// Their movement is in design/motion.css, which finds them by the class `ico--<name>`.
import type { CSSProperties } from 'react';
import { LOGO } from '../data/catalog';
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
  ArrowDownLeft, ArrowDownRight, ArrowRightFromLine, ArrowRightToLine, ArrowUpLeft, ArrowUpRight, AudioLines, Blend, Bookmark, Camera, CameraOff, Captions, Check, ChevronDown, CircleArrowDown, ChevronLeft, ChevronsLeft, ChevronUp, CircleQuestionMark, Clapperboard, Cloud, Contrast, Copy, Crop,
  Diamond, Ellipsis, Flag, ExternalLink, Eye, EyeOff, Film, FlipHorizontal2, FlipVertical2, FolderOpen, Funnel, Gauge, House, Image, Keyboard, LayoutDashboard,
  Group, GripVertical, LayoutTemplate, Link2, Link2Off, Lock, LockOpen, Magnet, Maximize2, Mic, Minimize2, Minus, MousePointer2, MoveHorizontal, Music, Palette, PanelBottom, PanelRight,
  Languages, Pause, Pencil, PenTool, PictureInPicture2, Pin, Pipette, Play, Plus, RectangleHorizontal, Redo2, Replace, Rewind, RotateCw, RotateCcw, Scissors, ScrollText, Search, Settings, Shapes, Share2, SkipBack,
  ScanFace, SkipForward, SlidersHorizontal, Snowflake, Sparkles, Square, SquareDashed, SquareSplitHorizontal, TextAlignCenter, TextAlignEnd, TextAlignJustify, TextAlignStart,
  Columns2, SplitSquareHorizontal, Images, ImagePlus, Paintbrush, PaintRoller, Rainbow, Spline,
  Target, Trash2, Type, UserRound, Undo2, UnfoldVertical, Ungroup, Upload, Volume2, VolumeX, WandSparkles, X, ZoomIn, ZoomOut, FileMusic, History, Archive, FileUp, BetweenVerticalStart, SeparatorVertical, ChevronsLeftRight, ArrowLeftRight, ArrowBigRightDash, ArrowDownToLine, SquarePlay, Star, Layers, Smartphone, ClipboardPaste, Ruler, Webcam, Monitor, Radio, type LucideIcon,
  TriangleAlert, CircleAlert, Headphones, MessagesSquare, Globe, Timer, Puzzle, Gamepad2,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  home: House, folder: FolderOpen, templates: LayoutTemplate, brand: Palette, sparkles: Sparkles, music: Music, sound: AudioLines, help: CircleQuestionMark, warn: TriangleAlert, error: CircleAlert,
  settings: Settings, back: ChevronLeft, pencil: Pencil, cloud: Cloud, share: Share2, export: Upload, panel: PanelRight, image: Image, text: Type, transitions: Blend,
  search: Search, filter: Funnel, check: Check, down: ChevronDown, update: CircleArrowDown, up: ChevronUp, crop: Crop, expand: Maximize2, shrink: Minimize2, undo: Undo2, redo: Redo2,
  split: SquareSplitHorizontal, trash: Trash2, bookmark: Bookmark, pin: Pin, mic: Mic, cursor: MousePointer2, zoomIn: ZoomIn, zoomOut: ZoomOut, lock: Lock, unlock: LockOpen,
  eye: Eye, eyeOff: EyeOff, volume: Volume2, mute: VolumeX, plus: Plus, minus: Minus, x: X, sliders: SlidersHorizontal, skipBack: SkipBack, skipFwd: SkipForward,
  star: Star, film: Film, logo: Clapperboard, wand: WandSparkles, alignLeft: TextAlignStart, alignCenter: TextAlignCenter, alignRight: TextAlignEnd, justify: TextAlignJustify,
  dropper: Pipette, rotate: RotateCw, reset: RotateCcw, speed: Gauge, captions: Captions, fade: Blend, adjust: Contrast, wheels: Palette, chevronsLeft: ChevronsLeft,
  ratio: RectangleHorizontal, stop: Square, square: Square, restore: Copy, copy: Copy, scissors: Scissors, magnet: Magnet, detach: FileMusic, flipX: FlipHorizontal2,
  flipY: FlipVertical2, dock: PanelBottom, float: PictureInPicture2, popout: ExternalLink, keyboard: Keyboard, layout: LayoutDashboard, shapes: Shapes, key: Diamond,
  grip: GripVertical, freeze: Snowflake, reverse: Rewind, replace: Replace, camera: Camera, cameraOff: CameraOff, mask: SquareDashed, more: Ellipsis, link: Link2, unlink: Link2Off, height: UnfoldVertical,
  fitWidth: MoveHorizontal, pen: PenTool, face: ScanFace, target: Target, person: UserRound, play: Play, pause: Pause, rangeIn: ArrowRightFromLine, rangeOut: ArrowRightToLine, log: ScrollText,
  cornerTL: ArrowUpLeft, cornerTR: ArrowUpRight, cornerBL: ArrowDownLeft, cornerBR: ArrowDownRight, merge: Group, unmerge: Ungroup,
  placeLeft: AlignStartVertical, placeCenter: AlignCenterVertical, placeRight: AlignEndVertical, placeTop: AlignStartHorizontal, placeMiddle: AlignCenterHorizontal, placeBottom: AlignEndHorizontal,
  language: Languages, curve: Spline, compare: SplitSquareHorizontal, beside: Columns2, falseColors: Rainbow, still: ImagePlus, stills: Images, copyGrade: Paintbrush, pasteGrade: PaintRoller,
  history: History, backup: Archive, openFile: FileUp, phone: Smartphone, paste: ClipboardPaste, ruler: Ruler, webcam: Webcam, screen: Monitor, live: Radio,
  ripple: BetweenVerticalStart, roll: SeparatorVertical, slip: ChevronsLeftRight, slide: ArrowLeftRight, insert: ArrowBigRightDash, overwrite: ArrowDownToLine, source: SquarePlay, proxy: Layers, chapter: Flag,
  hear: Headphones, chat: MessagesSquare, web: Globe, timer: Timer, plugin: Puzzle, remote: Gamepad2,
};
const FILLED = new Set(['play', 'pause', 'skipBack', 'skipFwd']);

export function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  const Shape = ICONS[name] ?? Square;
  return <Shape size={size} strokeWidth={size < 14 ? 2.25 : 2} fill={FILLED.has(name) ? 'currentColor' : 'none'} className={`ico ico--${name} ${className}`} aria-hidden />;
}

/** The OneClick app logo (public/logo.svg). It has its own colors, so it is a picture, not a line icon. */
export function AppLogo({ size = 20 }: { size?: number }) {
  return <img className="app-logo" src={`${import.meta.env.BASE_URL}logo.svg`} width={size} height={size} alt="" aria-hidden />;
}

/** The app logo drawn in parts, so the start screen can move each part. Same picture as public/logo.svg. */
export function AppLogoParts({ size = 160 }: { size?: number }) {
  return (
    <svg className="logo-parts" viewBox="0 0 100 100" width={size} height={size} aria-hidden>
      <rect className="logo-parts__tile" width="100" height="100" rx="23" fill={LOGO.tile} />
      <rect className="logo-parts__screen" x="16" y="42" width="68" height="40" rx="9" fill={LOGO.screen} />
      <path className="logo-parts__play" d="M44 53 L44 71 L59 62 Z" fill={LOGO.tile} stroke={LOGO.tile} strokeWidth="2.5" strokeLinejoin="round" pathLength={1} />
      <g transform="rotate(-8 16 37)">
        <g className="logo-parts__clapper">
          {LOGO.clips.map((c, i) => <rect key={c} className="logo-parts__clip" style={{ '--i': i } as CSSProperties} x={16 + i * 17.5} y="24" width="15.5" height="13" rx="3" fill={c} />)}
        </g>
      </g>
      <clipPath id="logo-parts-tile"><rect width="100" height="100" rx="23" /></clipPath>
      <g clipPath="url(#logo-parts-tile)"><rect className="logo-parts__shine" x="-40" y="-10" width="24" height="120" fill={LOGO.screen} transform="rotate(20 50 50)" /></g>
    </svg>
  );
}
