
'use client';

import { CurrentYear } from '@/components/current-year';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSession, signOut } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BookSession, WizardStep, Synopsis, BookTitle, Chapter, BookMetrics, Character, CharacterRecommendations, CharacterRole, ChapterRecommendations } from '@/lib/types';
import { ProgressBar } from './wizard/progress-bar';
import { GenreSelection } from './wizard/genre-selection';
import { TropeSelection, Trope } from './wizard/trope-selection';
import { SynopsisGeneration } from './wizard/synopsis-generation';
import { TitlePlanning } from './wizard/title-planning';
import { CharacterGeneration } from './wizard/character-generation';
import { ContentCreation } from './wizard/content-creation';
import { MarketingFinalization } from './wizard/marketing-finalization';
import { CoverArt } from './wizard/cover-art';
import { AnimatedProgress, PROGRESS_CONFIGS, ProgressStep } from './ui/animated-progress';
import { isPlaceholderChapterTitle } from '@/lib/export-clean';
import { calculateReadTime, generateHumanizationScore, generateSuccessProbability, simulateAnalysisDelay, downloadAsFile, downloadBookAsPDF, downloadBookAsDocx, downloadBookAsText, downloadBookAsEpub, downloadCharacterBibleAsDocx, downloadLocationBibleAsDocx, collectDownloads, downloadFilesAsZip } from '@/lib/utils';
import { BOOK_GENRES } from '@/lib/genres';
import { Button } from './ui/button';
import { BookOpen, LogOut, Shield, User, RotateCcw, FolderOpen, Save, Check, Loader2, CloudOff } from 'lucide-react';
import { SaveBookDialog } from '@/components/wizard/save-book-dialog';
import { ThemePicker } from '@/components/theme-picker';

const WIZARD_STEPS: WizardStep[] = [
  { id: 1, title: 'Genre', description: 'Select your book genre', completed: false },
  { id: 2, title: 'Tropes', description: 'Choose a story trope', completed: false },
  { id: 3, title: 'Synopsis', description: 'Generate book concepts', completed: false },
  { id: 4, title: 'Title & Plan', description: 'Choose title and structure', completed: false },
  { id: 5, title: 'Characters', description: 'Create your cast', completed: false },
  { id: 6, title: 'Content', description: 'Write your book', completed: false },
  { id: 7, title: 'Cover Art', description: 'Generate book cover', completed: false },
  { id: 8, title: 'Marketing', description: 'Create marketing assets', completed: false },
];

// Cover prompt entries may come back from the model as objects ({ title, prompt })
// instead of plain strings. Coerce every entry to a string so React never tries to
// render a raw object (React error #31).
const coverPromptToString = (item: any): string => {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const t = item.title || item.name || '';
    const p = item.prompt || item.description || item.text || '';
    if (t && p) return `${t}: ${p}`;
    return p || t || JSON.stringify(item);
  }
  return String(item ?? '');
};
const normalizeCoverList = (arr: any): string[] =>
  Array.isArray(arr) ? arr.map(coverPromptToString) : [];

