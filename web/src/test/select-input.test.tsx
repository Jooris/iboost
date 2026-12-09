import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { SelectInput } from '../components/form';

const options = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
];

/** A form that keeps the select's value in state, as the pages do, and shows it. */
function Form({ initial, opts = options, required = true, empty }: { initial: string | null; opts?: typeof options; required?: boolean; empty?: string }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <SelectInput label="Pick" value={value} onChange={setValue} options={opts} required={required} empty={empty} />
      <output>{String(value)}</output>
    </>
  );
}

describe('SelectInput', () => {
  it('takes the first option as its value when required without an empty option', () => {
    render(<Form initial={null} />);
    expect(screen.getByRole('combobox')).toHaveValue('a');
    expect(screen.getByRole('status')).toHaveTextContent('a');
  });

  it('takes the first option once the options arrive', () => {
    const { rerender } = render(<Form initial={null} opts={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('null');
    rerender(<Form initial={null} opts={options} />);
    expect(screen.getByRole('status')).toHaveTextContent('a');
  });

  it('keeps a value that is one of the options, and follows the user', async () => {
    render(<Form initial="b" />);
    expect(screen.getByRole('status')).toHaveTextContent('b');
    await userEvent.selectOptions(screen.getByRole('combobox'), 'a');
    expect(screen.getByRole('status')).toHaveTextContent('a');
  });

  it('leaves the value empty when there is an empty option to show', () => {
    render(<Form initial={null} required={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('null');
    render(<Form initial={null} empty="All" />);
    expect(screen.getAllByRole('status')[1]).toHaveTextContent('null');
  });
});
