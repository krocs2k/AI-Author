import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/db';
import { MAX_STORY_IDEA_LENGTH } from '@/lib/story-idea-types';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authSession = await auth();
    const rawUserId = (authSession?.user as any)?.id || null;

    // Verify the user still exists. Private story ideas must belong to a signed-in user;
    // stale login tokens should prompt reauthentication, not create anonymous books.
    let userId: string | null = null;
    if (rawUserId) {
      const existing = await prisma.user.findUnique({ where: { id: rawUserId }, select: { id: true } });
      userId = existing ? existing.id : null;
    }

    if (!userId) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });

    let body: any = {};
    try { body = await request.json(); } catch {}
    const { name, folderId, seriesId } = body || {};

    // If adding to a series, auto-compute the next order
    let seriesOrder: number | null = null;
    if (seriesId) {
      const maxOrder = await prisma.bookSession.aggregate({
        where: { seriesId },
        _max: { seriesOrder: true },
      });
      seriesOrder = (maxOrder._max.seriesOrder || 0) + 1;
    }

    const session = await prisma.bookSession.create({
      data: {
        currentStep: 1,
        completedSteps: [],
        userId,
        name: name || null,
        folderId: folderId || null,
        seriesId: seriesId || null,
        seriesOrder,
      },
    });

    return NextResponse.json({ sessionId: session.id });
  } catch (error) {
    console.error('Error creating session:', error);
    return NextResponse.json({ error: 'Failed to create session' }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    const userId = ((await auth())?.user as any)?.id;
    if (!userId) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');

    if (!sessionId) {
      return NextResponse.json({ error: 'Session ID required' }, { status: 400 });
    }

    const session = await prisma.bookSession.findFirst({
      where: { id: sessionId, userId },
      include: { chapters: true },
    });

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    return NextResponse.json(session);
  } catch (error) {
    console.error('Error fetching session:', error);
    return NextResponse.json({ error: 'Failed to fetch session' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const userId = ((await auth())?.user as any)?.id;
    if (!userId) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
    const { sessionId, chapters, selectedSynopsisId, selectedTitleId, ...updateData } = await request.json();
    if (updateData.storyIdea !== undefined && (typeof updateData.storyIdea !== 'string' || updateData.storyIdea.length > MAX_STORY_IDEA_LENGTH)) {
      return NextResponse.json({ error: 'Story idea must be text of no more than 20,000 characters.' }, { status: 400 });
    }

    if (!sessionId) {
      return NextResponse.json({ error: 'Session ID required' }, { status: 400 });
    }

    // Fields that exist in client types but not in database schema
    const clientOnlyFields = ['id', 'userId', 'user', 'createdAt', 'updatedAt', 'selectedSynopsisId', 'selectedTitleId', 'chapters', 'characterRecommendations', 'chapterRecommendations'];

    // Filter out undefined/null values and client-only fields
    const cleanedData = Object.fromEntries(
      Object.entries(updateData).filter(([key, value]) => {
        if (value === undefined) return false;
        if (clientOnlyFields.includes(key)) return false;
        return true;
      })
    );

    const ownedSession = await prisma.bookSession.findFirst({ where: { id: sessionId, userId }, select: { id: true } });
    if (!ownedSession) return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
    const session = await prisma.bookSession.update({
      where: { id: sessionId, userId },
      data: cleanedData,
      include: { chapters: true },
    });

    return NextResponse.json(session);
  } catch (error) {
    console.error('Error updating session:', error);
    return NextResponse.json({ error: 'Failed to update session' }, { status: 500 });
  }
}
