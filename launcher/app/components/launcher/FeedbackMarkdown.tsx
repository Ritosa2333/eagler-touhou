import {marked} from 'marked';
import {useMemo} from 'react';
import {useLocale} from '../../i18n';
import {helpContentText, renderHelpContent} from '../documents/content';

const feedbackOrigin = new URL('https://feedback.touhouonline.com/');
const renderer = new marked.Renderer();
renderer.html = () => '';
renderer.image = function (token) {
  const {href, text} = token;
  const key = href.startsWith('attachment:') ? href.slice('attachment:'.length).split('/') : [];
  const src = key.length && key.every(part => part && part !== '.' && part !== '..')
    ? '/api/files/' + key.map(encodeURIComponent).join('/') : href;
  // Attachments come from FeedLog. Render arbitrary third-party images as text.
  const url = URL.canParse(src, feedbackOrigin) ? new URL(src, feedbackOrigin) : undefined;
  if (url?.origin === feedbackOrigin.origin && url.pathname.startsWith('/api/files/'))
    return marked.Renderer.prototype.image.call(this, {...token, href: url.href});
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
};

export function feedbackPreview(body: string) {
  const text = helpContentText(marked.parse(body, {async: false, breaks: true, renderer}));
  const characters = Array.from(text);
  return characters.length > 200 ? characters.slice(0, 200).join('') + '…' : text;
}

export function FeedbackMarkdown({body}: {body: string}) {
  const {locale} = useLocale();
  const content = useMemo(() => renderHelpContent(marked.parse(body, {async: false, breaks: true, renderer}), feedbackOrigin, locale), [body, locale]);
  return <div className="feedback-markdown">{content}</div>;
}
