import { forwardRef } from 'react';
import { Select as DsSelect, type SelectProps } from '@ongem/design-system';

export type { SelectOption } from '@ongem/design-system';

/**
 * The design system's select, where an option with the value '' is the placeholder (W-12): muted while it is the
 * choice.
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select({ options, ...rest }, ref) {
  return (
    <DsSelect
      ref={ref}
      {...rest}
      options={options.map((o) => (o.value === '' ? { ...o, placeholder: true } : o))}
    />
  );
});
