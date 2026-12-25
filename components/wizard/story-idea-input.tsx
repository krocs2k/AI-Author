'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BOOK_GENRES } from '@/lib/genres';
import { MAX_STORY_IDEA_LENGTH, MAX_STORY_FILE_BYTES } from '@/lib/story-idea-types';
import { Upload, Sparkles, Save } from 'lucide-react';

type Props = {
  value: string;
  onChange: (text: string) => void;
  onSave: () => Promise<boolean>;
  onApplyGenres: (ids: string[]) => void;
  onBusyChange: (busy: boolean) => void;
  disabled?: boolean;
};
export function StoryIdeaInput({ value, onChange, onSave, onApplyGenres, onBusyChange, disabled }: Props) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{id: string; reason: string}>>([]);
  const start = (action: string) => { setBusy(action); onBusyChange(true); setError(''); setMessage(''); };
  const finish = () => { setBusy(''); onBusyChange(false); };
  const change = (text: string) => { onChange(text); setSuggestions([]); setError(''); setMessage(''); };
  const upload = async (file?: File) => {
    if (!file) return;
    if (!/\.(txt|md|docx)$/i.test(file.name) || !file.size || file.size > MAX_STORY_FILE_BYTES) {
      setError('Choose a non-empty TXT, Markdown or DOCX file up to 2 MB.'); return;
    }
    if (value.trim() && !window.confirm('Replace the current idea with text from this file? Existing trope and synopsis choices will be cleared.')) return;
    start('upload');
    try {
      const form = new FormData(); form.append('file', file);
      const res = await fetch('/api/story-idea/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      change(data.text);
      setMessage(`Imported ${file.name}. Review the text, then save or continue.`);
    } catch (err) { console.error('Story idea upload:', err); setError(err instanceof Error ? err.message : 'Import failed.'); }
    finally { finish(); }
  };
  const recommend = async () => {
    start('recommend');
    try {
      const res = await fetch('/api/story-idea/genres', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storyIdea: value }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recommendations unavailable.');
      setSuggestions(data.genres);
    } catch (err) { console.error('Genre recommendation:', err); setError(err instanceof Error ? err.message : 'Recommendations unavailable.'); }
    finally { finish(); }
  };
  const save = async () => {
    start('save');
    try { if (await onSave()) setMessage('Story idea saved with this book.'); else setError('Could not save the idea. Please retry before leaving.'); }
    finally { finish(); }
  };
  const locked = !!busy || disabled;
  return <section className="mb-8 rounded-2xl bg-gray-800/60 p-5 md:p-7 shadow-lg border border-teal-500/20 space-y-4">
    <div>
      <h2 className="text-2xl font-display text-gray-100">Start with your story idea</h2>
      <p className="text-sm text-gray-300 mt-2">Paste your premise or import a document, then choose one or more genres below. This is optional—you can still start with genres alone.</p>
    </div>
    <label htmlFor="story-idea" className="block text-sm font-medium text-gray-200">Story idea</label>
    <Textarea id="story-idea" rows={7} value={value} disabled={locked} onChange={e => change(e.target.value)} placeholder="Describe your characters, setting, central conflict, and any ending or details you want preserved…" className="bg-gray-900 text-gray-100 border-gray-600" aria-describedby="story-idea-help" />
    <p id="story-idea-help" className={value.length > MAX_STORY_IDEA_LENGTH ? 'text-sm text-red-300' : 'text-xs text-gray-400'}>{value.length.toLocaleString('en-US')} / {MAX_STORY_IDEA_LENGTH.toLocaleString('en-US')} characters. Original options preserve this text exactly; variations may change it. Editing the idea clears prior trope and synopsis choices, not your manuscript.</p>
    <div className="flex flex-wrap gap-3 items-center">
      <label className={`relative inline-flex items-center gap-2 rounded-md border border-gray-600 px-4 py-2 text-sm text-gray-200 ${locked ? 'opacity-50' : 'cursor-pointer hover:bg-gray-700'}`}>
        <Upload size={16} />{busy === 'upload' ? 'Importing…' : 'Upload idea'}
        <input type="file" aria-label="Upload story idea" accept=".txt,.md,.docx" disabled={locked} className="absolute inset-0 opacity-0 cursor-pointer w-full" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void upload(file); }} />
      </label>
      <Button variant="outline" disabled={locked || value.length > MAX_STORY_IDEA_LENGTH} onClick={save}><Save size={16} className="mr-2" />{busy === 'save' ? 'Saving…' : 'Save idea'}</Button>
      <Button disabled={locked || !value.trim() || value.length > MAX_STORY_IDEA_LENGTH} onClick={recommend}><Sparkles size={16} className="mr-2" />{busy === 'recommend' ? 'Finding genres…' : 'Suggest fitting genres'}</Button>
    </div>
    <p className="text-xs text-gray-400">TXT, Markdown or DOCX · up to 2 MB. Uploaded files are processed privately and removed after import; the extracted idea text is saved when you save or continue. Review imported text for accuracy.</p>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    {message && <p role="status" className="text-sm text-teal-300">{message}</p>}
    {suggestions.length > 0 && <div className="rounded-lg bg-gray-900/60 p-4 space-y-3">
      <h3 className="font-semibold text-gray-100">Suggested genres</h3>
      {suggestions.map(s => <p key={s.id} className="text-sm text-gray-300"><strong className="text-teal-300">{BOOK_GENRES.find(g => g.id === s.id)?.name}: </strong>{s.reason}</p>)}
      <Button variant="outline" disabled={locked} onClick={() => { onApplyGenres(suggestions.map(s => s.id)); setMessage('Suggested genres selected. You can adjust the selections below.'); }}>Use these genres</Button>
    </div>}
  </section>;
}
