import {lazy, Suspense, useRef} from 'react';
import {Bold, Code, Eye, Heading2, Italic, Link, List, ListOrdered, Quote, SquareCode} from 'lucide-react';
import {useLocale} from '../../i18n';
import {Button} from '../../ui/button';
import {Textarea} from '../../ui/input';

const FeedbackMarkdown = lazy(() => import('./FeedbackMarkdown').then(module => ({default: module.FeedbackMarkdown})));

const formats = [
  {id:'heading', Icon:Heading2}, {id:'bold', Icon:Bold, shortcut:'b'}, {id:'italic', Icon:Italic, shortcut:'i'},
  {id:'link', Icon:Link, shortcut:'k'}, {id:'bulletList', Icon:List}, {id:'orderedList', Icon:ListOrdered},
  {id:'quote', Icon:Quote}, {id:'code', Icon:Code}, {id:'codeBlock', Icon:SquareCode},
] as const;
type Format = (typeof formats)[number]['id'];
const lineFormats = {
  heading: {pattern:/^#{1,6} /, prefix:() => '## '},
  bulletList: {pattern:/^[-*+] /, prefix:() => '- '},
  orderedList: {pattern:/^\d+[.)] /, prefix:(index: number) => `${index + 1}. `},
  quote: {pattern:/^> ?/, prefix:() => '> '},
};
const backticks = (text: string, minimum: number) =>
  '`'.repeat(Math.max(minimum, ...Array.from(text.matchAll(/`+/g), match => match[0].length + 1)));

function markdownEdit(format: Format, value: string, start: number, end: number) {
  const selected = value.slice(start, end);
  const edit = (text: string, from: number, to = from) => ({start, end, text, from:start + from, to:start + to});
  if (format === 'link') {
    const label = selected.replace(/[\[\]\\]/g, '\\$&');
    const text = `[${label}](https://)`;
    return selected ? edit(text, label.length + 3, text.length - 1) : edit(text, 1);
  }
  if (format === 'codeBlock') {
    const fence = backticks(selected, 3);
    const open = (start > 0 && value[start - 1] !== '\n' ? '\n' : '') + fence + '\n';
    const close = '\n' + fence + (end < value.length && value[end] !== '\n' ? '\n' : '');
    return edit(open + selected + close, open.length, open.length + selected.length);
  }
  if (format === 'bold' || format === 'italic' || format === 'code') {
    const mark = format === 'bold' ? '**' : format === 'italic' ? '*' : backticks(selected, 1);
    const italicInsideBold = format === 'italic' && value.slice(0, start).endsWith('**') && value.startsWith('**', end)
      && !(value.slice(0, start).endsWith('***') && value.startsWith('***', end));
    if (!italicInsideBold && value.slice(start - mark.length, start) === mark && value.startsWith(mark, end)) {
      start -= mark.length;
      end += mark.length;
      return edit(selected, 0, selected.length);
    }
    const content = selected.trim();
    const leading = content ? selected.slice(0, selected.indexOf(content)) : selected;
    const trailing = content ? selected.slice(leading.length + content.length) : '';
    const pad = format === 'code' && (content.startsWith('`') || content.endsWith('`')) ? ' ' : '';
    const open = leading + mark + pad;
    return edit(open + content + pad + mark + trailing, open.length, open.length + content.length);
  }

  start = start === 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const boundary = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  end = boundary === -1 ? value.length : boundary;
  const lines = value.slice(start, end).split('\n');
  const {pattern, prefix} = lineFormats[format];
  const remove = lines.every(line => !line.trim() || pattern.test(line)) && lines.some(line => pattern.test(line));
  const text = lines.map((line, index) => remove ? line.replace(pattern, '') :
    (line.trim() || lines.length === 1) ? prefix(index) + line.replace(pattern, '') : line).join('\n');
  return lines.length === 1 && !lines[0] ? edit(text, text.length) : edit(text, 0, text.length);
}

export function AnnouncementEditor({value, onChange, preview, onPreviewChange, maxLength, readOnly}: {
  value: string;
  onChange(value: string): void;
  preview: boolean;
  onPreviewChange(preview: boolean): void;
  maxLength: number;
  readOnly: boolean;
}) {
  const {t} = useLocale();
  const input = useRef<HTMLTextAreaElement>(null);
  const apply = (format: Format) => {
    const field = input.current!;
    const change = markdownEdit(format, field.value, field.selectionStart, field.selectionEnd);
    if (field.value.length - (change.end - change.start) + change.text.length > maxLength) return;
    field.focus({preventScroll:true});
    field.setSelectionRange(change.start, change.end);
    // Insert through the native editor so a toolbar operation can be undone with typing.
    document.execCommand('insertText', false, change.text);
    field.setSelectionRange(change.from, change.to);
  };
  return <div className="announcement-editor">
    <div className="announcement-editor-tools" role="group" aria-label={t('announcements.formatting')}>
      {formats.map(({id, Icon}) => <Button key={id} variant="ghost" size="icon-sm" disabled={readOnly || preview}
        aria-label={t(`announcements.format.${id}`)} title={t(`announcements.format.${id}`)}
        onMouseDown={event => event.preventDefault()} onClick={() => apply(id)}><Icon aria-hidden="true"/></Button>)}
      <Button variant="ghost" size="icon-sm" className="announcement-editor-preview-toggle"
        aria-label={t('announcements.preview')} title={t('announcements.preview')} aria-pressed={preview}
        disabled={!value.trim()} onClick={() => onPreviewChange(!preview)}><Eye aria-hidden="true"/></Button>
    </div>
    <Textarea ref={input} value={value} onChange={event => onChange(event.target.value)} aria-label={t('announcements.write')}
      placeholder={t('announcements.write')} maxLength={maxLength} rows={3} readOnly={readOnly} required hidden={preview}
      onKeyDown={event => {
        if (readOnly || event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
        const format = formats.find(tool => 'shortcut' in tool && tool.shortcut === event.key.toLowerCase());
        if (!format) return;
        event.preventDefault();
        apply(format.id);
      }}/>
    {preview && <div className="announcement-editor-preview" role="region" aria-label={t('announcements.preview')}>
      <Suspense fallback={<p className="announcement-body">{value.trim()}</p>}><FeedbackMarkdown body={value.trim()}/></Suspense>
    </div>}
  </div>;
}
