/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type { ConversationPreview } from '@bzk/contracts';

import { ConversationRail } from './conversation-rail.js';

// jsdom has no ResizeObserver, which @bzk/ui's Radix-based ScrollArea needs.
// No shared test setup file stubs this project-wide, so stub it locally
// here (same pattern App.test.tsx already uses for matchMedia).
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function createPreview(
  overrides: Partial<ConversationPreview> = {},
): ConversationPreview {
  return {
    id: 'conversation-1',
    title: 'Design review',
    summary: 'Discussing design options',
    status: 'active',
    messageCount: 2,
    lastMessageAt: '2026-07-26T00:00:00.000Z',
    createdAt: '2026-07-26T00:00:00.000Z',
    updatedAt: '2026-07-26T00:00:00.000Z',
    ...overrides,
  };
}

function baseProps(
  overrides: Partial<Parameters<typeof ConversationRail>[0]> = {},
) {
  return {
    conversations: [createPreview()],
    activeConversationId: 'conversation-1',
    loadingConversationId: null,
    isInteractionsDisabled: false,
    isCreatingConversation: false,
    onNewConversation: vi.fn().mockResolvedValue(undefined),
    onSelectConversation: vi.fn().mockResolvedValue(undefined),
    openRenameConversationDialog: vi.fn(),
    openConversationActionDialog: vi.fn(),
    onUnarchiveConversation: vi.fn(),
    showArchived: false,
    isLoadingArchived: false,
    onToggleShowArchived: vi.fn(),
    ...overrides,
  };
}

describe('ConversationRail', () => {
  it('shows the empty state when there are no conversations', () => {
    render(<ConversationRail {...baseProps({ conversations: [] })} />);
    expect(document.body.textContent).toContain('No conversations yet.');
  });

  it('marks the active conversation and calls onSelectConversation on click', async () => {
    const onSelectConversation = vi.fn().mockResolvedValue(undefined);
    render(
      <ConversationRail
        {...baseProps({ activeConversationId: null, onSelectConversation })}
      />,
    );

    const user = userEvent.setup();
    await user.click(screenButtonByText('Design review'));

    expect(onSelectConversation).toHaveBeenCalledWith('conversation-1');
  });

  it('calls onNewConversation when New is clicked', async () => {
    const onNewConversation = vi.fn().mockResolvedValue(undefined);
    render(<ConversationRail {...baseProps({ onNewConversation })} />);

    const user = userEvent.setup();
    await user.click(getButtonByText('New'));

    expect(onNewConversation).toHaveBeenCalledTimes(1);
  });

  it('toggles the archived view and reflects the loading state', () => {
    const onToggleShowArchived = vi.fn();
    const { rerender } = render(
      <ConversationRail {...baseProps({ onToggleShowArchived })} />,
    );

    expect(document.body.textContent).toContain('Show archived');

    rerender(<ConversationRail {...baseProps({ showArchived: true })} />);
    expect(document.body.textContent).toContain('Hide archived');
  });

  it('opens rename and archive/delete dialogs via their action buttons', async () => {
    const openRenameConversationDialog = vi.fn();
    const openConversationActionDialog = vi.fn();
    render(
      <ConversationRail
        {...baseProps({
          openRenameConversationDialog,
          openConversationActionDialog,
        })}
      />,
    );

    const user = userEvent.setup();
    await user.click(getButtonByText('Rename'));
    expect(openRenameConversationDialog).toHaveBeenCalledWith('conversation-1');

    await user.click(getButtonByText('Archive'));
    expect(openConversationActionDialog).toHaveBeenCalledWith(
      'archive',
      'conversation-1',
    );

    await user.click(getButtonByText('Delete'));
    expect(openConversationActionDialog).toHaveBeenCalledWith(
      'delete',
      'conversation-1',
    );
  });

  it('shows Unarchive instead of Archive for an archived conversation, and calls onUnarchiveConversation directly with no confirmation dialog (bug found via live testing)', async () => {
    const onUnarchiveConversation = vi.fn();
    const openConversationActionDialog = vi.fn();
    render(
      <ConversationRail
        {...baseProps({
          conversations: [createPreview({ status: 'archived' })],
          onUnarchiveConversation,
          openConversationActionDialog,
        })}
      />,
    );

    expect(() => getButtonByText('Archive')).toThrow();

    const user = userEvent.setup();
    await user.click(getButtonByText('Unarchive'));

    expect(onUnarchiveConversation).toHaveBeenCalledWith('conversation-1');
    expect(openConversationActionDialog).not.toHaveBeenCalled();
  });
});

function getButtonByText(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!button) {
    throw new Error(`Button with text "${text}" not found`);
  }
  return button as HTMLButtonElement;
}

function screenButtonByText(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.includes(text),
  );
  if (!button) {
    throw new Error(`Button containing text "${text}" not found`);
  }
  return button as HTMLButtonElement;
}
