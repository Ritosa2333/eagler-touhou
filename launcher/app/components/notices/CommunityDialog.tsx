import {ArrowUpRight} from 'lucide-react';
import {siDiscord, siQq} from 'simple-icons/icons';
import {useLocale} from '../../i18n';
import {Button} from '../../ui/button';
import {SettingsGroup} from '../settings/SettingsGroup';
import {InformationalDialog, informationalDialogPresentation} from './InformationalDialog';
import type {MainDialogProps} from './use-main-dialog';

export function CommunityDialog(props: MainDialogProps) {
  const {t} = useLocale();
  const links = [
    {href:'https://discord.gg/D9HnWx4t86', label:'Discord', icon:siDiscord.path},
    {href:'https://qm.qq.com/q/XFO8KoiegU', label:t('community.feedbackGroup'), icon:siQq.path},
    {href:'https://qm.qq.com/q/eeUrxIltug', label:t('community.chatGroup'), icon:siQq.path},
  ];
  return <InformationalDialog {...props} id="communityDialog" titleId="communityTitle" closeId="communityClose"
    title={t('nav.community')} closeLabel={t('action.close')} presentation={informationalDialogPresentation.standard}>
    <div className="community-links">
      <SettingsGroup>{links.map(({href, label, icon}) =>
        <Button key={href} asChild variant="ghost" size="row" className="settings-navigation-row">
          <a href={href} target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={icon}/></svg>
            <span>{label}</span><ArrowUpRight className="community-link-arrow" aria-hidden="true"/>
          </a>
        </Button>
      )}</SettingsGroup>
    </div>
  </InformationalDialog>;
}
