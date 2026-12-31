import {playIconFeedback} from '../../ui/micro-motion';

/** Animate the new theme icon after React updates it. */
export function impressTheme(button: HTMLElement) {
  requestAnimationFrame(() => {
    if (button.isConnected) playIconFeedback(button, 'theme');
  });
}
