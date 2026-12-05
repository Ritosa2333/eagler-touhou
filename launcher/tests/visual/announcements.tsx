import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router';
import {LocaleProvider} from '../../app/i18n';
import {MessageCenter} from '../../app/components/launcher/MessageCenter';
import '../../app/ui/foundation.css';
import '../../app/ui/system.css';
import '../../app/ui/tailwind.css';
import '../../app/components/launcher/masthead.css';
import '../../app/components/launcher/book-ui.css';
const locale = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'zh-CN';
createRoot(document.getElementById('root')!).render(<BrowserRouter><LocaleProvider locale={locale}>
  <MessageCenter section="announcements" homeHref="/" assetUrl={path => '/' + path}/>
</LocaleProvider></BrowserRouter>);
