
import { NextRequest, NextResponse } from 'next/server';
import { routeLLMClient } from '@/lib/routellm';
import { withNovelSystemBible } from '@/lib/routellm/config-loader';

// Coerce a cover prompt entry (string or { title, prompt }) to plain text.
const coverEntryToString = (item: any): string => {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const t = item.title || item.name || '';
    const p = item.prompt || item.description || item.text || '';
    if (t && p) return `${t}: ${p}`;
    return p || t || JSON.stringify(item);
  }
  return String(item ?? '');
};

// Guarantee every front cover prompt names the exact author and publisher text.
const withCoverCredits = (list: any, author: string, publisher: string): string[] => {
  const arr = Array.isArray(list) ? list.map(coverEntryToString) : [];
  if (!author && !publisher) return arr;
  return arr.map((p) => {
    const lower = p.toLowerCase();
    const parts: string[] = [];
    if (author && !lower.includes(author.toLowerCase())) {
      parts.push(`the author name "${author}" clearly printed as the byline`);
    }
    if (publisher && !lower.includes(publisher.toLowerCase())) {
      parts.push(`the publisher name "${publisher}" as a small imprint at the bottom`);
    }
    if (!parts.length) return p;
    return `${p.trim().replace(/[.\s]*$/, '.')} Include ${parts.join(' and ')}.`;
  });
};

