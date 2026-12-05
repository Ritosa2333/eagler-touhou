import {translate} from '../i18n';
import {sitePageTitle} from '../navigation/document-locale';
import {StandalonePageShell} from '../standalone-pages';
import {CompetitionRatings} from '../ui/ratings-page';
import ratingStyles from '../ui/ratings-page.css?url';

export const meta = () => [{title: sitePageTitle(translate('zh-CN', 'th09.ratingBoard'))}];
export const links = () => [{rel:'stylesheet', href:ratingStyles}];

export default function RatingsRoute() {
  return <StandalonePageShell titleKey="th09.ratingBoard" mainClassName="th09-rating-page">
    <CompetitionRatings />
  </StandalonePageShell>;
}
