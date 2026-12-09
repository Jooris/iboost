import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigRow } from '../api/types';
import { Button, Card, StatusBadge, Tile } from '../components/ui';
import { I18nProvider } from '../i18n/I18nProvider';

describe('ui building blocks', () => {
  it('gives each button variant its class', () => {
    render(<Button variant="ghost">Annuleer</Button>);
    expect(screen.getByRole('button', { name: 'Annuleer' })).toHaveClass('btn', 'btn-ghost');
  });

  it('shows a status in the colour of the status list', () => {
    const row = { id: 's1', code: 'PLANNED', label: { nl: 'Ingepland', fr: 'Planifié', en: 'Planned' }, color: '#4a90e2' } as unknown as ConfigRow;
    render(
      <I18nProvider>
        <StatusBadge row={row} />
      </I18nProvider>,
    );
    const chip = screen.getByText('Ingepland');
    expect(chip).toHaveClass('badge');
    expect(chip.style.getPropertyValue('--badge')).toBe('#4a90e2');
  });

  it('shows a card with its header and actions', () => {
    render(
      <Card title="Borden" subtitle="3 actief" actions={<Button>Bord toevoegen</Button>}>
        inhoud
      </Card>,
    );
    expect(screen.getByRole('heading', { name: 'Borden' })).toBeInTheDocument();
    expect(screen.getByText('3 actief')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bord toevoegen' })).toBeInTheDocument();
    expect(screen.getByText('inhoud')).toHaveClass('card');
  });

  it('shows a tile, as a button when it can be clicked', async () => {
    const onClick = vi.fn();
    const { rerender } = render(<Tile label="Actieve projecten" value={12} hint="2 nieuw" />);
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(<Tile label="Actieve projecten" value={12} active onClick={onClick} />);
    const tile = screen.getByRole('button', { name: /12\s*Actieve projecten/ });
    expect(tile).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(tile);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
