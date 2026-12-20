import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import { keys, queryClient } from '../src/api/queries';
import { Composer } from '../src/chat/Composer';
import { MessageBubble } from '../src/chat/MessageBubble';
import { OutgoingBubble } from '../src/chat/OutgoingBubble';
import { toWaveform } from '../src/chat/voiceRecorder';
import { request } from '../src/realtime/socket';
import { clearOutbox, retryMessage, sendMessage, useOutbox } from '../src/stores/outbox';
import { resetUi } from '../src/stores/ui';
import { BOB, conversation, ME, message } from './fixtures';

vi.mock(import('../src/realtime/socket'), async (original) => {
  const actual = await original();
  actual.socket.connected = true;
  return { ...actual, request: vi.fn(), notify: vi.fn() };
});
// The answer depends on the event, which a mock cannot express.
const requestMock = vi.mocked(request as (event: string, payload: unknown) => Promise<unknown>);

const show = (ui: ReactNode) =>
  render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

beforeEach(() => {
  queryClient.clear();
  queryClient.setQueryData(keys.me, ME);
  requestMock.mockReset().mockResolvedValue(null);
  clearOutbox();
  resetUi();
});

function showBubble(item: ReturnType<typeof message>) {
  const props = { onReply: vi.fn(), onEdit: vi.fn(), onJumpTo: vi.fn() };
  show(
    <MessageBubble
      message={item}
      conversation={conversation()}
      mine={item.sender.id === ME.id}
      showSender
      {...props}
    />,
  );
  return props;
}

describe('MessageBubble', () => {
  it('links web addresses and nothing else', () => {
    showBubble(message({ content: 'See https://example.com/a?b=1. <b>javascript:alert(1)</b>' }));
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://example.com/a?b=1']);
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/<b>javascript/)).toBeInTheDocument();
  });

  it('shows that a sent message was read', () => {
    showBubble(message({ sender: ME, readBy: [BOB.id] }));
    expect(screen.getByText('Read')).toBeInTheDocument();
  });

  it('only offers to edit and delete your own messages', async () => {
    showBubble(message());
    await userEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    expect(screen.getByRole('button', { name: 'Report' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('removes a reaction when it is clicked again', async () => {
    const item = message({ reactions: [{ userId: ME.id, emoji: '👍' }] });
    showBubble(item);
    await userEvent.click(screen.getByRole('button', { name: '👍 You' }));
    expect(requestMock).toHaveBeenCalledWith('message:react', {
      messageId: item.id,
      emoji: '👍',
      active: false,
    });
  });

  it('hides the content and the actions of a deleted message', () => {
    showBubble(message({ content: '', deletedAt: '2026-01-03T00:00:00.000Z' }));
    expect(screen.getByText('Message deleted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Message actions' })).not.toBeInTheDocument();
  });
});

describe('sending', () => {
  it('sends with Enter, and starts a new line with Shift+Enter', async () => {
    requestMock.mockReturnValue(new Promise(() => undefined));
    show(<Composer conversationId="chat" />);
    const input = screen.getByRole('textbox', { name: 'Message' });

    await userEvent.type(input, 'One{Shift>}{Enter}{/Shift}two{Enter}');

    expect(input).toHaveValue('');
    expect(useOutbox.getState().messages).toMatchObject([
      { content: 'One\ntwo', status: 'sending' },
    ]);
  });

  it('keeps a failed message and sends it again with the same id', async () => {
    requestMock.mockRejectedValueOnce(new ApiError(400, 'FORBIDDEN', 'You cannot message Bob'));
    const draft = { conversationId: 'other chat', type: 'text', content: 'Hi' } as const;
    sendMessage({ ...draft, replyTo: null, file: null });
    await vi.waitFor(() => expect(useOutbox.getState().messages[0]?.status).toBe('failed'));

    const [failed] = useOutbox.getState().messages;
    if (!failed) throw new Error('The message is missing');
    show(<OutgoingBubble message={failed} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Not sent. You cannot message Bob');

    requestMock.mockResolvedValueOnce(message());
    retryMessage(failed.clientId);
    await vi.waitFor(() => expect(useOutbox.getState().messages).toEqual([]));
    const ids = requestMock.mock.calls.map(
      ([, payload]) => (payload as { clientId: string }).clientId,
    );
    expect(ids).toEqual([failed.clientId, failed.clientId]);
  });
});

describe('toWaveform', () => {
  it('reduces the levels to bars from 0 to 100', () => {
    const bars = toWaveform(
      Array.from({ length: 500 }, (_, index) => index / 1000),
      48,
    );
    expect(bars).toHaveLength(48);
    expect(bars.at(-1)).toBe(100);
    expect(bars.every((bar) => Number.isInteger(bar) && bar >= 0 && bar <= 100)).toBe(true);
  });

  it('works for very short recordings', () => {
    expect(toWaveform([])).toEqual([]);
    expect(toWaveform([0.5, 0.25])).toEqual([100, 50]);
  });
});
