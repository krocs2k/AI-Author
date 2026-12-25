import type { IdeaOptionMetadata } from '@/lib/story-idea-types';

export function IdeaEvidence({ option }: { option: IdeaOptionMetadata }) {
  return (
    <div className="mt-3 space-y-2 text-xs text-gray-300">
      {option.changes && !option.isOriginal && <p><strong className="text-teal-300">Variation: </strong>{option.changes}</p>}
      {option.recommendation && <p>{option.recommendation}</p>}
      {!!option.comparables?.length && <details onClick={e => e.stopPropagation()}>
        <summary className="cursor-pointer text-teal-300">Comparable books & sources</summary>
        <ul className="mt-2 space-y-2">
          {option.comparables.map(book => <li key={book.id}>
            <a href={book.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline text-teal-300" onClick={e => e.stopPropagation()}>{book.title}</a> — {book.author} ({book.published})
            <p className="mt-1">{book.evidence}</p>
          </li>)}
        </ul>
      </details>}
      {option.evidenceNote && <p className="text-gray-400">{option.evidenceNote}</p>}
    </div>
  );
}
