import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../ui/Button';
import { ColorSwatchPicker } from '../../ui/ColorSwatchPicker';
import { TextInput } from '../../ui/TextInput';
import { PROFILE_COLOR_KEYS } from '../../../lib/api/profiles';
import { getString, type StringKey } from '../../../lib/i18n/index';
import { STACK_NAME_MAX_LENGTH, type TabStack } from '../../../lib/tabs/tabStacks';
import { useTabsStore } from '../../../store/useTabsStore';

const NO_COLOR = '';
const COLOR_OPTIONS = [NO_COLOR, ...PROFILE_COLOR_KEYS];
const COLOR_LABELS: Record<string, string> = {
  [NO_COLOR]: getString('tabs_stack_no_color'),
  ...Object.fromEntries(PROFILE_COLOR_KEYS.map((key) => [key, getString(`profiles_color_${key}` as StringKey)])),
};

/** Rename a stack and pick its colour, or none. Same shell as the profile editor. */
export function EditStackDialog({ stack, onClose }: { stack: TabStack; onClose: () => void }) {
  const [name, setName] = useState(stack.name);
  const [color, setColor] = useState(stack.color ?? NO_COLOR);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Stopped here so the player and the tab selection behind never see it.
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    useTabsStore.getState().editStack(stack.id, { name, color: color === NO_COLOR ? null : color });
    onClose();
  };

  // In a portal: the side rail clips what it holds.
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-chrome-black/70 p-4" onClick={onClose} role="presentation">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-stack-title"
        onSubmit={save}
        onClick={(event) => event.stopPropagation()}
        className="animate-fade-in flex w-full max-w-sm flex-col gap-5 rounded-2xl border border-outline-soft bg-surface-container p-6"
      >
        <h2 id="edit-stack-title" className="text-lg font-bold tracking-tight text-chrome-neutral-100">
          {getString('tabs_stack_edit')}
        </h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-chrome-neutral-400">{getString('tabs_stack_name')}</span>
          <TextInput
            value={name}
            onChange={setName}
            maxLength={STACK_NAME_MAX_LENGTH}
            placeholder={getString('tabs_stack_unnamed')}
            autoFocus
            dir="auto"
            className="py-2"
          />
        </label>
        <div className="flex flex-col gap-2">
          <span className="text-sm text-chrome-neutral-400">{getString('tabs_stack_color')}</span>
          <ColorSwatchPicker
            value={color}
            options={COLOR_OPTIONS}
            labels={COLOR_LABELS}
            noneValue={NO_COLOR}
            ariaLabel={getString('tabs_stack_color')}
            onChange={setColor}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {getString('cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {getString('save')}
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
