import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Heart, Loader2, PanelLeft } from 'lucide-react';

import type {
  Conversation,
  ConversationPreview,
  Message,
  ProductWidgetGroup,
} from '@bzk/contracts';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@bzk/ui';

import { AppShell } from './components/app-shell.js';
import { ChatRail, type FailedSend } from './components/chat-rail.js';
import {
  ConversationRail,
  type ConversationRailProps,
} from './components/conversation-rail.js';
import { ProductStage } from './components/product-stage.js';
import { ShortlistDrawer } from './components/shortlist-drawer.js';
import { StarterPrompts } from './components/starter-prompts.js';
import { ThemeProvider, useTheme } from './components/theme-provider.js';
import { TopBar } from './components/top-bar.js';
import { useShortlist } from './hooks/use-shortlist.js';
import {
  archiveConversation,
  conversationToPreview,
  createConversation,
  deleteConversation,
  getConversation,
  getProductCategories,
  listConversations,
  readStoredValue,
  removeStoredValue,
  renameConversation,
  sendChat,
  unarchiveConversation,
  writeStoredValue,
  type StreamingAssistantMessage,
} from './lib/index.js';

const SESSION_ID_STORAGE_KEY = 'bzk-session-id';
const ACTIVE_CONVERSATION_ID_STORAGE_KEY = 'bzk-active-conversation-id';
const EMPTY_STATE_TITLE = 'Start a conversation';
const EMPTY_STATE_DESCRIPTION =
  'Create a new conversation or select a previous thread to continue where you left off.';

