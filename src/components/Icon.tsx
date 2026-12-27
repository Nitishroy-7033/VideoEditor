// The icons of the app: Lucide (ISC license). Only the ones in this list end up in the build.
// Their movement is in design/motion.css, which finds them by the class `ico--<name>`.
import {
  ArrowDownLeft, ArrowDownRight, ArrowRightFromLine, ArrowRightToLine, ArrowUpLeft, ArrowUpRight, AudioLines, Blend, Bookmark, Camera, Captions, Check, ChevronDown, ChevronLeft, ChevronsLeft, ChevronUp, CircleQuestionMark, Clapperboard, Cloud, Contrast, Copy, Crop,
  Diamond, Ellipsis, ExternalLink, Eye, EyeOff, Film, FlipHorizontal2, FlipVertical2, FolderOpen, Funnel, Gauge, House, Image, Keyboard, LayoutDashboard,
  Group, LayoutTemplate, Link2, Link2Off, Lock, LockOpen, Magnet, Maximize2, Mic, Minimize2, Minus, MousePointer2, MoveHorizontal, Music, Palette, PanelBottom, PanelRight,
  Pause, Pencil, PenTool, PictureInPicture2, Pipette, Play, Plus, RectangleHorizontal, Redo2, Replace, Rewind, RotateCw, Scissors, ScrollText, Search, Settings, Shapes, Share2, SkipBack,
  ScanFace, SkipForward, SlidersHorizontal, Snowflake, Sparkles, Square, SquareDashed, SquareSplitHorizontal, TextAlignCenter, TextAlignEnd, TextAlignJustify, TextAlignStart,
  Columns2, Images, ImagePlus, Paintbrush, PaintRoller, Rainbow, Spline,
  Target, Trash2, Type, UserRound, Undo2, UnfoldVertical, Ungroup, Upload, Volume2, VolumeX, WandSparkles, X, ZoomIn, ZoomOut, FileMusic, History, Archive, FileUp, BetweenVerticalStart, SeparatorVertical, ChevronsLeftRight, ArrowLeftRight, ArrowBigRightDash, ArrowDownToLine, SquarePlay, Layers, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  home: House, folder: FolderOpen, templates: LayoutTemplate, brand: Palette, sparkles: Sparkles, music: Music, sound: AudioLines, help: CircleQuestionMark,
  settings: Settings, back: ChevronLeft, pencil: Pencil, cloud: Cloud, share: Share2, export: Upload, panel: PanelRight, image: Image, text: Type, transitions: Blend,
  search: Search, filter: Funnel, check: Check, down: ChevronDown, up: ChevronUp, crop: Crop, expand: Maximize2, shrink: Minimize2, undo: Undo2, redo: Redo2,
  split: SquareSplitHorizontal, trash: Trash2, bookmark: Bookmark, mic: Mic, cursor: MousePointer2, zoomIn: ZoomIn, zoomOut: ZoomOut, lock: Lock, unlock: LockOpen,
  eye: Eye, eyeOff: EyeOff, volume: Volume2, mute: VolumeX, plus: Plus, minus: Minus, x: X, sliders: SlidersHorizontal, skipBack: SkipBack, skipFwd: SkipForward,
  film: Film, logo: Clapperboard, wand: WandSparkles, alignLeft: TextAlignStart, alignCenter: TextAlignCenter, alignRight: TextAlignEnd, justify: TextAlignJustify,
  dropper: Pipette, rotate: RotateCw, speed: Gauge, captions: Captions, fade: Blend, adjust: Contrast, wheels: Palette, chevronsLeft: ChevronsLeft,
  ratio: RectangleHorizontal, stop: Square, square: Square, restore: Copy, copy: Copy, scissors: Scissors, magnet: Magnet, detach: FileMusic, flipX: FlipHorizontal2,
  flipY: FlipVertical2, dock: PanelBottom, float: PictureInPicture2, popout: ExternalLink, keyboard: Keyboard, layout: LayoutDashboard, shapes: Shapes, key: Diamond,
  freeze: Snowflake, reverse: Rewind, replace: Replace, camera: Camera, mask: SquareDashed, more: Ellipsis, link: Link2, unlink: Link2Off, height: UnfoldVertical,
  fitWidth: MoveHorizontal, pen: PenTool, face: ScanFace, target: Target, person: UserRound, play: Play, pause: Pause, rangeIn: ArrowRightFromLine, rangeOut: ArrowRightToLine, log: ScrollText,
  cornerTL: ArrowUpLeft, cornerTR: ArrowUpRight, cornerBL: ArrowDownLeft, cornerBR: ArrowDownRight, merge: Group, unmerge: Ungroup,
  curve: Spline, compare: Columns2, falseColors: Rainbow, still: ImagePlus, stills: Images, copyGrade: Paintbrush, pasteGrade: PaintRoller,
  history: History, backup: Archive, openFile: FileUp,
  ripple: BetweenVerticalStart, roll: SeparatorVertical, slip: ChevronsLeftRight, slide: ArrowLeftRight, insert: ArrowBigRightDash, overwrite: ArrowDownToLine, source: SquarePlay, proxy: Layers,
};
const FILLED = new Set(['play', 'pause', 'skipBack', 'skipFwd']);

export function Icon({ name, size = 18, className = '' }: { name: string; size?: number; className?: string }) {
  const Shape = ICONS[name] ?? Square;
  return <Shape size={size} strokeWidth={size < 14 ? 2.25 : 2} fill={FILLED.has(name) ? 'currentColor' : 'none'} className={`ico ico--${name} ${className}`} aria-hidden />;
}
