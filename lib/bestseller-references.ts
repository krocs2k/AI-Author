import type { ComparableBook } from './story-idea-types';

// Source-backed reference set, not a comprehensive chart or live sales feed.
// Publication dates refer to the original release, not later reprints.
export const REFERENCE_REVIEW_DATE = '2026-12-25';
export const BESTSELLER_REFERENCES: ComparableBook[] = [
  { id: 'happy-place', title: 'Happy Place', author: 'Emily Henry', published: '2023-04-25', sourceUrl: 'https://www.penguinrandomhouse.com/books/704944/happy-place-by-emily-henry/', evidence: 'Publisher identifies this title as a #1 New York Times bestseller.', premise: 'Former partners hide their breakup during a final annual vacation with their closest friends. Second-chance romance, fake relationship, forced proximity, chosen family.' },
  { id: 'sea-of-tranquility', title: 'Sea of Tranquility', author: 'Emily St. John Mandel', published: '2022-04-05', sourceUrl: 'https://www.penguinrandomhouse.com/books/692735/sea-of-tranquility-by-emily-st-john-mandel/', evidence: 'Publisher identifies this title as a New York Times bestseller.', premise: 'An anomaly connects a young exile, a novelist from a moon colony, and an investigator across centuries. Time travel, linked lives, isolation, human connection, reality and ethical intervention.' },
  { id: 'lessons-in-chemistry', title: 'Lessons in Chemistry', author: 'Bonnie Garmus', published: '2022-04-05', sourceUrl: 'https://www.penguinrandomhouse.com/books/677234/lessons-in-chemistry-by-bonnie-garmus/', evidence: 'Publisher identifies this title as a #1 global bestseller.', premise: 'A chemist facing sexism in 1960s California becomes a television cooking-show host and challenges social expectations. Professional exclusion, unexpected platform, single motherhood, resilience, social change.' },
  { id: 'september-house', title: 'The September House', author: 'Carissa Orlando', published: '2023-09-05', sourceUrl: 'https://www.penguinrandomhouse.com/books/714417/the-september-house-by-carissa-orlando/', evidence: 'Publisher catalog labels this title Best Seller; no specific chart position is claimed.', premise: 'A woman refuses to abandon her haunted Victorian home. Her husband disappears and her daughter arrives to investigate as annual hauntings intensify. Domestic secrets, haunted house, denial, missing family member, dark humor.' },
  { id: 'housemaid', title: 'The Housemaid', author: 'Freida McFadden', published: '2022-04-26', sourceUrl: 'https://bookouture.com/books/2616/', evidence: 'Publisher identifies this title as a New York Times and Sunday Times bestseller.', premise: 'A live-in housemaid seeking a fresh start enters a wealthy household filled with secrets and manipulation. Domestic suspense, hidden past, power imbalance, psychological reversals.' },
  { id: 'fourth-wing', title: 'Fourth Wing', author: 'Rebecca Yarros', published: '2023-05-02', sourceUrl: 'https://services.raincoast.com/scripts/b2b.wsc/featured?hh_isbn=9781649374042&ht_orig_from=raincoast', evidence: 'Distributor identifies this title as a New York Times bestseller.', premise: 'A physically vulnerable young woman is forced into a lethal dragon-rider war college. Survival through intelligence, rivalries and romance, dangerous training, hidden institutional secrets and war.' },
];

export function recentBestsellerReferences(now = new Date()): ComparableBook[] {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);
  return BESTSELLER_REFERENCES.filter(book => {
    const date = new Date(`${book.published}T00:00:00Z`);
    return date >= cutoff && date <= now;
  });
}
