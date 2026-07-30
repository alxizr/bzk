/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type { Message } from '@bzk/contracts';

import { ChatRail, type FailedSend } from './chat-rail.js';

// jsdom has no ResizeObserver, which @bzk/ui's Radix-based ScrollArea needs.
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

function createMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    conversationId: 'conversation-1',
    role: 'user',
    content: 'Show me headphones',
    widget: null,
    createdAt: '2026-07-26T00:00:00.000Z',
    updatedAt: '2026-07-26T00:00:00.000Z',
    ...overrides,
  };
}

function baseProps(overrides: Partial<Parameters<typeof ChatRail>[0]> = {}) {
  return {
    conversationTitle: 'Design review',
    conversationSubtitle: 'Conversation abc123 · 2 messages',
    conversationStatus: 'active' as const,
    isBootstrapping: false,
    emptyStateTitle: 'Start a conversation',
    emptyStateDescription: 'Create a new conversation to begin.',
    statusMessage: 'Ready.',
    error: null,
    messages: [createMessage()],
    streamingMessage: null,
    failedSend: null,
    isSending: false,
    onRetryFailedSend: vi.fn(),
    draft: '',
    onDraftChange: vi.fn(),
    onSubmit: vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    ),
    isComposerDisabled: false,
    hasActiveConversation: true,
    ...overrides,
  };
}

describe('ChatRail', () => {
  it('renders messages without inline product widgets (moved to ProductStage)', () => {
    const withWidget = createMessage({
      id: 'message-2',
      role: 'assistant',
      content: 'Here are some options',
      widget: {
        kind: 'product-results',
        title: 'Product recommendations',
        groups: [
          {
            query: 'headphones',
            products: [
              {
                id: 1,
                title: 'Bluetooth Headphones',
                description: 'Noise-cancelling',
                category: 'audio',
                price: 99.99,
                thumbnail: 'https://example.com/x.jpg',
                brand: 'BeatCo',
                rating: 4.5,
              },
            ],
          },
        ],
      },
    });

    render(
      <ChatRail {...baseProps({ messages: [createMessage(), withWidget] })} />,
    );

    expect(document.body.textContent).toContain('Here are some options');
    expect(document.body.textContent).not.toContain('Bluetooth Headphones');
    expect(document.body.textContent).not.toContain('Product recommendations');
  });

  it('shows the empty state when there are no messages', () => {
    render(<ChatRail {...baseProps({ messages: [] })} />);
    expect(document.body.textContent).toContain('Start a conversation');
  });

  it('shows the failed-send row and calls onRetryFailedSend without duplicating the turn', async () => {
    const onRetryFailedSend = vi.fn();
    const failedSend: FailedSend = {
      conversationId: 'conversation-1',
      messages: [createMessage()],
      partialAssistantText: 'Partial reply text',
      errorMessage: 'Something went wrong mid-stream',
    };

    render(
      <ChatRail
        {...baseProps({
          failedSend,
          streamingMessage: null,
          onRetryFailedSend,
        })}
      />,
    );

    expect(document.body.textContent).toContain('Response interrupted');
    expect(document.body.textContent).toContain('Partial reply text');
    expect(document.body.textContent).toContain(
      'Your message was not saved. Retrying will not duplicate it.',
    );

    const user = userEvent.setup();
    const retryButton = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    await user.click(retryButton);

    expect(onRetryFailedSend).toHaveBeenCalledTimes(1);
  });

  it('shows the streaming indicator distinct from the failed-send state', () => {
    render(
      <ChatRail
        {...baseProps({
          streamingMessage: {
            content: 'Typing so far',
            isStreamingWidget: false,
          },
        })}
      />,
    );

    expect(document.body.textContent).toContain('Typing...');
    expect(document.body.textContent).toContain('Typing so far');
    expect(document.body.textContent).not.toContain('Response interrupted');
  });

  it('calls onDraftChange and onSubmit from the composer', async () => {
    const onDraftChange = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );

    render(
      <ChatRail
        {...baseProps({ draft: 'hello there', onDraftChange, onSubmit })}
      />,
    );

    const user = userEvent.setup();
    const textarea = document.querySelector(
      '#message-composer',
    ) as HTMLTextAreaElement;
    await user.type(textarea, '!');
    expect(onDraftChange).toHaveBeenCalled();

    const sendButton = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Send',
    ) as HTMLButtonElement;
    await user.click(sendButton);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('sends on Enter', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );

    render(<ChatRail {...baseProps({ draft: 'hello', onSubmit })} />);

    const textarea = document.querySelector(
      '#message-composer',
    ) as HTMLTextAreaElement;
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' });

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('inserts a newline instead of sending when Right Shift is held', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );

    render(<ChatRail {...baseProps({ draft: 'hello', onSubmit })} />);

    const textarea = document.querySelector(
      '#message-composer',
    ) as HTMLTextAreaElement;
    fireEvent.keyDown(textarea, { key: 'Shift', code: 'ShiftRight' });
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('copies a message to the clipboard via the copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    // jsdom defines `navigator.clipboard` as a getter-only property, so it
    // can't be reassigned with Object.assign -- redefine the property
    // itself instead.
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <ChatRail
        {...baseProps({
          messages: [createMessage({ content: 'Show me headphones' })],
        })}
      />,
    );

    const copyButton = document.querySelector(
      'button[aria-label="Copy message"]',
    ) as HTMLButtonElement;
    fireEvent.click(copyButton);

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('Show me headphones'),
    );
    await waitFor(() =>
      expect(
        document.querySelector('button[aria-label="Copied message"]'),
      ).toBeTruthy(),
    );
  });

  it('does not submit on Enter when the composer is disabled or the draft is blank', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );

    const { rerender } = render(
      <ChatRail {...baseProps({ draft: '', onSubmit })} />,
    );
    const textarea = document.querySelector(
      '#message-composer',
    ) as HTMLTextAreaElement;
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();

    rerender(
      <ChatRail
        {...baseProps({ draft: 'hello', isComposerDisabled: true, onSubmit })}
      />,
    );
    fireEvent.keyDown(textarea, { key: 'Enter', code: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
