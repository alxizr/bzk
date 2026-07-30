import {
  Archive,
  ArchiveRestore,
  Bot,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Trash2,
} from 'lucide-react';

import type { ConversationPreview, ConversationStatus } from '@bzk/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ScrollArea,
} from '@bzk/ui';

/**
 * Frontend redesign (docs/design/frontend-redesign-spec.md §2): extracted
 * from App.tsx's inline `ConversationSidebar` -- same data/behavior, this
 * is purely a presentational move plus a lighter restyle (semantic Tailwind
 * classes only, e.g. `bg-card`/`border-border`, so it automatically picks
 * up whatever token palette lands in globals.css from the concurrent
 * visual-tokens work, with zero changes needed here).
 *
 * Every prop matches the shape `ConversationSidebar` already had in
 * App.tsx -- the coordinator integration step can pass the exact same
 * values it already computes today.
 */
export interface ConversationRailProps {
  className?: string;
  conversations: ConversationPreview[];
  activeConversationId: string | null;
  loadingConversationId: string | null;
  isInteractionsDisabled: boolean;
  isCreatingConversation: boolean;
  onNewConversation: () => Promise<void>;
  onSelectConversation: (conversationId: string) => Promise<void>;
  openRenameConversationDialog: (conversationId: string) => void;
  openConversationActionDialog: (
    kind: 'archive' | 'delete',
    conversationId: string,
  ) => void;
  // Bug found via live testing: archiving previously had no reverse action
  // anywhere in the app, even though the archive dialog's own copy promises
  // conversations "can be brought back any time". Unarchiving is
  // non-destructive (unlike archive/delete), so it's a direct one-click
  // action here rather than routed through openConversationActionDialog's
  // confirmation flow.
  onUnarchiveConversation: (conversationId: string) => void;
  showArchived: boolean;
  isLoadingArchived: boolean;
  onToggleShowArchived: () => void;
}

export function ConversationRail({
  className,
  conversations,
  activeConversationId,
  loadingConversationId,
  isInteractionsDisabled,
  isCreatingConversation,
  onNewConversation,
  onSelectConversation,
  openRenameConversationDialog,
  openConversationActionDialog,
  onUnarchiveConversation,
  showArchived,
  isLoadingArchived,
  onToggleShowArchived,
}: ConversationRailProps) {
  return (
    <div
      className={[
        'flex h-full min-h-0 min-w-0 flex-col gap-4',
        className ?? '',
      ].join(' ')}
    >
      <Card className="flex min-h-0 min-w-0 flex-1 flex-col shadow-sm">
        <CardHeader className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg">Conversations</CardTitle>
              <CardDescription>
                Start new chats, resume old ones, and manage the active thread.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => void onNewConversation()}
              disabled={isInteractionsDisabled}
            >
              {isCreatingConversation ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <MessageSquarePlus className="size-4" />
              )}
              New
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={onToggleShowArchived}
            disabled={isInteractionsDisabled || isLoadingArchived}
          >
            {isLoadingArchived ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Archive className="size-4" />
            )}
            {showArchived ? 'Hide archived' : 'Show archived'}
          </Button>
        </CardHeader>
        <CardContent className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-0">
          {conversations.length === 0 ? (
            <div className="mx-6 mb-6 rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
              No conversations yet.
            </div>
          ) : (
            <ScrollArea className="min-h-0 min-w-0 flex-1">
              <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
                {conversations.map((conversation) => {
                  const isActive = conversation.id === activeConversationId;
                  const isLoading = loadingConversationId === conversation.id;

                  return (
                    <Card
                      key={conversation.id}
                      className={`w-full min-w-0 overflow-hidden border shadow-sm transition-colors ${
                        isActive
                          ? 'border-primary bg-primary/5'
                          : 'border-border bg-card hover:bg-muted/40'
                      }`}
                    >
                      <CardContent className="space-y-4 p-4 sm:p-5">
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            aria-current={isActive ? 'page' : undefined}
                            className="flex min-w-0 flex-1 items-start gap-3 text-left focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() =>
                              void onSelectConversation(conversation.id)
                            }
                            disabled={isInteractionsDisabled}
                          >
                            <div className="mt-0.5 rounded-full border border-border bg-card p-2 text-muted-foreground">
                              {isLoading ? (
                                <Loader2 className="size-4 animate-spin" />
                              ) : (
                                <Bot className="size-4" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate font-medium">
                                    {conversation.title}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {conversation.messageCount} message
                                    {conversation.messageCount === 1 ? '' : 's'}
                                  </p>
                                </div>
                                <Badge
                                  variant={
                                    conversation.status === 'archived'
                                      ? 'secondary'
                                      : 'outline'
                                  }
                                  className="shrink-0"
                                >
                                  {conversation.status}
                                </Badge>
                              </div>
                              <p className="line-clamp-2 text-sm text-muted-foreground">
                                {conversation.summary ?? 'No summary yet.'}
                              </p>
                            </div>
                          </button>
                        </div>

                        <ConversationActionsBar
                          conversationId={conversation.id}
                          status={conversation.status}
                          disabled={isInteractionsDisabled}
                          onRename={openRenameConversationDialog}
                          onAction={openConversationActionDialog}
                          onUnarchive={onUnarchiveConversation}
                        />

                        <p className="text-xs text-muted-foreground">
                          Updated {formatTimestamp(conversation.updatedAt)}
                        </p>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </ScrollArea>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ConversationActionsBar({
  conversationId,
  status,
  disabled,
  onRename,
  onAction,
  onUnarchive,
}: {
  conversationId: string;
  status: ConversationStatus;
  disabled: boolean;
  onRename: (conversationId: string) => void;
  onAction: (kind: 'archive' | 'delete', conversationId: string) => void;
  onUnarchive: (conversationId: string) => void;
}) {
  const isDisabled = disabled || !conversationId;
  const isArchived = status === 'archived';

  return (
    // Icon-only, always 3-up: `sm:` is a VIEWPORT breakpoint, not a
    // container-width one, so on any normal desktop screen it forced 3
    // full text+icon buttons ("Rename"/"Archive"/"Delete") into this
    // 280px-wide rail regardless of how narrow the rail itself is -- their
    // combined min-content width exceeded the fixed grid track, which grid
    // items don't shrink below by default (`min-width: auto`), so the
    // track itself blew out past 280px and bled into the chat column next
    // to it. Icon-only buttons comfortably fit 3-up at this width with no
    // container-query dependency.
    <div className="grid grid-cols-3 gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        disabled={isDisabled}
        onClick={() => onRename(conversationId)}
        aria-label="Rename conversation"
        title="Rename"
      >
        <Pencil className="size-4" />
        <span className="sr-only">Rename</span>
      </Button>
      {isArchived ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={isDisabled}
          onClick={() => onUnarchive(conversationId)}
          aria-label="Unarchive conversation"
          title="Unarchive"
        >
          <ArchiveRestore className="size-4" />
          <span className="sr-only">Unarchive</span>
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={isDisabled}
          onClick={() => onAction('archive', conversationId)}
          aria-label="Archive conversation"
          title="Archive"
        >
          <Archive className="size-4" />
          <span className="sr-only">Archive</span>
        </Button>
      )}
      <Button
        type="button"
        variant="destructive"
        size="sm"
        className="w-full"
        disabled={isDisabled}
        onClick={() => onAction('delete', conversationId)}
        aria-label="Delete conversation"
        title="Delete"
      >
        <Trash2 className="size-4" />
        <span className="sr-only">Delete</span>
      </Button>
    </div>
  );
}

function formatTimestamp(timestamp: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}
