// The chat of the stream beside the picture, so nobody needs a second window. Twitch and YouTube, as their own pages.
import { useState } from 'react';
import { Button, IconButton, Note, Segmented } from '../../editor/ui';
import { CHAT_KINDS, chatAddress, chatsNow, keepChats, kickChannel, twitchChannel, youtubeId, type ChatKind, type Chats } from './chat';

const NAMES: Record<ChatKind, string> = { twitch: 'Twitch', youtube: 'YouTube', kick: 'Kick' };

export function ChatPanel() {
  const [chats, setChatsState] = useState<Chats>(chatsNow);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState<Record<ChatKind, string>>({ twitch: chats.twitch ?? '', youtube: chats.youtube ? `https://youtu.be/${chats.youtube}` : '', kick: chats.kick ?? '' });
  const setChats = (next: Chats) => { setChatsState(next); keepChats(next); };
  const have = CHAT_KINDS.filter((k) => chats[k]);
  const shown = have.includes(chats.shown ?? 'twitch') ? chats.shown ?? 'twitch' : have[0];
  const bad = { twitch: !!text.twitch.trim() && !twitchChannel(text.twitch), youtube: !!text.youtube.trim() && !youtubeId(text.youtube), kick: !!text.kick.trim() && !kickChannel(text.kick) };
  const save = () => {
    if (bad.twitch || bad.youtube || bad.kick) return;
    setChats({ ...chats, twitch: twitchChannel(text.twitch) ?? undefined, youtube: youtubeId(text.youtube) ?? undefined, kick: kickChannel(text.kick) ?? undefined });
    setEditing(false);
  };
  const form = editing || !have.length;
  return (
    <section className="recview__side chatpanel" aria-label="Chat">
      <header className="screen__head">
        <h2>Chat</h2><span className="grow" />
        {have.length > 1 && !form && <Segmented label="Chat of" options={have} value={shown!} render={(k) => NAMES[k]} onChange={(k) => setChats({ ...chats, shown: k })} />}
        {!form && <IconButton icon="pencil" label="Change the chats" size={14} onClick={() => setEditing(true)} />}
      </header>
      {form ? (
        <div className="stack pad">
          <input className="textline" aria-label="Twitch channel" placeholder="Twitch channel" spellCheck={false} value={text.twitch} onChange={(e) => setText({ ...text, twitch: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
          {bad.twitch && <Note bad>This is not a name of a Twitch channel.</Note>}
          <input className="textline" aria-label="Link of the YouTube live video" placeholder="Link of the YouTube live video" spellCheck={false} value={text.youtube} onChange={(e) => setText({ ...text, youtube: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
          {bad.youtube && <Note bad>This is not a link of a YouTube video.</Note>}
          <input className="textline" aria-label="Kick channel" placeholder="Kick channel or its link" spellCheck={false} value={text.kick} onChange={(e) => setText({ ...text, kick: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
          {bad.kick && <Note bad>This is not a name of a Kick channel.</Note>}
          <p className="hint">YouTube gives a new link for each stream: paste it when you are live. Sign in inside the chat to write.</p>
          <div className="recview__acts"><Button variant="primary" onClick={save}>Show the chat</Button>{have.length > 0 && <Button onClick={() => setEditing(false)}>Cancel</Button>}</div>
        </div>
      ) : (
        <iframe key={`${shown}:${chats[shown!]}`} className="chatpanel__frame" title={`Chat of ${NAMES[shown!]}`} src={chatAddress(shown!, chats[shown!]!, !!window.desktop, location.hostname || 'localhost')}
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-storage-access-by-user-activation" referrerPolicy="origin" />
      )}
    </section>
  );
}
