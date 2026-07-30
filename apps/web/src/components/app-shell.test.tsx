/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';

import { AppShell } from './app-shell.js';

afterEach(() => {
  cleanup();
});

describe('AppShell', () => {
  it('renders all four slots', () => {
    render(
      <AppShell
        topBar={<div>top-bar-content</div>}
        conversationRail={<div>conversation-rail-content</div>}
        chatRail={<div>chat-rail-content</div>}
        productStage={<div>product-stage-content</div>}
      />,
    );

    expect(document.body.textContent).toContain('top-bar-content');
    expect(document.body.textContent).toContain('conversation-rail-content');
    expect(document.body.textContent).toContain('chat-rail-content');
    expect(document.body.textContent).toContain('product-stage-content');
  });

  it('hides the conversation rail on mobile via responsive classes, not conditional rendering', () => {
    const { container } = render(
      <AppShell
        topBar={<div>top-bar</div>}
        conversationRail={<div>rail</div>}
        chatRail={<div>chat</div>}
        productStage={<div>stage</div>}
      />,
    );

    const aside = container.querySelector('aside');
    expect(aside).toBeTruthy();
    expect(aside?.className).toContain('hidden');
    expect(aside?.className).toContain('lg:block');
    // Content is still in the DOM (accessible, e.g. to a desktop viewport
    // media query) -- only hidden via CSS, not removed via JS branching.
    expect(aside?.textContent).toContain('rail');
  });
});
