import { Chip } from "../ui/Chip";
import { ChipRow } from "../ui/ChipRow";

export interface HomeChipOption {
  key: string;
  label: string;
}

interface HomeChipRowProps {
  chips: HomeChipOption[];
  selected: string;
  onSelect: (key: string) => void;
}

export function HomeChipRow({ chips, selected, onSelect }: HomeChipRowProps) {
  return (
    <ChipRow className="gap-2">
      {chips.map((chip) => (
        <Chip key={chip.key} active={chip.key === selected} onClick={() => onSelect(chip.key)}>
          {chip.label}
        </Chip>
      ))}
    </ChipRow>
  );
}
