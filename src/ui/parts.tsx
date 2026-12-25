import { ExternalLink, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Source } from '../lib/types';
import type { Live } from './util';

function SourceLink({ source }: { source: Source }) {
  return (
    <a className="source" href={source.url} target="_blank" rel="noreferrer">
      {source.name}
      <ExternalLink size={11} aria-hidden />
    </a>
  );
}

export function Skeleton({ lines = 3, tall = false }: { lines?: number; tall?: boolean }) {
  return (
    <div className={`skeleton${tall ? ' tall' : ''}`} role="status" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

/** Loading, failure and "nothing there" handled once, so every panel says the same thing. */
export function LiveBlock<T>({
  live,
  retry,
  empty,
  lines,
  tall,
  credit = true,
  isEmpty,
  children,
}: {
  live: Live<T>;
  retry: () => void;
  empty?: string;
  lines?: number;
  tall?: boolean;
  credit?: boolean;
  isEmpty?: (data: T) => boolean;
  children: (data: T) => ReactNode;
}) {
  if (live.state === 'idle' || live.state === 'loading') return <Skeleton lines={lines} tall={tall} />;
  if (live.state === 'error') {
    return (
      <p className="notice">
        Couldn’t load this. {live.message}{' '}
        <button type="button" className="link" onClick={retry}>
          <RotateCcw size={13} aria-hidden /> Try again
        </button>
      </p>
    );
  }
  const { data, source } = live.value;
  if (data === null || isEmpty?.(data)) return empty ? <p className="notice">{empty}</p> : null;
  return (
    <>
      {children(data)}
      {credit && (
        <p className="credit">
          From <SourceLink source={source} />
        </p>
      )}
    </>
  );
}

export function Section({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="block" id={`s-${id}`} aria-labelledby={`h-${id}`}>
      <header>
        <h3 id={`h-${id}`}>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {rows
        .filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false)
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  );
}
