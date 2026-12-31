import { useState, type ReactNode } from 'react';
import { Chip } from '../ui/Chip';
import { ChipRow } from '../ui/ChipRow';

interface CategoryChipsProps {
  categories: string[];
  /** What a category is called on its chip, when that isn't its own value. */
  labelOf?: (category: string) => string;
  activeCategory?: string;
  onCategoryChange?: (category: string) => void;
  sticky?: boolean;
  className?: string;
  /** Chips of their own before the categories, such as a toggle that isn't one of them. */
  leading?: ReactNode;
  /** Chips of their own after the categories, such as one that can share a category's name. */
  trailing?: ReactNode;
}

export function CategoryChips({
  categories,
  labelOf = (category) => category,
  activeCategory,
  onCategoryChange,
  sticky = true,
  className = '',
  leading = null,
  trailing = null,
}: CategoryChipsProps) {
  const [internalActive, setInternalActive] = useState(categories[0] || 'All');
  const active = activeCategory ?? internalActive;

  const handleChange = (category: string) => {
    setInternalActive(category);
    onCategoryChange?.(category);
  };

  return (
    <div 
      className={`${sticky ? 'sticky top-0 z-30 border-b border-outline-soft bg-background px-4' : ''} flex items-center gap-3 py-3 ${className}`}
    >
      <ChipRow>
        {leading}
        {categories.map((cat) => (
          <Chip 
            key={cat} 
            active={active === cat} 
            onClick={() => handleChange(cat)}
          >
            {labelOf(cat)}
          </Chip>
        ))}
        {trailing}
      </ChipRow>
    </div>
  );
}
