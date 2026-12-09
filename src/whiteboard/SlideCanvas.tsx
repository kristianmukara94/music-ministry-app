import type { CSSProperties } from 'react';
import { TEXT_FONTS } from '../../shared/text-style.js';
import { bulletMark, parseSlideContent, type WhiteboardDesign, type WhiteboardTextBox, type WhiteboardVerse } from '../../shared/whiteboard.js';
import { dotPatternStyle, gradientFrameStyle } from './templates/scriptureTemplate';

/** A size in pixels on the 1920 slide, as a share of the slide's own width. The slide sets `container-type`. */
export const cq =(px: number) => `${px / 19.2}cqw`;

const PATTERN: Record<'none' | 'grid' | 'gradient', string | undefined> = {
  none: undefined,
  grid: 'linear-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.07) 1px, transparent 1px)',
  gradient: 'linear-gradient(160deg, rgba(255, 255, 255, 0.10), rgba(0, 0, 0, 0.30))',
};

/** The background behind the text: the chosen pattern, or nothing for a solid colour. */
function backgroundFor(pattern: WhiteboardDesign['pattern']): CSSProperties {
  if (pattern === 'dots') return dotPatternStyle();
  return { backgroundImage: PATTERN[pattern] };
}

/** One verse, in its own style, size and alignment. Boxed and callout styles frame the text; the others mark it with a bar. */
function VerseBlock({ verse, design, family }: { verse: WhiteboardVerse; design: WhiteboardDesign; family: string | undefined }) {
  const frame: CSSProperties =
    verse.style === 'boxed'
      ? { border: `${cq(3)} solid ${design.bulletColor}`, borderRadius: cq(10), padding: cq(20), background: 'rgba(0, 0, 0, 0.25)' }
      : verse.style === 'callout'
        ? { borderLeft: `${cq(10)} solid ${design.bulletColor}`, borderRadius: cq(6), padding: cq(22), background: 'rgba(255, 184, 0, 0.12)' }
        : verse.style === 'italic'
          ? {}
          : { borderLeft: `${cq(6)} solid ${design.bulletColor}`, paddingLeft: cq(20) };
  return (
    <blockquote style={{ margin: 0, textAlign: verse.align, fontFamily: family, ...frame }}>
      {verse.text && (
        <p style={{ margin: 0, fontSize: cq(verse.fontSize), fontStyle: verse.style === 'plain' ? 'normal' : 'italic', lineHeight: 1.3 }}>{verse.text}</p>
      )}
      {verse.showReference && verse.reference && (
        <p className="font-bold tracking-wider uppercase" style={{ margin: `${cq(6)} 0 0`, fontSize: cq(verse.fontSize * 0.5), color: design.bulletColor }}>
          {verse.reference}
        </p>
      )}
    </blockquote>
  );
}

/** How a text box's words sit in it from top to bottom. */
const VALIGN: Record<WhiteboardTextBox['valign'], CSSProperties['justifyContent']> = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

/** The look of a text box's words. Shared with the editor, so text typed in place looks as it will on the slide. */
export function textBoxStyle(box: WhiteboardTextBox): CSSProperties {
  return {
    color: box.color,
    fontFamily: `'${box.font}', 'Segoe UI', Arial, sans-serif`,
    fontSize: cq(box.size),
    fontWeight: box.bold ? 700 : 400,
    fontStyle: box.italic ? 'italic' : 'normal',
    textDecoration: box.underline ? 'underline' : 'none',
    textAlign: box.align,
    lineHeight: 1.2,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  };
}

