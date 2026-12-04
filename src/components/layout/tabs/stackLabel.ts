import { getString } from '../../../lib/i18n/index';
import type { TabStack } from '../../../lib/tabs/tabStacks';

/** What a stack is called on screen: its name, or the placeholder while it has none. */
export function stackLabel(stack: Pick<TabStack, 'name'>): string {
  return stack.name || getString('tabs_stack_unnamed');
}
