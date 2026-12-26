import {Link, useHref, type LinkProps} from 'react-router';
import {useDocumentLink} from '../../navigation/document-link';

type AppLinkTarget = {to: string; href?: never} | {href: string; to?: never};

export function AppLink({href, to, state, replace, rememberEntry, returnToEntry, reloadDocument, onClick, ...props}: Omit<LinkProps, 'to'> & AppLinkTarget & {
  rememberEntry?: boolean;
  returnToEntry?: boolean;
}) {
  const routeHref = useHref(to ?? '/');
  const link = useDocumentLink(href ?? routeHref, {state, replace, rememberEntry, returnToEntry, reloadDocument});
  return (
    <Link
      {...props}
      reloadDocument={link.reloadDocument}
      to={link.to}
      replace={replace}
      onClick={event => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
            (props.target && props.target !== '_self')) return;
        if (link.goBackToEntry(event.currentTarget.href)) event.preventDefault();
      }}
      state={link.state}
    />
  );
}
