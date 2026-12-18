import React from 'react';

function renderInline(value: string): React.ReactNode[] {
  const parts = value.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|\x60[^\x60]+\x60)/g);
  return parts.map((part, index) => {
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if ((part.startsWith('*') && part.endsWith('*')) || (part.startsWith('_') && part.endsWith('_'))) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={index} className="rounded bg-dark-surface-container-high px-1.5 py-0.5 font-mono text-sm">{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

export function MarkdownContent({ content }: { content: string }) {
  const lines = (content ?? '').replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    if (line.trim().startsWith('```')) {
      const language = line.trim().slice(3).trim();
      index += 1;
      const code: string[] = [];
      while (index < lines.length && !lines[index].trim().startsWith('```')) code.push(lines[index++]);
      if (index < lines.length) index += 1;
      blocks.push(<pre key={blocks.length} className="my-3 overflow-x-auto rounded-lg bg-dark-surface-container-high p-3 text-sm"><code data-language={language}>{code.join('\n')}</code></pre>);
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (heading) {
      const level = Math.min(heading[1].length, 4);
      const className = level <= 2 ? 'mt-5 mb-2 font-headline text-title-md' : 'mt-4 mb-1 font-headline text-body-lg font-semibold';
      blocks.push(React.createElement(['h1','h2','h3','h4'][level - 1], { key: blocks.length, className }, renderInline(heading[2])));
      index += 1;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: React.ReactNode[] = [];
      while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
        items.push(<li key={items.length}>{renderInline(lines[index].replace(/^\s*[-*+]\s+/, ''))}</li>);
        index += 1;
      }
      blocks.push(<ul key={blocks.length} className="my-3 list-disc space-y-1 pl-6">{items}</ul>);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: React.ReactNode[] = [];
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(<li key={items.length}>{renderInline(lines[index].replace(/^\s*\d+[.)]\s+/, ''))}</li>);
        index += 1;
      }
      blocks.push(<ol key={blocks.length} className="my-3 list-decimal space-y-1 pl-6">{items}</ol>);
      continue;
    }

    if (/^\s*&gt;|^\s*>/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ''));
      blocks.push(<blockquote key={blocks.length} className="my-3 border-l-2 border-dark-primary/60 pl-4 text-dark-on-surface-variant">{quote.map((q, i) => <p key={i}>{renderInline(q)}</p>)}</blockquote>);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^(#{1,6})\s+/.test(lines[index].trim()) && !/^\s*[-*+]\s+/.test(lines[index]) && !/^\s*\d+[.)]\s+/.test(lines[index]) && !lines[index].trim().startsWith('```')) {
      paragraph.push(lines[index++].trim());
    }
    blocks.push(<p key={blocks.length} className="my-2 leading-relaxed">{renderInline(paragraph.join(' '))}</p>);
  }

  return <div className="break-words text-dark-on-surface">{blocks}</div>;
}
