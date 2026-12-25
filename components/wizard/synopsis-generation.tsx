
'use client';

import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { LoadingSpinner } from '@/components/ui/loading-spinner';
import { Synopsis, GenreAnalysis, AuthorAnalysis } from '@/lib/types';
import { IdeaEvidence } from './idea-evidence';
import { RefreshCw, TrendingUp, Users, BookOpen, CheckCircle } from 'lucide-react';

interface SynopsisGenerationProps {
  hasStoryIdea?: boolean;
  genreAnalysis?: GenreAnalysis;
  authorAnalysis?: AuthorAnalysis;
  synopses?: Synopsis[];
  selectedSynopsis?: string;
  selectedSynopsisId?: string;
  customTopic?: string;
  onTopicChange: (topic: string) => void;
  onSynopsisSelect: (synopsisId: string) => void;
  onRegenerateSynopses: () => void;
  onNext: () => void;
  isLoading?: boolean;
}

export function SynopsisGeneration({
  hasStoryIdea,
  genreAnalysis,
  authorAnalysis,
  synopses,
  selectedSynopsis,
  selectedSynopsisId,
  customTopic,
  onTopicChange,
  onSynopsisSelect,
  onRegenerateSynopses,
  onNext,
  isLoading
}: SynopsisGenerationProps) {
  return (
    <div className="max-w-7xl mx-auto">
      <div className="text-center mb-8">
        <h2 className="text-3xl font-bold text-gray-100 mb-4">
          {hasStoryIdea ? 'Your Idea, Your Possibilities' : 'Research Analysis Complete'}
        </h2>
        <p className="text-lg text-gray-400">
          {hasStoryIdea ? 'Original keeps your exact idea—even if you selected a different trope. The other options are creative variations, ranked by editorial judgment, with sources where a close comparison exists.' : 'Based on our analysis, here are your custom book concepts'}
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-8 mb-8">
        {/* Analysis Results */}
        <div className="lg:col-span-1 space-y-4">
          {hasStoryIdea ? <Card><CardHeader><CardTitle className="text-teal-300">About these recommendations</CardTitle></CardHeader><CardContent className="text-sm text-gray-300 space-y-3"><p>Comparisons use a limited, sourced reference set, reviewed December 25, 2026. Only original publication dates within the last five years qualify at generation time.</p><p>Ranking reflects editorial judgment among these ideas, not measured odds of bestseller success. If no close comparable exists, the option says so.</p><p>Your Original is preserved word-for-word. Missing story details remain yours to decide.</p></CardContent></Card> : <>
          <Card className="border-teal-500/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-teal-400">
                <TrendingUp size={20} />
                MojoSauce Analysis
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <h4 className="font-semibold text-gray-200 mb-2">Success Factors</h4>
                <div className="flex flex-wrap gap-1">
                  {genreAnalysis?.successFactors?.slice(0, 3).map((factor, index) => (
                    <Badge key={index} variant="outline" className="text-xs text-white border-teal-500/50 bg-teal-500/10">
                      {factor}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-gray-200 mb-1">Average Structure</h4>
                <p className="text-sm text-gray-400">
                  {genreAnalysis?.avgChapters || 20} chapters, {genreAnalysis?.avgWordsPerChapter?.toLocaleString('en-US') || '3,500'} words each
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border-purple-500/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-purple-400">
                <Users size={20} />
                SecretSauce Analysis
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <h4 className="font-semibold text-gray-200 mb-2">Humanization Techniques</h4>
                <div className="flex flex-wrap gap-1">
                  {authorAnalysis?.humanizationTechniques?.slice(0, 3).map((technique, index) => (
                    <Badge key={index} variant="outline" className="text-xs text-white border-purple-500/50 bg-purple-500/10">
                      {technique}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-gray-200 mb-1">Voice Elements</h4>
                <p className="text-sm text-gray-400">
                  {authorAnalysis?.commonVoiceElements?.slice(0, 2).join(', ') || 'Authentic voice, Personal touch'}
                </p>
              </div>
            </CardContent>
          </Card>
          </>}
        </div>

        {/* Synopsis Generation */}
        <div className="lg:col-span-2">
          <div className="mb-6">
            <label className="block text-sm font-medium text-gray-300 mb-2">
              Optional: Add specific topic or theme
            </label>
            <Input
              placeholder="e.g., time travel, corporate intrigue, family secrets..."
              value={customTopic || ''}
              onChange={(e) => onTopicChange(e.target.value)}
              className="max-w-md"
            />
          </div>

          <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-semibold text-gray-100 flex items-center gap-2">
              <BookOpen size={20} />
              Generated Synopses
            </h3>
            <Button
              variant="outline"
              onClick={onRegenerateSynopses}
              disabled={isLoading}
              className="flex items-center gap-2"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
              Regenerate
            </Button>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <LoadingSpinner size="lg" />
              <span className="ml-3 text-gray-400">Generating synopses...</span>
            </div>
          ) : (
            <div className="grid gap-4 mb-6">
              {Array.isArray(synopses) && synopses.length > 0 ? (
                synopses.map((synopsis) => (
                  <Card
                    key={synopsis.id}
                    className={`cursor-pointer transition-all duration-200 hover:scale-105 hover:shadow-lg ${
                      selectedSynopsisId === synopsis.id
                        ? 'border-teal-500 bg-teal-500/10'
                        : 'border-gray-700 hover:border-gray-600'
                    }`}
                    onClick={() => onSynopsisSelect(synopsis.id)}
                  >
                    <CardContent className="p-4">
                      <div className="flex justify-between items-start mb-3">
                        <Badge variant="success" className="text-xs">
                          {synopsis.isOriginal !== undefined ? synopsis.isOriginal ? 'Original' : synopsis.recommendationRank ? `Creative variation #${synopsis.recommendationRank}` : 'Creative suggestion — no close comparable' : `${synopsis.successProbability}% Success Probability`}
                        </Badge>
                      </div>
                      <p className="text-sm leading-relaxed text-gray-300 whitespace-pre-wrap">
                        {synopsis.content}
                      </p>
                      {synopsis.isOriginal !== undefined && <IdeaEvidence option={synopsis} />}
                    </CardContent>
                  </Card>
                ))
              ) : (
                <div className="flex items-center justify-center py-12">
                  <div className="text-center">
                    <BookOpen size={48} className="mx-auto text-gray-500 mb-4" />
                    <h3 className="text-lg font-medium text-gray-400 mb-2">
                      No synopses available
                    </h3>
                    <p className="text-sm text-gray-500 mb-4">
                      Click "Regenerate" to create new book concepts
                    </p>
                    <Button
                      variant="outline"
                      onClick={onRegenerateSynopses}
                      className="flex items-center gap-2"
                    >
                      <RefreshCw size={16} />
                      Generate Synopses
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="text-center">
            <Button
              onClick={onNext}
              disabled={!selectedSynopsis || isLoading}
              size="lg"
              className="px-8"
            >
              Select Synopsis & Generate Titles
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
