import {Link, type LinkProps} from 'react-router';
import {useDocumentLink} from '../../navigation/document-link';

/** Known launcher document links share the Router's fixed page parent records. */
export function AppLink({href, state, replace, rememberEntry, returnToEntry, reloadDocument, onClick, ...props}: Omit<LinkProps, 'to'> & {
  href: string;
  rememberEntry?: boolean;
  returnToEntry?: boolean;
}) {
  const link = useDocumentLink(href, {state, replace, rememberEntry, returnToEntry, reloadDocument});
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
