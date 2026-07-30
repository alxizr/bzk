import {
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Check, Copy, Loader2, Send } from 'lucide-react';

import type { Message } from '@bzk/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ScrollArea,
  Separator,
  Textarea,
} from '@bzk/ui';

import type { StreamingAssistantMessage } from '../lib/index.js';

/**
 * Frontend redesign (docs/design/frontend-redesign-spec.md §2/§4): extracted
 * from App.tsx's inline message-thread + composer JSX. Behavior is
 * unchanged -- same streaming/failed-send/composer logic, just presentational
 * extraction plus a lighter restyle.
 *
 * The one real behavior change from the current App.tsx: `MessageRow` no
 * longer renders `message.widget` inline. In the new three-region layout,
 * product results move to the separate `ProductStage` component entirely --
 * `ChatRail` only renders message text/bubbles. The coordinator's
 * integration step is expected to derive "the latest assistant message's
 * widget groups" from the same `messages` array this component still
 * receives, and pass those groups to `ProductStage` separately -- `ChatRail`
 * does not need to expose that data itself, since the coordinator already
 * has the full `messages` array in scope wherever it renders both
 * components side by side.
 */
export interface FailedSend {
  conversationId: string;
  messages: Message[];
  partialAssistantText: string | null;
  errorMessage: string;
}

export interface ChatRailProps {
  className?: string;
  conversationTitle: string;
  conversationSubtitle: string;
  conversationStatus?: 'active' | 'archived' | undefined;
  isBootstrapping: boolean;
  emptyStateTitle: string;
  emptyStateDescription: string;
  statusMessage: string;
  error: string | null;
  messages: Message[];
  streamingMessage: StreamingAssistantMessage | null;
  failedSend: FailedSend | null;
  isSending: boolean;
  onRetryFailedSend: () => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  isComposerDisabled: boolean;
  hasActiveConversation: boolean;
  /**
   * The coordinator's existing `messageEndRef` (App.tsx already has a
   * `useEffect` that calls `scrollIntoView` on this ref whenever
   * messages/isSending/streamingMessage/activeConversationId change) --
   * pass it straight through so auto-scroll-to-bottom keeps working
   * unchanged. Optional so tests can render this component without it.
   */
  scrollAnchorRef?: RefObject<HTMLDivElement | null>;
}

