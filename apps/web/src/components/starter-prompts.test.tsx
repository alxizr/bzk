/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { StarterPrompts } from './starter-prompts.js';

afterEach(() => {
  cleanup();
});

describe('StarterPrompts', () => {
  it('builds a chip per real category plus the generic prompts', () => {
    render(
      <StarterPrompts
        categorySlugs={['mens-shirts', 'laptops']}
        onPromptSelect={vi.fn()}
      />,
    );

    expect(document.body.textContent).toContain('Show me mens shirts');
    expect(document.body.textContent).toContain('Show me laptops');
    expect(document.body.textContent).toContain('Something under $50');
    expect(document.body.textContent).toContain('Surprise me');
  });

  it('falls back to only the generic prompts when categorySlugs is empty', () => {
    render(<StarterPrompts categorySlugs={[]} onPromptSelect={vi.fn()} />);

    expect(document.body.textContent).not.toContain('Show me');
    expect(document.body.textContent).toContain('Something under $50');
    expect(document.body.textContent).toContain('Surprise me');
  });

  it('caps category chips at 6 even when more slugs are provided', () => {
    const manySlugs = Array.from({ length: 10 }, (_, i) => `category-${i}`);
    render(
      <StarterPrompts categorySlugs={manySlugs} onPromptSelect={vi.fn()} />,
    );

    for (let i = 0; i < 6; i++) {
      expect(document.body.textContent).toContain(`Show me category ${i}`);
    }
    expect(document.body.textContent).not.toContain('Show me category 6');
  });

  it('calls onPromptSelect with the exact prompt text when a chip is clicked', async () => {
    const onPromptSelect = vi.fn();
    render(
      <StarterPrompts
        categorySlugs={['mens-shirts']}
        onPromptSelect={onPromptSelect}
      />,
    );

    const user = userEvent.setup();
    const chip = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Show me mens shirts',
    );
    expect(chip).toBeDefined();

    await user.click(chip as HTMLButtonElement);

    expect(onPromptSelect).toHaveBeenCalledWith('Show me mens shirts');
  });
});
