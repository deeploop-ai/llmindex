import { Send, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface ChatInputProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  submitLabel?: string;
}

export function ChatInput({ onSend, onStop, disabled, placeholder, autoFocus, submitLabel }: ChatInputProps) {
  const { t } = useTranslation('chat');
  const [value, setValue] = useState('');
  const [rows, setRows] = useState(1);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const canSend = value.trim().length > 0 && !disabled;

  const submit = () => {
    if (!canSend) return;
    onSend(value.trim());
    setValue('');
    setRows(1);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const onInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setValue(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    setRows(Math.min(8, Math.max(1, Math.ceil(el.scrollHeight / 24))));
  };

  return (
    <div className="glass flex items-end gap-2 rounded-2xl p-2 pl-4 shadow-lg shadow-black/5">
      <textarea
        ref={textareaRef}
        rows={rows}
        value={value}
        onChange={onInput}
        onKeyDown={onKeyDown}
        placeholder={placeholder ?? t('input.placeholder')}
        autoFocus={autoFocus}
        disabled={disabled}
        className="max-h-[200px] flex-1 resize-none bg-transparent py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:opacity-60"
      />
      {disabled ? (
        <button
          onClick={onStop}
          title={t('input.stop')}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-destructive text-destructive-foreground shadow-sm transition-colors hover:bg-destructive/90"
        >
          <Square className="h-4 w-4" />
        </button>
      ) : (
        <button
          onClick={submit}
          disabled={!canSend}
          title={submitLabel ?? t('input.send')}
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-all',
            canSend ? 'hover:bg-primary/90' : 'cursor-not-allowed opacity-40',
          )}
        >
          <Send className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
