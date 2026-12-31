// The AI tools of the home page: what each one is and what it needs. Pure data, without the browser.

export type ToolId = 'voice' | 'captions' | 'cutout' | 'clean' | 'dub';
export interface Tool { id: ToolId; name: string; note: string; icon: string; file?: 'video' | 'media' }

export const TOOLS: Tool[] = [
  { id: 'voice', name: 'Text to voice', note: 'Type a script, get a voice', icon: 'mic' },
  { id: 'captions', name: 'Captions', note: 'Subtitles from what is said', icon: 'captions', file: 'media' },
  { id: 'cutout', name: 'Remove background', note: 'Keep the people only', icon: 'person', file: 'video' },
  { id: 'clean', name: 'Clean voice', note: 'Take out the noise', icon: 'hear', file: 'media' },
  { id: 'dub', name: 'Dub to English', note: 'The video speaks English', icon: 'language', file: 'video' },
];
export const toolOf = (id: ToolId) => TOOLS.find((t) => t.id === id)!;

const VIDEO = /\.(mp4|mov|mkv|webm|m4v|avi)$/i;
const SOUND = /\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i;
/** Whether a file fits a tool: a video, or a video or sound. */
export function fits(tool: Tool, file: { name: string; type: string }): boolean {
  const video = file.type.startsWith('video/') || VIDEO.test(file.name);
  const sound = file.type.startsWith('audio/') || SOUND.test(file.name);
  return tool.file === 'video' ? video : tool.file === 'media' ? video || sound : false;
}
/** The words of the file field of a tool. */
export const askFor = (tool: Tool) => (tool.file === 'video' ? 'Choose a video' : 'Choose a video or sound');