export async function POST(request: NextRequest) {
  let type = '';
  let genre = '';
  let title = '';
  let authorName = '';
  let publisherName = '';
  try {
    const body = await request.json();
    type = body.type;
    title = body.title;
    const synopsis = body.synopsis;
    genre = body.genre;
    authorName = (body.authorName || '').toString().trim();
    publisherName = (body.publishingInfo || '').toString().trim();

    let prompt = '';

    if (type === 'cover-prompts') {
      const creditLines = [
        `Title text: "${title}"`,
        authorName ? `Author name: "${authorName}"` : '',
        publisherName ? `Publisher name: "${publisherName}"` : '',
      ].filter(Boolean).join('\n');
      const creditRule = authorName || publisherName
        ? `\nEVERY front cover prompt MUST explicitly state the exact cover text to render: the title "${title}"${authorName ? `, the author name "${authorName}" as the byline` : ''}${publisherName ? `, and the publisher name "${publisherName}" as a small imprint/logo line (typically at the bottom)` : ''}. Spell these names exactly as given and describe their typography and placement.${publisherName ? ` Back cover prompts should place the publisher name "${publisherName}" near the barcode/imprint area.` : ''}\n`
        : '';
      prompt = `Create detailed image generation prompts for book covers for "${title}", a ${genre} book.

Synopsis: ${synopsis}

Cover text:
${creditLines}
${creditRule}
Generate:
- 5 front cover image prompts (detailed descriptions for AI image generation)
- 5 back cover image prompts

Each prompt should be detailed enough for AI image generation, including:
- Visual style and mood
- Color palette suggestions
- Key visual elements
- Typography style hints
- Overall composition

Format as JSON with "frontCovers" and "backCovers" arrays.`;
    } else if (type === 'sales-copy') {
      prompt = `Write compelling sales copy for "${title}", a ${genre} book using AIDA/PAS techniques.

Synopsis: ${synopsis}

The sales copy should:
- Hook readers with attention-grabbing opening
- Build interest and desire
- Include compelling benefits
- End with clear call-to-action
- Be SEO-optimized for online book sales
- Be 300-500 words

Focus on what makes this book irresistible to ${genre} readers.`;
    } else if (type === 'back-cover') {
      prompt = `Write back cover copy for "${title}", a ${genre} book.

Synopsis: ${synopsis}

The back cover copy should:
- Be 150-200 words
- Hook readers immediately
- Highlight key conflicts and stakes
- End with compelling questions or tension
- Appeal to ${genre} readers specifically
- Include suggested tagline or praise quote placeholder

Also provide an image prompt for the back cover design.

Format as JSON with "copy" and "imagePrompt" keys.`;
    }

    // Use RouteLLM for intelligent model selection optimized for marketing content
    // Reduced token limits for faster response times
    const marketingSystemPrompt = await withNovelSystemBible(`You are a book marketing expert specializing in ${genre} fiction. Create compelling marketing materials that drive sales.`);
    const response = await routeLLMClient.chatCompletion({
      messages: [
        {
          role: 'system',
          content: marketingSystemPrompt
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      responseFormat: type !== 'sales-copy' ? { type: "json_object" } : undefined,
      taskType: 'marketing-copy',
      taskRequirements: {
        priority: 'speed',
        creativityLevel: 'medium',
        structuredOutput: type !== 'sales-copy',
        maxTokensNeeded: type === 'sales-copy' ? 1200 : 2000
      },
      maxTokens: type === 'sales-copy' ? 1200 : 2000,
      temperature: 0.7
    });

    const content = response.content || '';

    // Add routing metadata
    const routingInfo = {
      modelUsed: response.model,
      provider: response.provider,
      fallbackUsed: response.metadata?.fallbackUsed || false,
      marketingType: type
    };

    console.log(`Marketing content generation completed using RouteLLM:`, routingInfo);

    if (type === 'sales-copy') {
      return NextResponse.json({ 
        content,
        _routeLLM: routingInfo
      });
    }

    // Parse JSON response for other types
    try {
      const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
      const parsed = JSON.parse(cleanContent);
      if (type === 'cover-prompts') {
        const front = parsed.frontCovers || parsed.front;
        parsed.frontCovers = withCoverCredits(front, authorName, publisherName);
        delete parsed.front;
      }
      return NextResponse.json({
        ...parsed,
        _routeLLM: routingInfo
      });
    } catch (parseError) {
      console.error('JSON parsing error:', parseError);
      
      // Fallback responses
      const fallbackRoutingInfo = {
        ...routingInfo,
        fallbackReason: 'JSON parsing failed, using fallback data'
      };

      if (type === 'cover-prompts') {
        return NextResponse.json({
          frontCovers: withCoverCredits([
            'Professional book cover design with elegant typography and genre-appropriate imagery',
            'Modern cover design featuring key story elements with compelling visual hierarchy',
            'Atmospheric cover with mood-setting background and striking title treatment',
            'Clean, commercial design that appeals to target audience with strong shelf presence',
            'Dynamic cover combining character elements with thematic visual metaphors'
          ], authorName, publisherName),
          backCovers: [
            'Clean back cover layout with synopsis, author bio, and review quotes',
            'Professional back design with compelling copy layout and barcode placement',
            'Elegant back cover featuring key story highlights and praise quotes',
            'Commercial back cover design optimized for online and physical retail',
            'Sophisticated back layout balancing text hierarchy and visual appeal'
          ],
          _routeLLM: fallbackRoutingInfo
        });
      } else if (type === 'back-cover') {
        return NextResponse.json({
          copy: content || `Discover the compelling story that ${genre} readers are calling "unforgettable." With rich characters and expertly crafted plot, this book delivers everything fans of the genre love. Don't miss this captivating tale that will keep you turning pages late into the night.`,
          imagePrompt: 'Clean, professional back cover design with elegant typography and subtle genre-themed background elements',
          _routeLLM: fallbackRoutingInfo
        });
      }
      
      return NextResponse.json({ error: 'Failed to parse response' }, { status: 500 });
    }
  } catch (error) {
    console.error('Error generating marketing content:', error);
    
    // Check if it's a timeout error
    const errorMessage = error instanceof Error ? error.message : String(error);
    const isTimeout = errorMessage.includes('timeout') || 
                     errorMessage.includes('524') || 
                     errorMessage.includes('All routing attempts failed');
    
    if (isTimeout) {
      console.log('Marketing content generation timed out, returning fallback content');
      const fallbackRoutingInfo = {
        modelUsed: 'fallback',
        provider: 'fallback',
        fallbackUsed: true,
        fallbackReason: 'Marketing content generation timed out',
        marketingType: type
      };
      
      // Return appropriate fallback based on type
      if (type === 'cover-prompts') {
        return NextResponse.json({
          frontCovers: withCoverCredits([
            'Professional book cover design with elegant typography and genre-appropriate imagery',
            'Modern cover design featuring key story elements with compelling visual hierarchy',
            'Atmospheric cover with mood-setting background and striking title treatment',
            'Clean, commercial design that appeals to target audience with strong shelf presence',
            'Dynamic cover combining character elements with thematic visual metaphors'
          ], authorName, publisherName),
          backCovers: [
            'Clean back cover layout with synopsis, author bio, and review quotes',
            'Professional back design with compelling copy layout and barcode placement',
            'Elegant back cover featuring key story highlights and praise quotes',
            'Commercial back cover design optimized for online and physical retail',
            'Sophisticated back layout balancing text hierarchy and visual appeal'
          ],
          _routeLLM: fallbackRoutingInfo
        });
      } else if (type === 'back-cover') {
        return NextResponse.json({
          copy: `Discover the compelling story that ${genre} readers are calling "unforgettable." With rich characters and expertly crafted plot, this book delivers everything fans of the genre love. Don't miss this captivating tale that will keep you turning pages late into the night.`,
          imagePrompt: 'Clean, professional back cover design with elegant typography and subtle genre-themed background elements',
          _routeLLM: fallbackRoutingInfo
        });
      } else if (type === 'sales-copy') {
        return NextResponse.json({
          content: `Experience the thrill of ${genre} fiction at its finest with "${title}". This captivating story delivers everything readers expect from the genre and more. With compelling characters, masterful pacing, and a plot that keeps you guessing, this book is impossible to put down. Perfect for fans of ${genre} fiction seeking their next unforgettable read.`,
          _routeLLM: fallbackRoutingInfo
        });
      }
    }
    
    return NextResponse.json({ error: 'Failed to generate marketing content' }, { status: 500 });
  }
}