function Shell() {
  const { resolvedTheme } = useTheme();
  const [sessionId, setSessionId] = useState(() => getOrCreateSessionId());
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(() => readStoredConversationId());
  const [activeConversation, setActiveConversation] =
    useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [loadingConversationId, setLoadingConversationId] = useState<
    string | null
  >(null);
  const [isSending, setIsSending] = useState(false);
  const [streamingMessage, setStreamingMessage] =
    useState<StreamingAssistantMessage | null>(null);
  const [failedSend, setFailedSend] = useState<FailedSend | null>(null);
  const [isCreatingConversation, setIsCreatingConversation] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renameDialogConversationId, setRenameDialogConversationId] = useState<
    string | null
  >(null);
  const [renameDialogTitle, setRenameDialogTitle] = useState('');
  const [isConversationMutationPending, setIsConversationMutationPending] =
    useState(false);
  const [conversationAction, setConversationAction] = useState<{
    kind: 'archive' | 'delete';
    conversationId: string;
  } | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // E5-T3/E5-T5 (finding C6): the server defaults to active-only, so
  // archived conversations need an explicit UI affordance to become visible
  // again -- without this, the archive dialog's promise that they "remain
  // available in history" would be false (E5-T3's own spec called for a UI
  // affordance; it wasn't built alongside the server-side filter).
  const [showArchived, setShowArchived] = useState(false);
  const [isLoadingArchived, setIsLoadingArchived] = useState(false);
  // Frontend redesign (docs/design/frontend-redesign-spec.md SS3.5): the real,
  // grounded DummyJSON category list, fetched once so StarterPrompts never
  // shows a hardcoded or guessed category. Best-effort -- if this fails,
  // StarterPrompts just falls back to its generic prompts, not worth
  // surfacing as an app-level error.
  const [categorySlugs, setCategorySlugs] = useState<string[]>([]);
  const [isShortlistOpen, setIsShortlistOpen] = useState(false);
  const shortlist = useShortlist();
  const messageEndRef = useRef<HTMLDivElement | null>(null);
  const renameDialogInputRef = useRef<HTMLInputElement | null>(null);
  const isMountedRef = useRef(true);
  const loadConversationRequestRef = useRef(0);

  const statusMessage = useMemo(() => {
    if (isBootstrapping) {
      return 'Loading conversations.';
    }

    if (loadingConversationId) {
      return 'Loading the selected conversation.';
    }

    if (isSending) {
      return 'Sending message.';
    }

    if (isCreatingConversation) {
      return 'Creating a new conversation.';
    }

    if (isConversationMutationPending) {
      return 'Updating conversation.';
    }

    if (activeConversation) {
      return `Conversation ${activeConversation.title} is active.`;
    }

    return 'Ready to start a conversation.';
  }, [
    activeConversation,
    isBootstrapping,
    isSending,
    isCreatingConversation,
    isConversationMutationPending,
    loadingConversationId,
  ]);

  const interactionsDisabled =
    isBootstrapping ||
    isSending ||
    isCreatingConversation ||
    isConversationMutationPending ||
    loadingConversationId !== null;

  const latestProductWidget = useMemo(
    () => getLatestProductWidget(messages),
    [messages],
  );
  const shortlistedIds = useMemo(
    () => new Set(shortlist.items.map((item) => item.id)),
    [shortlist.items],
  );
  const conversationTitle = activeConversation?.title ?? EMPTY_STATE_TITLE;
  const conversationSubtitle = activeConversation
    ? `Conversation ${activeConversation.id.slice(0, 8)} · ${activeConversation.messageCount} message${activeConversation.messageCount === 1 ? '' : 's'}`
    : EMPTY_STATE_DESCRIPTION;

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    async function bootstrap(): Promise<void> {
      try {
        const nextSessionId = getOrCreateSessionId();
        setSessionId(nextSessionId);

        const loadedConversations = await listConversations(nextSessionId);
        if (cancelled) {
          return;
        }

        setConversations(loadedConversations);

        const storedConversationId = readStoredConversationId();
        const matchingConversationId = storedConversationId
          ? (loadedConversations.find(
              (conversation) => conversation.id === storedConversationId,
            )?.id ?? null)
          : null;
        const fallbackConversationId = loadedConversations[0]?.id ?? null;
        const conversationIdToLoad =
          matchingConversationId ?? fallbackConversationId;

        if (!conversationIdToLoad) {
          setActiveConversation(null);
          setActiveConversationId(null);
          setMessages([]);
          storeConversationId('');
          return;
        }

        await loadConversation(conversationIdToLoad, nextSessionId);
      } catch (cause) {
        if (!cancelled) {
          setError(formatError(cause));
        }
      } finally {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    getProductCategories()
      .then((categories) => {
        if (!cancelled) {
          setCategorySlugs(categories.map((category) => category.slug));
        }
      })
      .catch(() => {
        // Best-effort grounding for starter prompts only -- StarterPrompts
        // still renders its generic prompts with an empty category list.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isSending, streamingMessage, activeConversationId]);

  async function loadConversation(
    conversationId: string,
    nextSessionId: string = sessionId,
  ): Promise<void> {
    const requestId = ++loadConversationRequestRef.current;

    setLoadingConversationId(conversationId);
    setActiveConversationId(conversationId);
    storeConversationId(conversationId);
    setError(null);
    setFailedSend(null);

    try {
      const detail = await getConversation(conversationId, nextSessionId);

      if (
        !isMountedRef.current ||
        requestId !== loadConversationRequestRef.current
      ) {
        return;
      }

      setActiveConversation(detail.conversation);
      setMessages(detail.messages);
      setConversations((current) =>
        upsertConversationPreview(current, detail.conversation),
      );
    } catch (cause) {
      if (
        !isMountedRef.current ||
        requestId !== loadConversationRequestRef.current
      ) {
        return;
      }

      if (isConversationMissingError(cause)) {
        const createdConversation = await createConversation(nextSessionId);

        if (
          !isMountedRef.current ||
          requestId !== loadConversationRequestRef.current
        ) {
          return;
        }

        setActiveConversation(createdConversation);
        setActiveConversationId(createdConversation.id);
        setMessages([]);
        setConversations((current) =>
          upsertConversationPreview(current, createdConversation),
        );
        storeConversationId(createdConversation.id);
        return;
      }

      setError(formatError(cause));
      return;
    } finally {
      if (
        isMountedRef.current &&
        requestId === loadConversationRequestRef.current
      ) {
        setLoadingConversationId(null);
      }
    }
  }

  async function handleNewConversation(): Promise<void> {
    if (isCreatingConversation) {
      return;
    }

    setError(null);
    setIsCreatingConversation(true);

    try {
      const createdConversation = await createConversation(sessionId);

      if (!isMountedRef.current) {
        return;
      }

      setConversations((current) =>
        upsertConversationPreview(current, createdConversation),
      );
      setActiveConversation(createdConversation);
      setActiveConversationId(createdConversation.id);
      setMessages([]);
      setDraft('');
      setFailedSend(null);
      storeConversationId(createdConversation.id);
      setIsSidebarOpen(false);
    } catch (cause) {
      if (isMountedRef.current) {
        setError(formatError(cause));
      }
    } finally {
      if (isMountedRef.current) {
        setIsCreatingConversation(false);
      }
    }
  }

  async function handleSelectConversation(
    conversationId: string,
  ): Promise<void> {
    if (conversationId === activeConversationId) {
      setIsSidebarOpen(false);
      return;
    }

    await loadConversation(conversationId);
    if (isMountedRef.current) {
      setIsSidebarOpen(false);
    }
  }

  async function handleToggleShowArchived(): Promise<void> {
    const nextShowArchived = !showArchived;
    setShowArchived(nextShowArchived);
    setIsLoadingArchived(true);
    setError(null);

    try {
      const loadedConversations = await listConversations(
        sessionId,
        nextShowArchived,
      );

      if (isMountedRef.current) {
        setConversations(loadedConversations);
      }
    } catch (cause) {
      if (isMountedRef.current) {
        setShowArchived(!nextShowArchived);
        setError(formatError(cause));
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingArchived(false);
      }
    }
  }

  async function submitMessage(content: string): Promise<void> {
    const trimmedContent = content.trim();
    if (!trimmedContent || !activeConversation) {
      return;
    }

    const nextMessage = createMessage(
      activeConversation.id,
      'user',
      trimmedContent,
    );
    const nextMessages = [...messages, nextMessage];

    setFailedSend(null);
    setMessages(nextMessages);
    setDraft('');

    await sendTurn(activeConversation.id, nextMessages);
  }

  async function handleSendMessage(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    await submitMessage(draft);
  }

  // StarterPrompts (frontend redesign SS3.5): "populate-and-submit the
  // composer" -- a clicked chip sends immediately rather than only filling
  // the draft, sharing the same submitMessage path the composer form uses.
  async function handlePromptSelect(prompt: string): Promise<void> {
    await submitMessage(prompt);
  }

  async function handleRetryFailedSend(): Promise<void> {
    if (!failedSend || isSending) {
      return;
    }

    // E3-T6 (finding C4): retry resends the exact same turn that failed --
    // the same user message object, not a newly created one -- so there is
    // never more than one user message for this turn. Nothing was persisted
    // for the failed attempt (persistTranscript never ran, or the retry
    // wouldn't be offered -- see the reconciliation logic in api.ts), so
    // re-sending it is safe.
    await sendTurn(failedSend.conversationId, failedSend.messages);
  }

  async function sendTurn(
    conversationId: string,
    turnMessages: Message[],
  ): Promise<void> {
    setError(null);
    setIsSending(true);
    setStreamingMessage(null);

    try {
      const detail = await sendChat({
        conversationId,
        sessionId,
        messages: turnMessages,
        onMessageUpdate: (partial) => {
          if (isMountedRef.current) {
            setStreamingMessage(partial);
          }
        },
      });

      if (!isMountedRef.current) {
        return;
      }

      setFailedSend(null);
      setActiveConversation(detail.conversation);
      setActiveConversationId(detail.conversation.id);
      setMessages(detail.messages);
      setConversations((current) =>
        upsertConversationPreview(current, detail.conversation),
      );
      storeConversationId(detail.conversation.id);
    } catch (cause) {
      if (!isMountedRef.current) {
        return;
      }

      // E3-T6 (finding C4): keep the user's message and whatever partial
      // assistant text had streamed in -- do not revert to the pre-send
      // state. The turn was never persisted (see api.ts's reconciliation),
      // so nothing is lost by leaving it visible; reverting it would also
      // discard the partial reply the task asks to retain.
      setFailedSend({
        conversationId,
        messages: turnMessages,
        partialAssistantText: streamingMessage?.content ?? null,
        errorMessage: formatError(cause),
      });
    } finally {
      if (isMountedRef.current) {
        setIsSending(false);
        setStreamingMessage(null);
      }
    }
  }

  function openRenameConversationDialog(conversationId: string): void {
    const currentConversation = conversations.find(
      (conversation) => conversation.id === conversationId,
    );

    if (!currentConversation) {
      return;
    }

    setError(null);
    setRenameDialogConversationId(conversationId);
    setRenameDialogTitle(currentConversation.title);
    setIsSidebarOpen(false);
  }

  function closeRenameConversationDialog(): void {
    setRenameDialogConversationId(null);
    setRenameDialogTitle('');
  }

  function openConversationActionDialog(
    kind: 'archive' | 'delete',
    conversationId: string,
  ): void {
    setError(null);
    setConversationAction({ kind, conversationId });
    setIsSidebarOpen(false);
  }

  function closeConversationActionDialog(): void {
    setConversationAction(null);
  }

  async function submitRenameConversation(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();

    if (!renameDialogConversationId || isConversationMutationPending) {
      return;
    }

    const trimmedTitle = renameDialogTitle.trim();
    if (!trimmedTitle) {
      return;
    }

    setIsConversationMutationPending(true);

    try {
      const updatedConversation = await renameConversation(
        renameDialogConversationId,
        sessionId,
        trimmedTitle,
      );

      if (!isMountedRef.current) {
        return;
      }

      setConversations((current) =>
        upsertConversationPreview(current, updatedConversation),
      );
      if (activeConversationId === renameDialogConversationId) {
        setActiveConversation(updatedConversation);
      }
      closeRenameConversationDialog();
      setIsSidebarOpen(false);
    } catch (cause) {
      if (isMountedRef.current) {
        setError(formatError(cause));
      }
    } finally {
      if (isMountedRef.current) {
        setIsConversationMutationPending(false);
      }
    }
  }

  async function confirmConversationAction(): Promise<void> {
    if (!conversationAction || isConversationMutationPending) {
      return;
    }

    setIsConversationMutationPending(true);

    const { kind, conversationId } = conversationAction;

    try {
      if (kind === 'archive') {
        const updatedConversation = await archiveConversation(
          conversationId,
          sessionId,
        );

        if (!isMountedRef.current) {
          return;
        }

        setConversations((current) =>
          upsertConversationPreview(current, updatedConversation),
        );
        if (activeConversationId === conversationId) {
          setActiveConversation(updatedConversation);
        }
        closeConversationActionDialog();
        setIsSidebarOpen(false);
        return;
      }

      await deleteConversation(conversationId, sessionId);

      if (!isMountedRef.current) {
        return;
      }

      const remainingConversations = conversations.filter(
        (conversation) => conversation.id !== conversationId,
      );
      setConversations(remainingConversations);
      closeConversationActionDialog();
      setIsSidebarOpen(false);

      if (activeConversationId === conversationId) {
        setActiveConversation(null);
        setActiveConversationId(null);
        setMessages([]);
        storeConversationId('');

        if (remainingConversations[0]) {
          await loadConversation(remainingConversations[0].id, sessionId);
        } else {
          const createdConversation = await createConversation(sessionId);

          if (!isMountedRef.current) {
            return;
          }

          setConversations([conversationToPreview(createdConversation)]);
          setActiveConversation(createdConversation);
          setActiveConversationId(createdConversation.id);
          setMessages([]);
          storeConversationId(createdConversation.id);
        }
      }
    } catch (cause) {
      if (isMountedRef.current) {
        setError(formatError(cause));
      }
    } finally {
      if (isMountedRef.current) {
        setIsConversationMutationPending(false);
      }
    }
  }

  // Bug found via live testing: archiving previously had no reverse action
  // anywhere in the app, even though the archive dialog's own copy promises
  // conversations "can be brought back any time". Unarchiving is
  // non-destructive, so unlike archive/delete it runs directly with no
  // confirmation dialog.
  async function handleUnarchiveConversation(
    conversationId: string,
  ): Promise<void> {
    if (isConversationMutationPending) {
      return;
    }

    setError(null);
    setIsConversationMutationPending(true);

    try {
      const updatedConversation = await unarchiveConversation(
        conversationId,
        sessionId,
      );

      if (!isMountedRef.current) {
        return;
      }

      setConversations((current) =>
        upsertConversationPreview(current, updatedConversation),
      );
      if (activeConversationId === conversationId) {
        setActiveConversation(updatedConversation);
      }
    } catch (cause) {
      if (isMountedRef.current) {
        setError(formatError(cause));
      }
    } finally {
      if (isMountedRef.current) {
        setIsConversationMutationPending(false);
      }
    }
  }

  const conversationActionConversation = conversationAction
    ? (conversations.find(
        (conversation) => conversation.id === conversationAction.conversationId,
      ) ?? null)
    : null;
  const conversationActionTitle =
    conversationActionConversation?.title ?? 'this conversation';

  const conversationRailProps: ConversationRailProps = {
    conversations,
    activeConversationId,
    loadingConversationId,
    isInteractionsDisabled: interactionsDisabled,
    isCreatingConversation,
    onNewConversation: handleNewConversation,
    onSelectConversation: handleSelectConversation,
    openRenameConversationDialog,
    openConversationActionDialog,
    onUnarchiveConversation: (conversationId) =>
      void handleUnarchiveConversation(conversationId),
    showArchived,
    isLoadingArchived,
    onToggleShowArchived: () => void handleToggleShowArchived(),
  };

  const mobileNavSlot = (
    <Sheet open={isSidebarOpen} onOpenChange={setIsSidebarOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" className="lg:hidden">
          <PanelLeft className="size-4" />
          Conversations
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="flex h-full w-[min(100vw,22rem)] flex-col gap-4 overflow-y-auto p-4 sm:max-w-sm"
      >
        <SheetHeader className="space-y-1 pr-12 text-left">
          <SheetTitle>Conversations</SheetTitle>
          <SheetDescription>
            Start new chats, resume old ones, and manage the active thread.
          </SheetDescription>
        </SheetHeader>
        <ConversationRail className="flex-1" {...conversationRailProps} />
      </SheetContent>
    </Sheet>
  );

  const topBarActions = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => setIsShortlistOpen(true)}
    >
      <Heart className="size-4" />
      Shortlist
      {shortlist.items.length > 0 ? (
        <Badge variant="secondary" className="rounded-full px-2 py-0">
          {shortlist.items.length}
        </Badge>
      ) : null}
    </Button>
  );

  return (
    <>
      <AppShell
        topBar={
          <TopBar
            sessionId={sessionId}
            resolvedTheme={resolvedTheme}
            mobileNavSlot={mobileNavSlot}
            actions={topBarActions}
          />
        }
        conversationRail={<ConversationRail {...conversationRailProps} />}
        chatRail={
          <ChatRail
            conversationTitle={conversationTitle}
            conversationSubtitle={conversationSubtitle}
            conversationStatus={activeConversation?.status}
            isBootstrapping={isBootstrapping}
            emptyStateTitle={EMPTY_STATE_TITLE}
            emptyStateDescription={EMPTY_STATE_DESCRIPTION}
            statusMessage={statusMessage}
            error={error}
            messages={messages}
            streamingMessage={streamingMessage}
            failedSend={failedSend}
            isSending={isSending}
            onRetryFailedSend={() => void handleRetryFailedSend()}
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={(event) => void handleSendMessage(event)}
            isComposerDisabled={interactionsDisabled}
            hasActiveConversation={Boolean(activeConversation)}
            scrollAnchorRef={messageEndRef}
          />
        }
        productStage={
          <ProductStage
            groups={latestProductWidget?.groups ?? []}
            isStreamingWidget={streamingMessage?.isStreamingWidget ?? false}
            shortlistedIds={shortlistedIds}
            onToggleShortlist={shortlist.toggle}
            emptyState={
              <StarterPrompts
                categorySlugs={categorySlugs}
                onPromptSelect={(prompt) => void handlePromptSelect(prompt)}
              />
            }
          />
        }
      />

      <ShortlistDrawer
        open={isShortlistOpen}
        onOpenChange={setIsShortlistOpen}
        items={shortlist.items}
        onRemove={shortlist.remove}
      />

      <Dialog
        open={renameDialogConversationId !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeRenameConversationDialog();
          }
        }}
      >
        <DialogContent
          className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] sm:max-w-lg overflow-y-auto"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            window.setTimeout(() => renameDialogInputRef.current?.focus(), 0);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => void submitRenameConversation(event)}
          >
            <DialogHeader>
              <DialogTitle>Rename conversation</DialogTitle>
              <DialogDescription>
                Give this conversation a clear title so it is easier to find and
                resume later.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <label
                htmlFor="conversation-title"
                className="text-sm font-medium"
              >
                Conversation title
              </label>
              <Input
                id="conversation-title"
                ref={renameDialogInputRef}
                value={renameDialogTitle}
                onChange={(event) => setRenameDialogTitle(event.target.value)}
                placeholder="Enter a descriptive title"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeRenameConversationDialog}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  !renameDialogTitle.trim() || isConversationMutationPending
                }
              >
                {isConversationMutationPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : null}
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {conversationAction?.kind === 'archive' ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              closeConversationActionDialog();
            }
          }}
        >
          <DialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] sm:max-w-lg overflow-y-auto">
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Archive conversation</DialogTitle>
                <DialogDescription>
                  Archive{' '}
                  <span className="font-medium text-foreground">
                    {conversationActionTitle}
                  </span>
                  ? Archived conversations are removed from the active thread
                  list, but you can bring them back any time with "Show
                  archived" in the sidebar.
                </DialogDescription>
              </DialogHeader>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeConversationActionDialog}
                  disabled={isConversationMutationPending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void confirmConversationAction()}
                  disabled={isConversationMutationPending}
                >
                  {isConversationMutationPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : null}
                  Archive thread
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {conversationAction?.kind === 'delete' ? (
        <AlertDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              closeConversationActionDialog();
            }
          }}
        >
          <AlertDialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] sm:max-w-lg overflow-y-auto">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete conversation</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove{' '}
                <span className="font-medium text-foreground">
                  {conversationActionTitle}
                </span>
                and all of its messages. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>

            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isConversationMutationPending}
                >
                  Cancel
                </Button>
              </AlertDialogCancel>
              <AlertDialogAction asChild>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => void confirmConversationAction()}
                  disabled={isConversationMutationPending}
                >
                  {isConversationMutationPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : null}
                  Delete thread
                </Button>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
    </>
  );
}