export default function AIAuthorWizard() {
  const { data: userSession } = useSession() || {};
  const router = useRouter();
  const isAdmin = (userSession?.user as any)?.role === 'ADMIN';
  
  const [sessionId, setSessionId] = useState<string>('');
  const [ideaError, setIdeaError] = useState('');
  const pendingSaveRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const tropeRequestRef = useRef(false);
  const synopsisRequestRef = useRef(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [session, setSession] = useState<Partial<BookSession>>({});
  const [isLoading, setIsLoading] = useState<{ [key: string]: boolean }>({});
  const [storyBibleContext, setStoryBibleContext] = useState<any>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  
  // Animated progress state
  const [progressConfig, setProgressConfig] = useState<{
    isVisible: boolean;
    title: string;
    icon: 'analyze' | 'synopsis' | 'title' | 'content' | 'marketing' | 'general';
    steps: ProgressStep[];
    currentStepIndex: number;
  }>({
    isVisible: false,
    title: '',
    icon: 'general',
    steps: [],
    currentStepIndex: 0,
  });

  const startProgress = useCallback((configKey: keyof typeof PROGRESS_CONFIGS) => {
    const config = PROGRESS_CONFIGS[configKey];
    setProgressConfig({
      isVisible: true,
      title: config.title,
      icon: config.icon,
      steps: config.steps.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' })),
      currentStepIndex: 0,
    });
  }, []);

  const advanceProgress = useCallback((detail?: string) => {
    setProgressConfig(prev => {
      const newSteps = [...prev.steps];
      const nextIndex = prev.currentStepIndex + 1;
      
      // Complete current step
      if (prev.currentStepIndex < newSteps.length) {
        newSteps[prev.currentStepIndex] = { ...newSteps[prev.currentStepIndex], status: 'completed' };
      }
      // Set next step as active
      if (nextIndex < newSteps.length) {
        newSteps[nextIndex] = { ...newSteps[nextIndex], status: 'active', detail };
      }
      
      return {
        ...prev,
        steps: newSteps,
        currentStepIndex: Math.min(nextIndex, newSteps.length - 1),
      };
    });
  }, []);

  const completeProgress = useCallback(() => {
    setProgressConfig(prev => ({
      ...prev,
      steps: prev.steps.map(s => ({ ...s, status: 'completed' })),
    }));
    setTimeout(() => {
      setProgressConfig(prev => ({ ...prev, isVisible: false }));
    }, 600);
  }, []);

  const hideProgress = useCallback(() => {
    setProgressConfig(prev => ({ ...prev, isVisible: false }));
  }, []);

  const searchParams = useSearchParams();

  // Key under which we remember the user's active in-progress book so a page
  // reload after a crash / lost connection resumes exactly where they left off.
  const ACTIVE_SESSION_KEY = 'aiAuthorActiveSession';

  const rememberActiveSession = useCallback((id: string) => {
    if (!id) return;
    try { window.localStorage.setItem(ACTIVE_SESSION_KEY, id); } catch {}
  }, []);

  // Apply a fetched session record to the wizard state (first load and resume).
  const applySessionData = useCallback(async (data: any) => {
    setSessionId(data.id);
    rememberActiveSession(data.id);
    const restored: any = {
              id: data.id,
              name: data.name,
              folderId: data.folderId,
              selectedGenre: data.selectedGenre,
              selectedGenres: data.selectedGenres,
              genreAnalysis: data.genreAnalysis,
              authorAnalysis: data.authorAnalysis,
              storyIdea: data.storyIdea || '',
              customTopic: data.customTopic,
              tropes: data.tropes,
              selectedTrope: data.selectedTrope,
              selectedSynopsis: data.selectedSynopsis,
              selectedSynopsisId: data.synopses?.find((s: any) => s.content === data.selectedSynopsis)?.id,
              synopses: data.synopses,
              selectedTitle: data.selectedTitle,
              customTitle: data.customTitle,
              generatedTitles: data.generatedTitles,
              plannedChapters: data.plannedChapters,
              wordsPerChapter: data.wordsPerChapter,
              forward: data.forward,
              forwardWordCount: data.forwardWordCount,
              chapters: data.chapters || [],
              characters: data.characters || undefined,
              coverPrompts: data.coverPrompts
                ? {
                    front: normalizeCoverList(data.coverPrompts.front || data.coverPrompts.frontCovers),
                    back: normalizeCoverList(data.coverPrompts.back || data.coverPrompts.backCovers),
                  }
                : undefined,
              salesCopy: data.salesCopy,
              backCoverCopy: data.backCoverCopy,
              totalWordCount: data.totalWordCount,
              estimatedReadTime: data.estimatedReadTime,
              humanizationScore: data.humanizationScore,
              successProbability: data.successProbability,
              coverImageUrl: data.coverImageUrl,
              coverImagePrompt: data.coverImagePrompt,
              coverImageModel: data.coverImageModel,
              authorName: data.authorName,
              publishingInfo: data.publishingInfo,
              backCoverImageUrl: data.backCoverImageUrl,
              backCoverImagePrompt: data.backCoverImagePrompt,
              backCoverImageModel: data.backCoverImageModel,
              seriesId: data.seriesId,
              seriesOrder: data.seriesOrder,
              currentStep: data.currentStep,
              completedSteps: data.completedSteps,
            };
    setSession(restored);
    setCurrentStep(data.currentStep || 1);

    // Load Story Bible if this book belongs to a series
    if (data.seriesId) {
      try {
        const bibleRes = await fetch(`/api/series/${data.seriesId}/bible`);
        if (bibleRes.ok) {
          const bibleData = await bibleRes.json();
          setStoryBibleContext(bibleData.bible);
        }
      } catch (e) {
        console.warn('Failed to load story bible context:', e);
      }
    }
  }, [rememberActiveSession]);

  const createNewSession = useCallback(async () => {
    const response = await fetch('/api/session', { method: 'POST' });
    const data = await response.json();
    setSessionId(data.sessionId);
    rememberActiveSession(data.sessionId);
  }, [rememberActiveSession]);

  // Initialize session:
  //   ?sessionId=XYZ -> open that specific book
  //   ?new=1         -> always start a fresh book
  //   (bare url)     -> resume the last active book (autosave recovery), else start fresh
  useEffect(() => {
    const existingId = searchParams?.get('sessionId') || null;
    const forceNew = searchParams?.get('new') === '1';
    const initSession = async () => {
      try {
        const tryLoad = async (id: string) => {
          const res = await fetch(`/api/session?sessionId=${id}`);
          if (!res.ok) return false;
          const data = await res.json();
          await applySessionData(data);
          return true;
        };
        if (existingId) {
          if (await tryLoad(existingId)) return;
        } else if (!forceNew) {
          let stored: string | null = null;
          try { stored = window.localStorage.getItem(ACTIVE_SESSION_KEY); } catch {}
          if (stored && (await tryLoad(stored))) return;
        }
        await createNewSession();
      } catch (error) {
        console.error('Failed to initialize session:', error);
      }
    };
    initSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSession = async (updates: Partial<BookSession>): Promise<boolean> => {
    if (!sessionId) return false;
    setSession(prev => ({ ...prev, ...updates }));
    setSaveStatus('saving');
    // Serialize saves so a slow earlier edit cannot overwrite a newer idea/selection.
    const save = pendingSaveRef.current.then(async () => {
      try {
        const res = await fetch('/api/session', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, ...updates }),
        });
        if (!res.ok) console.error('Session save failed:', res.status);
        setSaveStatus(res.ok ? 'saved' : 'error');
        return res.ok;
      } catch (error) {
        console.error('Failed to update session:', error);
        setSaveStatus('error');
        return false;
      }
    });
    pendingSaveRef.current = save;
    return save;
  };

  const startNewSession = async () => {
    try {
      const response = await fetch('/api/session', { method: 'POST' });
      const data = await response.json();
      setSessionId(data.sessionId);
      rememberActiveSession(data.sessionId);
      setSession({});
      setCurrentStep(1);
      setIsLoading({});
      setSaveStatus('idle');
    } catch (error) {
      console.error('Failed to start new session:', error);
    }
  };

  const calculateMetrics = (chapters: Chapter[] = [], forward?: string): BookMetrics => {
    const forwardWordCount = forward?.split(/\s+/).length || 0;
    const chapterWordCount = chapters.reduce((sum, chapter) => sum + (chapter.wordCount || 0), 0);
    const totalWordCount = forwardWordCount + chapterWordCount;
    
    const avgHumanization = chapters.length > 0 
      ? chapters.reduce((sum, chapter) => sum + (chapter.humanizationScore || 0), 0) / chapters.length
      : 0;
    
    return {
      totalWordCount,
      estimatedReadTime: calculateReadTime(totalWordCount),
      humanizationScore: Math.round(avgHumanization),
      successProbability: generateSuccessProbability(),
    };
  };

  // Step 1: Genre Selection
  // Build a human-readable (hybrid) genre label from selected genre ids
  const buildGenreLabel = (ids: string[]) =>
    ids
      .map((id) => BOOK_GENRES.find((g) => g.id === id)?.name || id)
      .filter(Boolean)
      .join(' + ');

  // Resolve the currently selected genre ids, with backward-compat for
  // older sessions that only stored a single `selectedGenre` id.
  const getSelectedGenreIds = (): string[] => {
    if (session.selectedGenres && session.selectedGenres.length > 0) {
      return session.selectedGenres;
    }
    if (session.selectedGenre && BOOK_GENRES.find((g) => g.id === session.selectedGenre)) {
      return [session.selectedGenre];
    }
    return [];
  };

  const clearedIdeaChoices = { tropes: [], selectedTrope: null, synopses: [], selectedSynopsis: '', selectedSynopsisId: '' };
  const handleStoryIdeaChange = (storyIdea: string) => {
    setSession(prev => ({ ...prev, storyIdea, ...clearedIdeaChoices }));
    setSaveStatus('idle');
    setIdeaError('');
  };
  const saveStoryIdea = () => updateSession({ storyIdea: session.storyIdea || '', tropes: session.tropes || [], selectedTrope: session.selectedTrope || null, synopses: session.synopses || [], selectedSynopsis: session.selectedSynopsis || '' });
  const handleApplyGenres = (ids: string[]) => {
    updateSession({ selectedGenres: ids, selectedGenre: buildGenreLabel(ids), ...clearedIdeaChoices });
  };

  const handleGenreToggle = (genreId: string) => {
    const current = getSelectedGenreIds();
    const next = current.includes(genreId)
      ? current.filter((g) => g !== genreId)
      : [...current, genreId];
    const label = buildGenreLabel(next);
    updateSession({ selectedGenres: next, selectedGenre: label, ...clearedIdeaChoices });
  };

  const handleGenreNext = async () => {
    if (!session.selectedGenre) {
      console.error('No genre selected');
      return;
    }
    
    setIdeaError('');
    setIsLoading({ genre: true });
    if (!(await saveStoryIdea())) {
      setIdeaError('Could not save your idea. Please retry before continuing.');
      setIsLoading({});
      return;
    }
    // Idea-based recommendations use the sourced comparison set, not legacy genre estimates.
    if (session.storyIdea?.trim()) {
      if (await updateSession({ currentStep: 2 })) setCurrentStep(2);
      else setIdeaError('Could not save your progress. Please retry.');
      setIsLoading({});
      return;
    }
    startProgress('genreAnalysis');
    
    try {
      // Step 1: Initialize
      advanceProgress('Initializing AI analysis');
      await new Promise(r => setTimeout(r, 500));
      advanceProgress('Fetching bestseller data');
      
      console.log('Starting genre analysis for:', session.selectedGenre);
      
      // Step 2: MojoSauce analysis
      const response = await fetch('/api/analyze-genre', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ genre: session.selectedGenre }),
      });
      
      advanceProgress('Analyzing author techniques');
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Genre analysis API error:', response.status, errorText);
        throw new Error(`API error: ${response.status}`);
      }
      
      const analysis = await response.json();
      console.log('Genre analysis received:', { 
        hasMojoSauce: !!analysis.mojoSauce, 
        hasSecretSauce: !!analysis.secretSauce 
      });
      
      // Step 3: SecretSauce
      advanceProgress('Compiling insights');
      await new Promise(r => setTimeout(r, 300));
      
      // Validate that we have the required data
      if (!analysis.mojoSauce || !analysis.secretSauce) {
        console.error('Invalid analysis response - missing mojoSauce or secretSauce');
        throw new Error('Invalid analysis response');
      }
      
      // Update session state directly first for immediate UI update
      setSession(prev => ({
        ...prev,
        genreAnalysis: analysis.mojoSauce,
        authorAnalysis: analysis.secretSauce,
        currentStep: 2,
      }));
      
      // Then persist to backend
      if (sessionId) {
        setSaveStatus('saving');
        fetch('/api/session', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            sessionId,
            genreAnalysis: analysis.mojoSauce,
            authorAnalysis: analysis.secretSauce,
            currentStep: 2,
          }),
        })
          .then(res => setSaveStatus(res.ok ? 'saved' : 'error'))
          .catch(err => { console.error('Session sync error:', err); setSaveStatus('error'); });
      }
      
      completeProgress();
      setCurrentStep(2);
      
      // The step-entry effect fetches tropes once after navigation.
      
      console.log('Genre analysis complete, moving to step 2 (tropes)');
      
    } catch (error) {
      console.error('Genre analysis failed:', error);
      hideProgress();
    } finally {
      setIsLoading({ genre: false });
    }
  };

  // Step 2: Trope Selection
  const fetchTropes = async (genreId: string) => {
    if (tropeRequestRef.current) return;
    tropeRequestRef.current = true;
    setIsLoading(prev => ({ ...prev, tropes: true }));
    setIdeaError('');
    try {
      const response = await fetch('/api/generate-tropes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ genre: genreId, storyIdea: session.storyIdea }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.tropes)) throw new Error(data.error || 'Could not generate tropes. Please retry.');
      if (!(await updateSession({ ...clearedIdeaChoices, tropes: data.tropes }))) setIdeaError('Options generated, but could not be saved. Please retry.');
    } catch (error) {
      console.error('Failed to fetch tropes:', error);
      setIdeaError(error instanceof Error ? error.message : 'Could not generate tropes. Please retry.');
    } finally {
      tropeRequestRef.current = false;
      setIsLoading(prev => ({ ...prev, tropes: false }));
    }
  };

  const handleTropeSelect = (trope: Trope) => {
    setSession(prev => ({ ...prev, selectedTrope: trope }));
    updateSession({ selectedTrope: trope, synopses: [], selectedSynopsis: '', selectedSynopsisId: '' });
  };

  const handleRegenerateTropes = () => {
    if (session.selectedGenre) {
      fetchTropes(session.selectedGenre);
    }
  };

  const handleTropeNext = () => {
    updateSession({ currentStep: 3 });
    setCurrentStep(3);
  };

  // Step 3: Synopsis Generation
  const handleTopicChange = (topic: string) => {
    updateSession({ customTopic: topic });
  };

  const handleSynopsisSelect = (synopsisId: string) => {
    const selectedSynopsis = session.synopses?.find(s => s.id === synopsisId);
    updateSession({ 
      selectedSynopsis: selectedSynopsis?.content,
      selectedSynopsisId: synopsisId,
    });
  };

  const handleGenerateSynopses = async () => {
    if (synopsisRequestRef.current) return;
    synopsisRequestRef.current = true;
    setIdeaError('');
    setIsLoading({ synopses: true });
    startProgress('synopsisGeneration');
    
    try {
      // Step 1: Preparing
      await new Promise(r => setTimeout(r, 600));
      advanceProgress('Creating unique concepts');
      
      const response = await fetch('/api/generate-synopses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          genre: session.selectedGenre,
          customTopic: session.customTopic,
          storyIdea: session.storyIdea,
          selectedTrope: session.selectedTrope ? {
            isOriginal: session.selectedTrope.isOriginal,
            name: session.selectedTrope.name,
            description: session.selectedTrope.description,
          } : undefined,
          genreAnalysis: session.genreAnalysis,
          seriesContext: storyBibleContext ? {
            plotArcs: storyBibleContext.plotArcs,
            nextBookSuggestions: storyBibleContext.nextBookSuggestions,
            characters: storyBibleContext.characters?.slice(0, 10),
            themes: storyBibleContext.themes,
          } : undefined,
        }),
      });
      
      advanceProgress('Optimizing for market');
      await new Promise(r => setTimeout(r, 500));
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const synopses = await response.json();
      
      // Step 4: Scoring
      advanceProgress(session.storyIdea ? 'Preparing Original and ranked variations' : 'Calculating probabilities');
      await new Promise(r => setTimeout(r, 400));
      
      // Ensure we always have an array
      const validSynopses = Array.isArray(synopses) ? synopses : [];
      
      if (!(await updateSession({ synopses: validSynopses, selectedSynopsis: '', selectedSynopsisId: '' }))) setIdeaError('Synopses generated, but could not be saved. Please retry.');
      completeProgress();
    } catch (error) {
      console.error('Synopsis generation failed:', error);
      hideProgress();
      setIdeaError('Could not generate synopses. Your idea and any previous options are unchanged. Please retry.');
    } finally {
      synopsisRequestRef.current = false;
      setIsLoading({});
    }
  };

  const handleSynopsisNext = async () => {
    if (!session.selectedSynopsis) return;
    
    setIsLoading({ titles: true, chapterRecommendations: true });
    startProgress('titleGeneration');
    
    try {
      // Step 1: Analyzing synopsis
      await new Promise(r => setTimeout(r, 600));
      advanceProgress('Creating title options');
      
      // Fetch titles and chapter recommendations in parallel
      const [titlesResponse, chapterRecResponse] = await Promise.all([
        fetch('/api/generate-titles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            synopsis: session.selectedSynopsis,
            genre: session.selectedGenre,
          }),
        }),
        fetch('/api/generate-chapter-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'getRecommendations',
            genre: session.selectedGenre,
          }),
        })
      ]);
      
      advanceProgress('Evaluating market appeal');
      await new Promise(r => setTimeout(r, 400));
      
      const titles = await titlesResponse.json();
      const chapterRecData = await chapterRecResponse.json();
      
      // Use chapter recommendations if available, otherwise fall back to genre analysis
      const recommendations = chapterRecData.success ? chapterRecData.recommendations : null;
      
      await updateSession({
        generatedTitles: titles,
        chapterRecommendations: recommendations,
        plannedChapters: recommendations?.recommendedChapters || session.genreAnalysis?.avgChapters || 20,
        wordsPerChapter: recommendations?.recommendedWordsPerChapter || session.genreAnalysis?.avgWordsPerChapter || 3500,
        currentStep: 4,
      });
      
      completeProgress();
      setCurrentStep(4);
    } catch (error) {
      console.error('Title generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading({});
    }
  };

  // Generate synopses on step entry
  useEffect(() => {
    if (currentStep === 3 && !session.synopses?.length && session.selectedGenre) {
      handleGenerateSynopses();
    }
  }, [currentStep, session.selectedGenre]);

  // Fetch tropes on step entry (e.g. when resuming a session)
  useEffect(() => {
    if (currentStep === 2 && !session.tropes?.length && session.selectedGenre) {
      fetchTropes(session.selectedGenre);
    }
  }, [currentStep, session.selectedGenre]);

  // Step 3: Title & Planning
  const handleTitleSelect = (titleId: string) => {
    const selectedTitle = session.generatedTitles?.find(t => t.id === titleId);
    updateSession({ 
      selectedTitle: selectedTitle?.title,
      selectedTitleId: titleId,
      customTitle: undefined,
    });
  };

  const handleCustomTitleChange = (title: string) => {
    updateSession({ 
      customTitle: title,
      selectedTitle: undefined,
      selectedTitleId: undefined,
    });
  };

  const handleChaptersChange = (chapters: number) => {
    updateSession({ plannedChapters: chapters });
  };

  const handleWordsPerChapterChange = (words: number) => {
    updateSession({ wordsPerChapter: words });
  };

  const handleRegenerateTitles = async () => {
    if (!session.selectedSynopsis) return;
    
    setIsLoading({ ...isLoading, titles: true });
    startProgress('titleGeneration');
    
    try {
      advanceProgress('Creating title options');
      
      const titlesResponse = await fetch('/api/generate-titles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          synopsis: session.selectedSynopsis,
          genre: session.selectedGenre,
        }),
      });
      
      advanceProgress('Evaluating market appeal');
      await new Promise(r => setTimeout(r, 400));
      
      const titles = await titlesResponse.json();
      
      await updateSession({
        generatedTitles: titles,
        selectedTitle: undefined,
        selectedTitleId: undefined,
        customTitle: undefined,
      });
      
      completeProgress();
    } catch (error) {
      console.error('Title regeneration failed:', error);
      hideProgress();
    } finally {
      setIsLoading({ ...isLoading, titles: false });
    }
  };

  const handleFetchChapterRecommendations = async () => {
    setIsLoading(prev => ({ ...prev, chapterRecommendations: true }));
    
    try {
      const response = await fetch('/api/generate-chapter-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'getRecommendations',
          genre: session.selectedGenre,
        }),
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.recommendations) {
          setSession(prev => ({ 
            ...prev, 
            chapterRecommendations: data.recommendations,
            // Auto-update to recommended values if user hasn't customized
            plannedChapters: prev.plannedChapters || data.recommendations.recommendedChapters,
            wordsPerChapter: prev.wordsPerChapter || data.recommendations.recommendedWordsPerChapter,
          }));
        }
      }
    } catch (error) {
      console.error('Failed to fetch chapter recommendations:', error);
    } finally {
      setIsLoading(prev => ({ ...prev, chapterRecommendations: false }));
    }
  };

  const handlePlanningNext = async () => {
    // Automatically fetch character recommendations when moving to characters step
    setIsLoading(prev => ({ ...prev, recommendations: true }));
    
    try {
      const response = await fetch('/api/generate-characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'getRecommendations',
          genre: session.selectedGenre
        }),
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.recommendations) {
          setSession(prev => ({ ...prev, characterRecommendations: data.recommendations }));
        }
      }
    } catch (error) {
      console.error('Failed to fetch character recommendations:', error);
    } finally {
      setIsLoading(prev => ({ ...prev, recommendations: false }));
    }
    
    updateSession({ currentStep: 5 });
    setCurrentStep(5);
  };

  // Step 5: Character Generation
  const handleFetchCharacterRecommendations = async () => {
    setIsLoading(prev => ({ ...prev, recommendations: true }));
    
    try {
      const response = await fetch('/api/generate-characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'getRecommendations',
          genre: session.selectedGenre
        }),
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.recommendations) {
          setSession(prev => ({ ...prev, characterRecommendations: data.recommendations }));
        }
      }
    } catch (error) {
      console.error('Failed to fetch character recommendations:', error);
    } finally {
      setIsLoading(prev => ({ ...prev, recommendations: false }));
    }
  };

  const handleGenerateCharacters = async (config: { protagonists: number; antagonists: number; supporting: number; minor: number }) => {
    setIsLoading(prev => ({ ...prev, characters: true }));
    startProgress('characterGeneration');
    
    try {
      advanceProgress('Analyzing genre requirements');
      
      const bookTitle = session.selectedTitle || session.customTitle;
      const bookSynopsis = session.selectedSynopsis;
      const bookGenre = session.selectedGenre;
      
      if (!bookTitle || !bookSynopsis || !bookGenre) {
        throw new Error('Missing required data: title, synopsis, or genre');
      }
      
      // Build the role queue client-side (mirrors the server's generateCharacters logic)
      // so each character is generated in its OWN short request. This avoids the proxy
      // timeout (524) that happened when all characters were created in one long request.
      const cfg = { ...config };
      const roleQueue: CharacterRole[] = [];
      for (let i = 0; i < (cfg.protagonists || 0); i++) roleQueue.push('protagonist');
      for (let i = 0; i < (cfg.antagonists || 0); i++) roleQueue.push('antagonist');
      const genreKey = (bookGenre || '').toLowerCase().replace(/\s+/g, '-');
      if (['romance', 'young-adult'].includes(genreKey) && cfg.supporting > 0) {
        roleQueue.push('love_interest');
        cfg.supporting = Math.max(0, (cfg.supporting || 0) - 1);
      }
      if (['fantasy', 'young-adult', 'science-fiction'].includes(genreKey) && cfg.supporting > 0) {
        roleQueue.push('mentor');
        cfg.supporting = Math.max(0, (cfg.supporting || 0) - 1);
      }
      for (let i = 0; i < (cfg.supporting || 0); i++) roleQueue.push('supporting');
      for (let i = 0; i < (cfg.minor || 0); i++) roleQueue.push('minor');

      // Preserve returning characters carried over from a previous book (sequel).
      const returning: Character[] = (session.characters || []).filter((c: any) => c?.returning);
      const accumulated: Character[] = [...returning];
      for (let i = 0; i < roleQueue.length; i++) {
        const role = roleQueue[i];
        advanceProgress(`Creating character ${i + 1} of ${roleQueue.length}...`);
        try {
          const response = await fetch('/api/generate-characters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'generateSingle',
              genre: bookGenre,
              synopsis: bookSynopsis,
              title: bookTitle,
              role,
              existingCharacters: accumulated,
            }),
          });
          if (!response.ok) {
            console.warn(`Character ${i + 1} (${role}) failed: ${response.status}`);
            continue;
          }
          const data = await response.json();
          if (data.success && data.character) {
            accumulated.push(data.character);
            setSession(prev => ({ ...prev, characters: [...accumulated] }));
          }
        } catch (err) {
          console.warn(`Character ${i + 1} (${role}) error:`, err);
        }
      }

      if (accumulated.length === 0) {
        throw new Error('Failed to generate any characters');
      }

      console.log(`Generated ${accumulated.length} characters successfully`);
      setSession(prev => ({ ...prev, characters: accumulated }));
      updateSession({ characters: accumulated });
      completeProgress();
      
    } catch (error) {
      console.error('Character generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading(prev => ({ ...prev, characters: false }));
    }
  };

  const handleAddCharacter = async (role: CharacterRole) => {
    setIsLoading(prev => ({ ...prev, addCharacter: true }));
    
    try {
      const bookTitle = session.selectedTitle || session.customTitle;
      const bookSynopsis = session.selectedSynopsis;
      const bookGenre = session.selectedGenre;
      
      const response = await fetch('/api/generate-characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generateSingle',
          genre: bookGenre,
          synopsis: bookSynopsis,
          title: bookTitle,
          role: role,
          existingCharacters: session.characters || []
        }),
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success && data.character) {
          const nextChars = [...(session.characters || []), data.character];
          setSession(prev => ({
            ...prev,
            characters: nextChars
          }));
          updateSession({ characters: nextChars });
        }
      }
    } catch (error) {
      console.error('Failed to add character:', error);
    } finally {
      setIsLoading(prev => ({ ...prev, addCharacter: false }));
    }
  };

  const handleCharactersNext = () => {
    updateSession({ currentStep: 6 });
    setCurrentStep(6);
  };

  // Step 6: Content Creation
  const handleGenerateForward = async () => {
    setIsLoading({ forward: true });
    startProgress('contentGeneration');
    
    try {
      // Step 1: Drafting
      await new Promise(r => setTimeout(r, 500));
      advanceProgress('Writing forward section');
      
      const bookTitle = session.selectedTitle || session.customTitle;
      const bookSynopsis = session.selectedSynopsis;
      const bookGenre = session.selectedGenre;
      
      console.log('Generating forward with:', { bookTitle, bookSynopsis: bookSynopsis?.substring(0, 100), bookGenre });
      
      if (!bookTitle || !bookSynopsis || !bookGenre) {
        throw new Error('Missing required data: title, synopsis, or genre');
      }
      
      const response = await fetch('/api/generate-content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'forward',
          title: bookTitle,
          synopsis: bookSynopsis,
          genre: bookGenre,
          authorAnalysis: session.authorAnalysis,
          seriesContext: storyBibleContext?.voiceAndStyle ? {
            voiceAndStyle: storyBibleContext.voiceAndStyle,
            continuityNotes: storyBibleContext.continuityNotes,
          } : undefined,
        }),
      });
      
      advanceProgress('Applying voice style');
      await new Promise(r => setTimeout(r, 400));
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Forward generation API error:', response.status, errorText);
        throw new Error(`API error: ${response.status}`);
      }
      
      const content = await response.json();
      
      if (content.error) {
        throw new Error(content.error);
      }
      
      advanceProgress('Validating content');
      await new Promise(r => setTimeout(r, 300));
      
      console.log('Forward generated successfully:', { wordCount: content.wordCount });
      
      await updateSession({
        forward: content.content,
        forwardWordCount: content.wordCount,
      });
      
      completeProgress();
    } catch (error) {
      console.error('Forward generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading({});
    }
  };

  const handleGenerateChapter = async (chapterNumber: number) => {
    setIsLoading(prev => ({ ...prev, [`chapter-${chapterNumber}`]: true }));
    startProgress('contentGeneration');
    
    try {
      // Step 1: Starting draft
      advanceProgress(`Preparing chapter ${chapterNumber}`);
      
      const bookTitle = session.selectedTitle || session.customTitle;
      const bookSynopsis = session.selectedSynopsis;
      const bookGenre = session.selectedGenre;
      const targetWords = session.wordsPerChapter || 3500;
      
      console.log(`Generating chapter ${chapterNumber} with multi-stage approach:`, { bookTitle, bookGenre, targetWords });
      
      if (!bookTitle || !bookSynopsis || !bookGenre) {
        throw new Error('Missing required data: title, synopsis, or genre');
      }
      
      // Client-driven per-stage generation: each request generates ONE short
      // section (~15-55s) and returns the accumulated content, so no single
      // request runs long enough to trip the reverse-proxy/CDN timeout (502).
      const seriesContextPayload = storyBibleContext?.voiceAndStyle ? {
        voiceAndStyle: storyBibleContext.voiceAndStyle,
        continuityNotes: storyBibleContext.continuityNotes,
      } : undefined;

      let content: any = null;
      let accumulated = '';
      let stage = 1;
      let totalStages = 1;
      let done = false;

      while (!done) {
        advanceProgress(
          totalStages > 1
            ? `Writing chapter ${chapterNumber} (part ${Math.min(stage, totalStages)}/${totalStages})`
            : `Writing chapter ${chapterNumber}`
        );

        const response = await fetch('/api/generate-content', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'chapter',
            sessionId,
            chapterNumber,
            title: bookTitle,
            synopsis: bookSynopsis,
            genre: bookGenre,
            authorAnalysis: session.authorAnalysis,
            wordsPerChapter: targetWords,
            stage,
            previousContent: accumulated,
            seriesContext: seriesContextPayload,
          }),
        });

        if (!response.ok) {
          const errorText = await response.text();
          console.error('Chapter generation API error:', response.status, errorText);
          throw new Error(`API error: ${response.status}`);
        }

        content = await response.json();
        if (content.error) {
          throw new Error(content.error);
        }

        accumulated = typeof content.content === 'string' ? content.content : accumulated;
        totalStages = content.totalStages || totalStages;
        done = content.done === true || stage >= totalStages;
        stage++;

        // Safety cap so a misbehaving response can never loop forever.
        if (stage > 12) break;
      }
      
      // Step 4: Conclusion
      advanceProgress(`Finalizing chapter`);
      await new Promise(r => setTimeout(r, 200));
      
      if (content.error) {
        throw new Error(content.error);
      }
      
      // Step 5: Humanization
      advanceProgress('Applying humanization');
      await new Promise(r => setTimeout(r, 200));
      
      // Step 6: Final polish
      advanceProgress('Final polish');
      await new Promise(r => setTimeout(r, 150));
      
      const stagesUsed = content.stages || 1;
      console.log(`Chapter ${chapterNumber} generated: ${content.wordCount} words in ${stagesUsed} stages`);
      
      const newChapter: Chapter = {
        id: `chapter-${chapterNumber}`,
        chapterNumber,
        title: content.chapterTitle || `Chapter ${chapterNumber}`,
        content: content.content,
        wordCount: content.wordCount,
        humanizationScore: content.humanizationScore || 95,
        generatedAt: new Date(),
        wordTarget: content.wordTarget,
        meetsWordCountRequirement: content.meetsWordCountRequirement,
        wordCountCompliance: content.wordCountCompliance,
        wordCountStatus: content.wordCountStatus,
        wordCountMessage: content.wordCountMessage,
        wordCountRange: content.wordCountRange,
        generationAttempts: content.generationAttempts,
        finalAttempt: content.finalAttempt,
        validationDetails: content.validationDetails,
        warning: content.warning,
        stages: stagesUsed,
      };
      
      completeProgress();
      
      // Use functional update to avoid stale closure issues
      setSession(prevSession => {
        const currentChapters = prevSession.chapters || [];
        const existingIndex = currentChapters.findIndex(c => c.chapterNumber === chapterNumber);
        
        let updatedChapters: Chapter[];
        if (existingIndex >= 0) {
          updatedChapters = [...currentChapters];
          updatedChapters[existingIndex] = newChapter;
        } else {
          updatedChapters = [...currentChapters, newChapter];
        }
        
        updatedChapters.sort((a, b) => a.chapterNumber - b.chapterNumber);
        
        const updatedSession = { ...prevSession, chapters: updatedChapters };
        
        // Fire and forget the API update (chapter is already saved in database by generate-content)
        if (sessionId) {
          setSaveStatus('saving');
          fetch('/api/session', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          })
            .then(res => setSaveStatus(res.ok ? 'saved' : 'error'))
            .catch(err => { console.error('Session sync error:', err); setSaveStatus('error'); });
        }
        
        return updatedSession;
      });
      
    } catch (error) {
      console.error('Chapter generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading(prev => ({ ...prev, [`chapter-${chapterNumber}`]: false }));
    }
  };

  const handleGenerateAllChapters = async () => {
    const totalChapters = session.plannedChapters || 20;
    setIsLoading({ chapters: true });
    
    for (let i = 1; i <= totalChapters; i++) {
      await handleGenerateChapter(i);
    }
    
    setIsLoading({});
  };

  // Older chapters were saved as just "Chapter N"; name them before exporting so
  // headings read "Chapter N: Real Name". Falls back to plain "Chapter N" on failure.
  const ensureChapterTitles = async (): Promise<Chapter[]> => {
    const chapters = session.chapters || [];
    const needsName = chapters.filter(c => (c.content || '').trim() && isPlaceholderChapterTitle(c.title, c.chapterNumber));
    if (!needsName.length) return chapters;
    try {
      const res = await fetch('/api/chapter-titles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          bookTitle: session.selectedTitle || session.customTitle || '',
          genre: session.selectedGenre || '',
          chapters: needsName.map(c => ({ chapterNumber: c.chapterNumber, title: c.title, content: c.content })),
        }),
      });
      if (!res.ok) throw new Error(`chapter-titles ${res.status}`);
      const { titles } = (await res.json()) as { titles?: Record<number, string> };
      if (!titles || !Object.keys(titles).length) return chapters;
      const named = chapters.map(c => (titles[c.chapterNumber] ? { ...c, title: titles[c.chapterNumber] } : c));
      setSession(prev => ({
        ...prev,
        chapters: (prev.chapters || []).map(c => (titles[c.chapterNumber] ? { ...c, title: titles[c.chapterNumber] } : c)),
      }));
      return named;
    } catch (err) {
      console.error('Chapter naming before export failed:', err);
      return chapters;
    }
  };

  const handleDownloadEpub = async (withBackCopy: boolean, namedChapters?: Chapter[]) => {
    const title = session.selectedTitle || session.customTitle || 'Untitled Book';
    const ok = await downloadBookAsEpub({
      title,
      forward: session.forward || '',
      chapters: namedChapters || (await ensureChapterTitles()),
      authorName: session.authorName || '',
      publishingInfo: session.publishingInfo || '',
      coverImageUrl: session.coverImageUrl || '',
      backCoverCopy: withBackCopy ? session.backCoverCopy || '' : '',
    });
    if (!ok) alert('Sorry, the EPUB could not be generated. Please try again.');
  };

  const handleDownloadBook = async (format: 'pdf' | 'docx' | 'txt' | 'epub') => {
    const title = session.selectedTitle || session.customTitle || 'Untitled Book';
    const forward = session.forward || '';
    const chapters = await ensureChapterTitles();
    
    // Use enhanced download functions based on format
    switch (format) {
      case 'epub':
        await handleDownloadEpub(true, chapters);
        break;
      case 'pdf':
        await downloadBookAsPDF(title, forward, chapters);
        break;
      case 'docx':
        await downloadBookAsDocx(title, forward, chapters);
        break;
      case 'txt':
        downloadBookAsText(title, forward, chapters);
        break;
      default:
        downloadBookAsText(title, forward, chapters);
    }
  };

  const handleContentNext = () => {
    updateSession({ currentStep: 7 });
    setCurrentStep(7);
  };

  // Step 7: Cover Art
  const handleCoverSaved = (imageUrl: string, prompt: string, model: string) => {
    setSession(prev => ({
      ...prev,
      coverImageUrl: imageUrl,
      coverImagePrompt: prompt,
      coverImageModel: model,
    }));
  };

  const handleBackCoverSaved = (imageUrl: string, prompt: string, model: string) => {
    setSession(prev => ({
      ...prev,
      backCoverImageUrl: imageUrl,
      backCoverImagePrompt: prompt,
      backCoverImageModel: model,
    }));
  };

  const handleCoverDetailsChange = (authorName: string, publishingInfo: string) => {
    setSession(prev => ({ ...prev, authorName, publishingInfo }));
    updateSession({ authorName, publishingInfo });
  };

  const handleCoverNext = () => {
    updateSession({ currentStep: 8 });
    setCurrentStep(8);
  };

  // Step 8: Marketing
  const handleGenerateCoverPrompts = async () => {
    setIsLoading({ covers: true });
    startProgress('marketingGeneration');
    
    try {
      advanceProgress('Analyzing visual themes');
      
      const response = await fetch('/api/generate-marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'cover-prompts',
          title: session.selectedTitle || session.customTitle,
          synopsis: session.selectedSynopsis,
          genre: session.selectedGenre,
          authorName: session.authorName || '',
          publishingInfo: session.publishingInfo || '',
        }),
      });
      
      advanceProgress('Generating cover concepts');
      await new Promise(r => setTimeout(r, 400));
      
      const data = await response.json();
      // The API returns { frontCovers, backCovers }, but the UI/type expects { front, back }.
      const normalized = {
        front: normalizeCoverList(data.front || data.frontCovers),
        back: normalizeCoverList(data.back || data.backCovers),
      };
      await updateSession({ coverPrompts: normalized });
      
      completeProgress();
    } catch (error) {
      console.error('Cover prompt generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading({});
    }
  };

  const handleGenerateSalesCopy = async () => {
    setIsLoading({ sales: true });
    startProgress('marketingGeneration');
    
    try {
      advanceProgress('Analyzing market appeal');
      
      const response = await fetch('/api/generate-marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'sales-copy',
          title: session.selectedTitle || session.customTitle,
          synopsis: session.selectedSynopsis,
          genre: session.selectedGenre,
        }),
      });
      
      advanceProgress('Crafting persuasive copy');
      await new Promise(r => setTimeout(r, 400));
      
      const result = await response.json();
      await updateSession({ salesCopy: result.content });
      
      completeProgress();
    } catch (error) {
      console.error('Sales copy generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading({});
    }
  };

  const handleGenerateBackCover = async () => {
    setIsLoading({ backCover: true });
    startProgress('marketingGeneration');
    
    try {
      advanceProgress('Extracting key hooks');
      
      const response = await fetch('/api/generate-marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'back-cover',
          title: session.selectedTitle || session.customTitle,
          synopsis: session.selectedSynopsis,
          genre: session.selectedGenre,
        }),
      });
      
      advanceProgress('Writing back cover blurb');
      await new Promise(r => setTimeout(r, 400));
      
      const result = await response.json();
      await updateSession({ backCoverCopy: result.copy });
      
      completeProgress();
    } catch (error) {
      console.error('Back cover generation failed:', error);
      hideProgress();
    } finally {
      setIsLoading({});
    }
  };

  // Builds every asset, then packages them all into ONE ZIP download.
  const handleDownloadAll = async () => {
    if (isLoading.downloadAll) return;
    setIsLoading(prev => ({ ...prev, downloadAll: true }));
    const title = session.selectedTitle || session.customTitle || 'Untitled Book';
    const safeTitle = title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Book';
    try {
      const files = await collectDownloads(() => buildAllAssets(title));
      if (session.coverImageUrl) {
        try {
          const res = await fetch(session.coverImageUrl);
          if (res.ok) {
            const blob = await res.blob();
            const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png';
            files.push({ name: `${safeTitle}_Cover.${ext}`, blob });
          }
        } catch (err) {
          console.error('Cover image could not be added to ZIP:', err);
        }
      }
      if (!files.length) throw new Error('No assets were generated');
      await downloadFilesAsZip(files, `${safeTitle}_All_Assets.zip`);
    } catch (error) {
      console.error('Download All failed:', error);
      alert('Sorry, the assets ZIP could not be created. Please try again.');
    } finally {
      setIsLoading(prev => ({ ...prev, downloadAll: false }));
    }
  };

  const buildAllAssets = async (title: string) => {
    const forward = session.forward || '';
    const chapters = await ensureChapterTitles();
    
    // Complete book with marketing materials in all formats
    await downloadBookAsPDF(title, forward, chapters, session.salesCopy, session.backCoverCopy);
    await downloadBookAsDocx(title, forward, chapters, session.salesCopy, session.backCoverCopy);
    downloadBookAsText(title, forward, chapters, session.salesCopy, session.backCoverCopy);
    await handleDownloadEpub(true, chapters);
    
    // Download individual marketing assets
    if (session.coverPrompts) {
      const coverPromptsText = 'FRONT COVER PROMPTS:\n\n' + 
        (session.coverPrompts.front || []).join('\n\n') + 
        '\n\n\nBACK COVER PROMPTS:\n\n' + 
        (session.coverPrompts.back || []).join('\n\n');
      downloadAsFile(coverPromptsText, 'cover-prompts.txt');
    }

    // Character Bible (built from characters already generated in this session)
    if (session.characters && session.characters.length > 0) {
      await downloadCharacterBibleAsDocx(title, session.characters);
    }

    // Location Bible (locations are not stored, so generate them from the book context)
    try {
      const locRes = await fetch('/api/generate-locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          genre: session.selectedGenre,
          synopsis: session.selectedSynopsis,
          chapters: (session.chapters || []).map((c) => ({
            chapterNumber: c.chapterNumber,
            title: c.title,
            content: c.content,
          })),
        }),
      });
      if (locRes.ok) {
        const locData = await locRes.json();
        if (locData.locations && locData.locations.length > 0) {
          await downloadLocationBibleAsDocx(title, locData.locations);
        }
      }
    } catch (error) {
      console.error('Location Bible generation failed:', error);
    }
  };

  const metrics = calculateMetrics(session.chapters, session.forward);

  const selectedGenreIds = getSelectedGenreIds();
  const selectedGenreName = selectedGenreIds.length > 0
    ? buildGenreLabel(selectedGenreIds)
    : (BOOK_GENRES.find(g => g.id === session.selectedGenre)?.name || session.selectedGenre);

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100">
      {/* Animated Progress Overlay */}
      <AnimatedProgress
        isVisible={progressConfig.isVisible}
        title={progressConfig.title}
        icon={progressConfig.icon}
        steps={progressConfig.steps}
        currentStepIndex={progressConfig.currentStepIndex}
      />
      
      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b border-gray-800 bg-gray-900/95 backdrop-blur supports-[backdrop-filter]:bg-gray-900/75">
        <div className="container mx-auto flex h-16 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-7 w-7 text-teal-400" />
            <h1 className="text-2xl font-bold text-teal-400">AI Author</h1>
          </div>
          <div className="flex items-center gap-4">
            {userSession?.user && (
              <div className="flex items-center gap-2 text-gray-400">
                <User className="h-4 w-4" />
                <span className="text-sm">{userSession.user.name || userSession.user.email}</span>
              </div>
            )}
            {isAdmin && (
              <Link href="/admin">
                <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white">
                  <Shield className="h-4 w-4 mr-2" />
                  Admin
                </Button>
              </Link>
            )}
            {sessionId && saveStatus !== 'idle' && (
              <div
                className={`flex items-center gap-1.5 text-xs px-2 py-1 rounded-md ${
                  saveStatus === 'error'
                    ? 'text-red-300 bg-red-500/10'
                    : saveStatus === 'saving'
                    ? 'text-gray-400'
                    : 'text-teal-300'
                }`}
                title="Your book autosaves after every step. Reopen the wizard to resume where you left off."
              >
                {saveStatus === 'saving' && <><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving…</>}
                {saveStatus === 'saved' && <><Check className="h-3.5 w-3.5" />All changes saved</>}
                {saveStatus === 'error' && <><CloudOff className="h-3.5 w-3.5" />Save failed — retrying</>}
              </div>
            )}
            <Link href="/library">
              <Button variant="ghost" size="sm" className="text-gray-400 hover:text-white">
                <FolderOpen className="h-4 w-4 mr-2" />
                Library
              </Button>
            </Link>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSaveDialogOpen(true)}
              disabled={!sessionId}
              className="text-gray-400 hover:text-white"
            >
              <Save className="h-4 w-4 mr-2" />
              Save
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={startNewSession}
              className="text-gray-400 hover:text-white"
            >
              <RotateCcw className="h-4 w-4 mr-2" />
              New Session
            </Button>
            <ThemePicker />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => signOut({ redirectTo: '/login' })}
              className="text-gray-400 hover:text-white"
            >
              <LogOut className="h-4 w-4 mr-2" />
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-8">
        <ProgressBar
          steps={WIZARD_STEPS}
          currentStep={currentStep}
          onStepClick={(step) => {
            if (step >= 1 && step <= WIZARD_STEPS.length && step !== currentStep) {
              setCurrentStep(step);
              if (sessionId) {
                updateSession({ currentStep: step });
              }
            }
          }}
        />
        
        <div className="max-w-7xl mx-auto">
          {ideaError && currentStep <= 3 && <p role="alert" className="mb-4 rounded-lg bg-red-900/30 p-4 text-red-200">{ideaError}</p>}
          {currentStep === 1 && (
            <GenreSelection
              storyIdea={session.storyIdea || ''}
              onStoryIdeaChange={handleStoryIdeaChange}
              onSaveIdea={saveStoryIdea}
              onApplyGenres={handleApplyGenres}
              selectedGenres={selectedGenreIds}
              onGenreToggle={handleGenreToggle}
              onNext={handleGenreNext}
              isLoading={isLoading.genre}
            />
          )}
          
          {currentStep === 2 && (
            <TropeSelection
              genre={selectedGenreName}
              tropes={session.tropes}
              selectedTrope={session.selectedTrope}
              onTropeSelect={handleTropeSelect}
              onRegenerateTropes={handleRegenerateTropes}
              onNext={handleTropeNext}
              isLoading={isLoading.tropes}
            />
          )}
          
          {currentStep === 3 && (
            <SynopsisGeneration
              hasStoryIdea={!!session.storyIdea?.trim()}
              genreAnalysis={session.genreAnalysis}
              authorAnalysis={session.authorAnalysis}
              synopses={session.synopses}
              selectedSynopsis={session.selectedSynopsis}
              selectedSynopsisId={session.selectedSynopsisId}
              customTopic={session.customTopic}
              onTopicChange={handleTopicChange}
              onSynopsisSelect={handleSynopsisSelect}
              onRegenerateSynopses={handleGenerateSynopses}
              onNext={handleSynopsisNext}
              isLoading={isLoading.synopses || isLoading.titles}
            />
          )}
          
          {currentStep === 4 && (
            <TitlePlanning
              titles={session.generatedTitles}
              selectedTitleId={session.selectedTitleId}
              selectedTitle={session.selectedTitle}
              customTitle={session.customTitle}
              plannedChapters={session.plannedChapters}
              wordsPerChapter={session.wordsPerChapter}
              genreAnalysis={session.genreAnalysis}
              chapterRecommendations={session.chapterRecommendations}
              onTitleSelect={handleTitleSelect}
              onCustomTitleChange={handleCustomTitleChange}
              onChaptersChange={handleChaptersChange}
              onWordsPerChapterChange={handleWordsPerChapterChange}
              onFetchRecommendations={handleFetchChapterRecommendations}
              onRegenerateTitles={handleRegenerateTitles}
              onNext={handlePlanningNext}
              isLoading={isLoading.titles}
              isLoadingRecommendations={isLoading.chapterRecommendations}
            />
          )}
          
          {currentStep === 5 && (
            <CharacterGeneration
              genre={session.selectedGenre}
              title={session.selectedTitle || session.customTitle}
              synopsis={session.selectedSynopsis}
              recommendations={session.characterRecommendations}
              characters={session.characters}
              onFetchRecommendations={handleFetchCharacterRecommendations}
              onGenerateCharacters={handleGenerateCharacters}
              onAddCharacter={handleAddCharacter}
              onNext={handleCharactersNext}
              isLoading={isLoading}
            />
          )}
          
          {currentStep === 6 && (
            <ContentCreation
              title={session.selectedTitle || session.customTitle}
              forward={session.forward}
              forwardWordCount={session.forwardWordCount}
              chapters={session.chapters}
              plannedChapters={session.plannedChapters}
              metrics={metrics}
              onGenerateForward={handleGenerateForward}
              onGenerateChapter={handleGenerateChapter}
              onGenerateAllChapters={handleGenerateAllChapters}
              onDownloadBook={handleDownloadBook}
              onNext={handleContentNext}
              isLoading={isLoading}
            />
          )}
          
          {currentStep === 7 && (
            <CoverArt
              sessionId={sessionId}
              title={session.selectedTitle || session.customTitle}
              authorName={session.authorName}
              publishingInfo={session.publishingInfo}
              coverImageUrl={session.coverImageUrl}
              coverImagePrompt={session.coverImagePrompt}
              coverImageModel={session.coverImageModel}
              backCoverImageUrl={session.backCoverImageUrl}
              backCoverImagePrompt={session.backCoverImagePrompt}
              backCoverImageModel={session.backCoverImageModel}
              onCoverSaved={handleCoverSaved}
              onBackCoverSaved={handleBackCoverSaved}
              onDetailsChange={handleCoverDetailsChange}
              onNext={handleCoverNext}
              isLoading={isLoading}
            />
          )}
          
          {currentStep === 8 && (
            <MarketingFinalization
              title={session.selectedTitle || session.customTitle}
              metrics={metrics}
              coverPrompts={session.coverPrompts}
              salesCopy={session.salesCopy}
              backCoverCopy={session.backCoverCopy}
              onGenerateCoverPrompts={handleGenerateCoverPrompts}
              onGenerateSalesCopy={handleGenerateSalesCopy}
              onGenerateBackCover={handleGenerateBackCover}
              onDownloadAll={handleDownloadAll}
              isLoading={isLoading}
            />
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="border-t border-gray-800 bg-gray-900 mt-auto">
        <div className="container mx-auto px-4 py-6">
          <div className="max-w-6xl mx-auto text-center">
            <p className="text-sm text-gray-400">
              © <CurrentYear /> AI Author. All rights reserved.
            </p>
          </div>
        </div>
      </footer>

      <SaveBookDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        sessionId={sessionId}
        currentName={session.name || session.selectedTitle || session.customTitle || ''}
        currentFolderId={(session as any).folderId || null}
        onSaved={(name, folderId) => {
          setSession(prev => ({ ...prev, name, folderId } as any));
        }}
      />
    </div>
  );
}
