import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session || (session.user as any)?.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const resetAt = new Date();

  const [logs, cache] = await Promise.all([
    prisma.lLMUsageLog.deleteMany({}),
    prisma.promptCache.deleteMany({}),
  ]);

  // Record the reset timestamp so reports exclude pre-reset book counts
  try {
    const existing = await prisma.lLMConfig.findFirst();
    if (existing) {
      await prisma.lLMConfig.update({
        where: { id: existing.id },
        data: { statsResetAt: resetAt } as any,
      });
    }
  } catch (e) {
    console.warn('Failed to update statsResetAt:', e);
  }

  return NextResponse.json({
    ok: true,
    deletedLogs: logs.count,
    deletedCache: cache.count,
    resetAt: resetAt.toISOString(),
  });
}
