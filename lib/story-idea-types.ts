export const MAX_STORY_IDEA_LENGTH = 20000;
export const MAX_STORY_FILE_BYTES = 2 * 1024 * 1024;

export interface ComparableBook {
  id: string;
  title: string;
  author: string;
  published: string;
  sourceUrl: string;
  evidence: string;
  premise: string;
}
export interface IdeaOptionMetadata {
  isOriginal?: boolean;
  recommendationRank?: number;
  recommendation?: string;
  changes?: string;
  comparables?: ComparableBook[];
  evidenceNote?: string;
}