/** Where a text box sits on the slide, as percentages, turned as it is turned. */
export function textBoxFrame(box: WhiteboardTextBox): CSSProperties {
  return {
    position: 'absolute',
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.w}%`,
    height: `${box.h}%`,
    transform: box.rot ? `rotate(${box.rot}deg)` : undefined,
  };
}

/** One text box: its words in their place, over everything else on the slide. */
function TextBoxView({ box }: { box: WhiteboardTextBox }) {
  return (
    <div className="pointer-events-none flex flex-col" style={{ ...textBoxFrame(box), justifyContent: VALIGN[box.valign] }}>
      <div style={textBoxStyle(box)}>{box.text}</div>
    </div>
  );
}

/**
 * One slide, drawn from its design. The same component draws the library thumbnails, the editor preview and the
 * projector, so a slide looks the same wherever it appears. Every size is a share of the slide's width.
 * `hiddenBox` leaves one text box out, for the editor to draw while its words are typed in place. `hideTitle` is the projector's Title switch
 * turned off: the title goes, unless the slide has nothing else to show.
 */
export function SlideCanvas({ slide, className = '', hiddenBox = null, hideTitle = false }: {
  slide: { title: string; content: string; design: WhiteboardDesign };
  className?: string;
  hiddenBox?: number | null;
  hideTitle?: boolean;
}) {
  const d = slide.design;
  const items = parseSlideContent(slide.content);
  const titleDropped = hideTitle && (items.length > 0 || d.verses.length > 0 || d.boxes.length > 0 || Boolean(d.bgImage));
  const family = TEXT_FONTS[d.fontFamily as keyof typeof TEXT_FONTS]?.css;
  const body: CSSProperties = {
    fontFamily: family,
    fontSize: cq(d.fontSize),
    fontWeight: d.bodyBold ? 700 : 500,
    fontStyle: d.bodyItalic ? 'italic' : 'normal',
    textAlign: d.align,
    lineHeight: 1.25,
  };
  // Verses are placed by position: top and bottom sit in the text flow, centre and full float over the slide.
  const inFlow = (position: WhiteboardVerse['position']) => d.verses.filter((v) => v.position === position);
  const floating = [...d.verses.filter((v) => v.position === 'center'), ...d.verses.filter((v) => v.position === 'full')];

  return (
    <div
      className={`slide-face relative flex flex-col overflow-hidden ${className}`}
      style={{ containerType: 'inline-size', backgroundColor: d.bgColor, color: d.textColor, ...backgroundFor(d.pattern) }}
    >
      {/* The background picture sits under the pattern and the text. A dim layer keeps the text readable over a bright picture. */}
      {d.bgImage && (
        <>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ backgroundImage: `url('${d.bgImage}')`, backgroundSize: d.bgFit === 'stretch' ? '100% 100%' : d.bgFit, backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }}
          />
          {d.bgDim > 0 && <div aria-hidden className="pointer-events-none absolute inset-0" style={{ backgroundColor: `rgba(0, 0, 0, ${d.bgDim / 100})` }} />}
        </>
      )}
      {d.border &&
        (d.borderStyle === 'gradient' ? (
          // The gradient frame: its inner box is clear, so only the ring shows the gradient.
          <div aria-hidden className="pointer-events-none absolute inset-[4%]" style={gradientFrameStyle(d.borderWidth)}>
            <div className="h-full w-full" />
          </div>
        ) : (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-[4%]"
            style={{ border: `${cq(d.borderWidth)} ${d.borderStyle} ${d.borderColor}` }}
          />
        ))}
      <div className="relative flex min-h-0 flex-1 flex-col justify-start" style={{ padding: '7%' }}>
        {d.titleVisible && !titleDropped && slide.title && (
          <div
            data-part="title"
            className="leading-[1.1]"
            style={{
              fontFamily: family,
              fontSize: cq(d.titleSize),
              fontWeight: d.titleBold ? 800 : 600,
              fontStyle: d.titleItalic ? 'italic' : 'normal',
              textAlign: d.align,
              marginBottom: cq(d.titleSize * 0.5),
            }}
          >
            {slide.title}
          </div>
        )}

        {inFlow('top').length > 0 && (
          <div className="flex flex-col" style={{ gap: cq(d.fontSize * 0.5), marginBottom: cq(d.fontSize * 0.6) }}>
            {inFlow('top').map((verse, i) => (
              <VerseBlock key={`t${i}`} verse={verse} design={d} family={family} />
            ))}
          </div>
        )}

        {items.length > 0 && (
          <ul data-part="content" className="flex flex-col" style={{ listStyle: 'none', margin: 0, padding: 0, gap: cq(d.fontSize * 0.35) }}>
            {items.map((item, i) => {
              const mark = item.bullet ? bulletMark(d.bulletStyle, i) : '';
              return (
                <li key={i} className="flex items-baseline" style={body}>
                  {mark && (
                    <span className="shrink-0 font-bold" style={{ color: d.bulletColor, marginRight: cq(d.fontSize * 0.45), minWidth: cq(d.fontSize) }}>
                      {mark}
                    </span>
                  )}
                  <span className="min-w-0">{item.text}</span>
                </li>
              );
            })}
          </ul>
        )}

        {inFlow('bottom').length > 0 && (
          <div className="flex flex-col" style={{ gap: cq(d.fontSize * 0.5), marginTop: cq(d.fontSize * 0.9) }}>
            {inFlow('bottom').map((verse, i) => (
              <VerseBlock key={`b${i}`} verse={verse} design={d} family={family} />
            ))}
          </div>
        )}
      </div>

      {floating.length > 0 && (
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-center" style={{ padding: '10%', gap: cq(d.fontSize * 0.6) }}>
          {floating.map((verse, i) => (
            <VerseBlock key={`f${i}`} verse={verse} design={d} family={family} />
          ))}
        </div>
      )}

      {d.boxes.map((box, i) => (i === hiddenBox ? null : <TextBoxView key={i} box={box} />))}
    </div>
  );
}