function getLatestProductWidget(
  messages: Message[],
): { groups: ProductWidgetGroup[] } | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const widget = messages[index]?.widget;

    if (widget && widget.kind === 'product-results') {
      return { groups: widget.groups };
    }
  }

  return null;
}

function upsertConversationPreview(
  conversations: ConversationPreview[],
  conversation: Conversation,
): ConversationPreview[] {
  const nextPreview = conversationToPreview(conversation);
  const remaining = conversations.filter((item) => item.id !== nextPreview.id);
  return [nextPreview, ...remaining].sort(sortConversationsByRecency);
}

function sortConversationsByRecency(
  left: ConversationPreview,
  right: ConversationPreview,
): number {
  const leftUpdatedAt = Date.parse(left.updatedAt);
  const rightUpdatedAt = Date.parse(right.updatedAt);

  if (leftUpdatedAt !== rightUpdatedAt) {
    return rightUpdatedAt - leftUpdatedAt;
  }

  return Date.parse(right.createdAt) - Date.parse(left.createdAt);
}

function createMessage(
  conversationId: string,
  role: Message['role'],
  content: string,
): Message {
  const timestamp = new Date().toISOString();

  return {
    id: window.crypto.randomUUID(),
    conversationId,
    role,
    content,
    widget: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function getOrCreateSessionId(): string {
  const storedSessionId = readStoredValue(SESSION_ID_STORAGE_KEY);

  if (storedSessionId) {
    return storedSessionId;
  }

  const sessionId = window.crypto.randomUUID();
  writeStoredValue(SESSION_ID_STORAGE_KEY, sessionId);
  return sessionId;
}

function readStoredConversationId(): string | null {
  return readStoredValue(ACTIVE_CONVERSATION_ID_STORAGE_KEY);
}

function storeConversationId(conversationId: string): void {
  if (!conversationId) {
    removeStoredValue(ACTIVE_CONVERSATION_ID_STORAGE_KEY);
    return;
  }

  writeStoredValue(ACTIVE_CONVERSATION_ID_STORAGE_KEY, conversationId);
}

function formatError(cause: unknown): string {
  if (cause instanceof Error) {
    return cause.message;
  }

  if (typeof cause === 'string' && cause.length > 0) {
    return cause;
  }

  return 'An unexpected error occurred.';
}

function isConversationMissingError(cause: unknown): boolean {
  return cause instanceof Error && cause.message === 'Conversation not found.';
}

export default function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="bzk-theme">
      <Shell />
    </ThemeProvider>
  );
}
