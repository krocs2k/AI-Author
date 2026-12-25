import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { createS3Client, getBucketConfig } from '@/lib/aws-config';
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'crypto';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { MAX_STORY_FILE_BYTES, MAX_STORY_IDEA_LENGTH } from '@/lib/story-idea-types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Please sign in to import your story idea.' }, { status: 401 });
  const client = createS3Client();
  const { bucketName, folderPrefix } = getBucketConfig();
  let cloud_storage_path: string | undefined;
  try {
    if (Number(request.headers.get('content-length')) > MAX_STORY_FILE_BYTES + 65536) {
      return NextResponse.json({ error: 'Choose a file no larger than 2 MB.' }, { status: 413 });
    }
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > MAX_STORY_FILE_BYTES) {
      return NextResponse.json({ error: 'Choose a non-empty TXT, Markdown or DOCX file, up to 2 MB.' }, { status: 400 });
    }
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['txt', 'md', 'docx'].includes(ext || '')) {
      return NextResponse.json({ error: 'Supported formats: .txt, .md and .docx. You can also paste text.' }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!bucketName) throw new Error('Private file storage is not configured. Paste your idea instead.');
    cloud_storage_path = `${folderPrefix}uploads/story-ideas/${randomUUID()}.${ext}`;
    await client.send(new PutObjectCommand({ Bucket: bucketName, Key: cloud_storage_path, Body: buffer, ContentType: 'application/octet-stream' }));
    let text: string;
    if (ext === 'docx') {
      const zip = await JSZip.loadAsync(buffer);
      const entries = Object.values(zip.files);
      // Reject oversized decompressed containers before mammoth processes them.
      const expandedSize = entries.reduce((sum, entry) => sum + ((entry as any)._data?.uncompressedSize || 0), 0);
      if (!zip.file('word/document.xml') || entries.length > 1000 || expandedSize > 10 * 1024 * 1024) {
        return NextResponse.json({ error: 'This DOCX is invalid or too complex. Paste the idea text instead.' }, { status: 400 });
      }
      text = (await mammoth.extractRawText({ buffer })).value;
    } else {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      if (text.includes('\0')) throw new Error('This is not a plain-text file. Use UTF-8 text or DOCX.');
    }
    text = text.trim();
    if (!text || text.length > MAX_STORY_IDEA_LENGTH) {
      return NextResponse.json({ error: `The idea must contain 1–${MAX_STORY_IDEA_LENGTH.toLocaleString('en-US')} characters. Shorten it and try again; nothing has been truncated.` }, { status: 400 });
    }
    return NextResponse.json({ text, fileName: file.name });
  } catch (error) {
    console.error('Story idea import failed:', error);
    return NextResponse.json({ error: 'Could not import this file. Check the format and try again, or paste the text instead.' }, { status: 422 });
  } finally {
    if (cloud_storage_path) {
      try { await client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: cloud_storage_path })); }
      catch (error) { console.error('Temporary story file cleanup failed:', error); }
    }
  }
}
