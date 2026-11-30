import { FilterChips, type FilterChipOption } from '../ui/FilterChips';
import type { AssignmentFilter } from './assignmentModel';

const OPTIONS: ReadonlyArray<FilterChipOption<AssignmentFilter>> = [
  { value: 'all', label: 'الكل' },
  { value: 'inProgress', label: 'قيد التنفيذ' },
  { value: 'graded', label: 'تم التقييم' },
];

/** Assignment-specific labels over the reusable mobile filter chips. */
export function AssignmentFilterChips({
  value,
  onChange,
}: {
  value: AssignmentFilter;
  onChange: (value: AssignmentFilter) => void;
}) {
  return (
    <FilterChips
      options={OPTIONS}
      value={value}
      onChange={onChange}
      accessibilityLabel="تصفية التكليفات"
    />
  );
}