export function ChatRail({
  className,
  conversationTitle,
  conversationSubtitle,
  conversationStatus,
  isBootstrapping,
  emptyStateTitle,
  emptyStateDescription,
  statusMessage,
  error,
  messages,
  streamingMessage,
  failedSend,
  isSending,
  onRetryFailedSend,
  draft,
  onDraftChange,
  onSubmit,
  isComposerDisabled,
  hasActiveConversation,
  scrollAnchorRef,
}: ChatRailProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  // Enter sends; Right Shift + Enter inserts a newline instead. Tracked via
  // keydown/keyup on the composer (not `event.shiftKey`, which is true for
  // either Shift key and can't tell them apart) rather than as component
  // state, since re-rendering on every Shift press/release is unnecessary.
  const isRightShiftPressedRef = useRef(false);
  const canSubmit =
    draft.trim().length > 0 && hasActiveConversation && !isComposerDisabled;

  function handleComposerKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void {
    if (event.code === 'ShiftRight') {
      isRightShiftPressedRef.current = true;
      return;
    }

    if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
      return;
    }

    if (isRightShiftPressedRef.current) {
      // Let the default newline-insertion behavior happen.
      return;
    }

    event.preventDefault();

    if (canSubmit) {
      formRef.current?.requestSubmit();
    }
  }

  function handleComposerKeyUp(
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): void {
    if (event.code === 'ShiftRight') {
      isRightShiftPressedRef.current = false;
    }
  }

  return (
    <Card
      className={[
        'flex min-h-0 flex-1 flex-col shadow-sm',
        className ?? '',
      ].join(' ')}
    >
      <CardHeader className="space-y-3 border-b border-border/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-xl">{conversationTitle}</CardTitle>
            <CardDescription>{conversationSubtitle}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {conversationStatus ? (
              <Badge
                variant={
                  conversationStatus === 'archived' ? 'secondary' : 'outline'
                }
                className="rounded-full px-3 py-1"
              >
                {conversationStatus}
              </Badge>
            ) : null}
            {streamingMessage ? (
              <Badge variant="outline" className="rounded-full px-3 py-1">
                Streaming response
              </Badge>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-4 p-0">
        <p
          className="sr-only"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {statusMessage}
        </p>

        {error ? (
          <div
            role="alert"
            aria-live="assertive"
            className="mx-6 mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            <p className="font-medium">Something went wrong</p>
            <p className="mt-1">{error}</p>
          </div>
        ) : null}

        <ScrollArea className="min-h-0 flex-1">
          <div className="px-6 py-4">
            {isBootstrapping ? (
              <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-border bg-muted/20 px-6 text-center text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Loading conversations...
                </div>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-border bg-muted/20 px-6 text-center">
                <div className="max-w-md space-y-3">
                  <Badge
                    variant="secondary"
                    className="w-fit rounded-full px-3 py-1"
                  >
                    Ready to chat
                  </Badge>
                  <h2 className="text-xl font-semibold">{emptyStateTitle}</h2>
                  <p className="text-sm text-muted-foreground">
                    {emptyStateDescription}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((message) => (
                  <MessageRow key={message.id} message={message} />
                ))}
                {failedSend ? (
                  <FailedSendRow
                    failedSend={failedSend}
                    isRetrying={isSending}
                    onRetry={onRetryFailedSend}
                  />
                ) : streamingMessage ? (
                  <StreamingMessageRow message={streamingMessage} />
                ) : null}
                <div ref={scrollAnchorRef} />
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>

      <Separator />

      <CardFooter className="p-4 sm:p-6">
        <form ref={formRef} className="grid w-full gap-3" onSubmit={onSubmit}>
          <div className="space-y-2">
            <label htmlFor="message-composer" className="text-sm font-medium">
              Message composer
            </label>
            <Textarea
              id="message-composer"
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              onKeyUp={handleComposerKeyUp}
              placeholder="Ask for budget headphones, compare categories, or request a product detail. Press Enter to send, Right Shift + Enter for a new line."
              className="min-h-28 resize-none"
              disabled={!hasActiveConversation || isComposerDisabled}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {hasActiveConversation
                ? 'The conversation is persisted automatically after every response.'
                : 'Create a conversation to start chatting.'}
            </p>
            <Button type="submit" disabled={!canSubmit}>
              {isSending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Send
            </Button>
          </div>
        </form>
      </CardFooter>
    </Card>
  );
}

function StreamingMessageRow({
  message,
}: {
  message: StreamingAssistantMessage;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[min(48rem,100%)] items-start space-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="rounded-full px-2 py-0.5">
            BZK AI
          </Badge>
          <span className="flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" />
            {message.isStreamingWidget
              ? 'Searching the catalog...'
              : 'Typing...'}
          </span>
        </div>

        {message.content ? (
          <div className="rounded-2xl border border-border bg-muted/25 px-4 py-3 text-sm leading-6 shadow-sm">
            <p className="whitespace-pre-wrap break-words">{message.content}</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function FailedSendRow({
  failedSend,
  isRetrying,
  onRetry,
}: {
  failedSend: FailedSend;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[min(48rem,100%)] items-start space-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary" className="rounded-full px-2 py-0.5">
            BZK AI
          </Badge>
          <span className="text-destructive">Response interrupted</span>
        </div>

        {failedSend.partialAssistantText ? (
          <div className="rounded-2xl border border-border bg-muted/25 px-4 py-3 text-sm leading-6 shadow-sm">
            <p className="whitespace-pre-wrap break-words">
              {failedSend.partialAssistantText}
            </p>
          </div>
        ) : null}

        <div
          role="alert"
          className="space-y-2 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <p>{failedSend.errorMessage}</p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              disabled={isRetrying}
            >
              {isRetrying ? <Loader2 className="size-4 animate-spin" /> : null}
              Retry
            </Button>
            <span className="text-xs text-muted-foreground">
              Your message was not saved. Retrying will not duplicate it.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const COPIED_LABEL_TIMEOUT_MS = 1500;

function MessageRow({ message }: { message: Message }) {
  const isUser = message.role === 'user';
  const speakerLabel = isUser ? 'You' : 'BZK AI';
  const [copied, setCopied] = useState(false);

  async function handleCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_LABEL_TIMEOUT_MS);
    } catch {
      // Clipboard access can fail (insecure context, denied permission,
      // unsupported browser) -- nothing more to do; the button just won't
      // show the "copied" confirmation.
    }
  }

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[min(48rem,100%)] space-y-2 ${isUser ? 'items-end' : 'items-start'}`}
      >
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge
            variant={isUser ? 'default' : 'secondary'}
            className="rounded-full px-2 py-0.5"
          >
            {speakerLabel}
          </Badge>
          <span>{formatTimestamp(message.createdAt)}</span>
        </div>

        <div
          className={`group relative rounded-2xl border px-4 py-3 text-sm leading-6 shadow-sm ${
            isUser
              ? 'border-primary/20 bg-primary/5'
              : 'border-border bg-muted/25'
          }`}
        >
          <p className="whitespace-pre-wrap break-words pr-6">
            {message.content}
          </p>
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={copied ? 'Copied message' : 'Copy message'}
            title={copied ? 'Copied' : 'Copy message'}
            className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-background/60 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
          >
            {copied ? (
              <Check className="size-3.5" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function formatTimestamp(timestamp: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}
