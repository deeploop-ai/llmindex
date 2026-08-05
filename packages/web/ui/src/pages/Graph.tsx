import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { graphHtmlUrl } from '@/api/vault';
import { Button } from '@/components/ui/button';

export function Graph() {
  const { t } = useTranslation(['common', 'home']);
  const [key, setKey] = useState(0);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-border px-6 py-3">
        <h1 className="text-sm font-medium">{t('home:cards.graph.title')}</h1>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setKey((k) => k + 1)}
          title={t('common:refresh')}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t('common:refresh')}
        </Button>
      </header>
      <div className="flex-1">
        <iframe
          key={key}
          src={graphHtmlUrl()}
          title="Knowledge graph"
          className="h-full w-full border-0 bg-white"
        />
      </div>
    </div>
  );
}
