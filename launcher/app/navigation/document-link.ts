import {useHref, useLocation, useNavigate} from 'react-router';
import {isStandalonePage} from '../components/documents/catalog';
import {routerDestination} from './addresses';
import {nextPageHistory, pageOf, readPageHistory, PAGE_HISTORY_KEY} from './page-history';

const launcherOrigin = 'https://launcher.invalid';

/** Resolve document addresses and entry history in the Router's coordinate space. */
export function useDocumentLink(href: string, {
  state, replace, rememberEntry, returnToEntry, reloadDocument,
}: {
  state?: Record<string, unknown>;
  replace?: boolean;
  rememberEntry?: boolean;
  returnToEntry?: boolean;
  reloadDocument?: boolean;
}) {
  const location = useLocation(), navigate = useNavigate();
  const currentPath = location.pathname + location.search + location.hash;
  const routerBase = useHref('/');
  const address = new URL(href, new URL(useHref(currentPath), launcherOrigin));
  const fallback = routerDestination(address.href, new URL(routerBase, address.origin).href);
  const standalone = isStandalonePage(location.pathname);
  const reload = reloadDocument || standalone !== isStandalonePage(new URL(fallback, launcherOrigin).pathname);
  const entry = returnToEntry && !reload ? location.state?.launcherEntryHref : undefined;
  const remembered = typeof entry === 'string';
  const to = remembered ? entry : fallback;
  const {pathname, search, hash} = new URL(to, launcherOrigin);
  const page = pageOf({pathname, search, hash, state});
  return {
    to,
    reloadDocument: reload,
    state: {
      ...state,
      ...(rememberEntry && {launcherEntryHref: currentPath}),
      [PAGE_HISTORY_KEY]: nextPageHistory(readPageHistory(location.state), page, replace === true),
    },
    goBackToEntry(documentHref: string): boolean {
      if (!remembered) return false;
      // A remembered entry can survive reload or replace without actually being behind us.
      const history = window.navigation;
      const index = history?.currentEntry?.index ?? -1;
      if (!history || index < 1 || history.entries()[index - 1]?.url !== documentHref) return false;
      void navigate(-1);
      return true;
    },
  };
}
