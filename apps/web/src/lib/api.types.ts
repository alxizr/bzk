import type { Message } from '@bzk/contracts';

export interface ChatRequestTextPart {
  type: 'text';
  text: string;
}

export interface ChatRequestMessage {
  id: string;
  role: Message['role'];
  parts: ChatRequestTextPart[];
}
